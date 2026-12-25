import type { DirectCall, MainTurn, RunView, SubagentView } from '../types'
import { BAD, clockTime, hueOf, shortModel, tokenText } from './cards'
import { feedTime, taskId } from './members'
import type { Row } from './members'
import { GLYPH } from './views'
import type { Els } from './views'

export type Span = { row: Row; startMs: number; endMs: number; open: boolean }
export type Block = {
  startMs: number
  endMs: number
  spans: Span[]
  alone: { name: string; ms: number; open: boolean } | null
}

const GAP_MS = 300_000
const STEPS_S = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 28800]

export function buildSpans(
  rows: Row[],
  runs: RunView[],
  calls: DirectCall[],
  subs: SubagentView[],
  nowMs: number,
  turns: MainTurn[] = [],
): { spans: Span[]; untimed: number } {
  const tasks = new Map<string, { task: RunView['tasks'][number]; run: RunView }>()
  for (const run of runs) {
    for (const task of run.tasks) {
      tasks.set(taskId(run.runId, task.key), { task, run })
    }
  }
  const callMap = new Map(calls.map(c => [`call:${c.id}`, c]))
  const subMap = new Map(subs.map(s => [`sub:${s.key}`, s]))

  const spans: Span[] = []
  let untimed = 0

  for (const row of rows) {
    if (row.state === 'queued') continue

    const tEntry = tasks.get(row.id)
    if (tEntry) {
      const { task, run } = tEntry
      const start = task.startedAtMs ?? 0
      if (start <= 0) {
        if (task.attempts !== 0) untimed++
        continue
      }
      let end = task.endedAtMs ?? 0
      let open = false
      if (end <= 0) {
        if (task.status === 'running' && !run.isStale) {
          end = nowMs
          open = true
        } else {
          end = run.updatedAtMs ?? start
        }
      }
      spans.push({ row, startMs: start, endMs: Math.max(start, end), open })
      continue
    }

    const call = callMap.get(row.id)
    if (call) {
      const start = call.startedAtMs ?? 0
      if (start <= 0) {
        untimed++
        continue
      }
      let end = start
      let open = false
      if (call.state === 'live') {
        end = nowMs
        open = true
      } else if (call.state !== 'lost') {
        end = start + call.elapsedS * 1000
      }
      spans.push({ row, startMs: start, endMs: Math.max(start, end), open })
      continue
    }

    const sub = subMap.get(row.id)
    if (sub) {
      const start = sub.startedAtMs
      if (start <= 0) {
        untimed++
        continue
      }
      const open = sub.status === 'running'
      const end = open ? nowMs : sub.endedAtMs || start
      spans.push({ row, startMs: start, endMs: Math.max(start, end), open })
    }
  }

  for (const turn of turns) {
    if (turn.startedAtMs <= 0) continue
    const open = turn.status === 'running'
    const endMs = Math.max(turn.startedAtMs, open ? nowMs : turn.endedAtMs || turn.startedAtMs)
    const row: Row = {
      id: `main:${turn.turnId}`,
      source: 'main',
      name: turn.prompt,
      title: '',
      state: open ? 'working' : turn.status,
      who: shortModel(turn.model),
      meta: turn.tokens > 0 ? `${tokenText(turn.tokens)} tokens` : '',
      lead: '',
      hue: 0,
      seat: 0,
      runId: '',
      endedAtMs: turn.endedAtMs,
    }
    spans.push({ row, startMs: turn.startedAtMs, endMs, open })
  }

  return { spans, untimed }
}

function makeBlock(spans: Span[]): Block {
  let startMs = spans[0]!.startMs
  let endMs = spans[0]!.endMs
  for (let i = 1; i < spans.length; i++) {
    const s = spans[i]!
    if (s.startMs < startMs) startMs = s.startMs
    if (s.endMs > endMs) endMs = s.endMs
  }

  let alone: Block['alone'] = null
  const agents = spans.filter(s => s.row.source !== 'main')
  if (agents.length >= 2) {
    const byEnd = [...agents].sort((a, b) => b.endMs - a.endMs)
    const last = byEnd[0]!
    const second = byEnd[1]!
    const tail = last.endMs - second.endMs
    if (tail >= Math.max(30_000, 0.1 * (endMs - startMs)) && last.startMs < second.endMs) {
      alone = { name: last.row.name, ms: tail, open: last.open }
    }
  }

  return { startMs, endMs, spans, alone }
}

export function buildBlocks(spans: Span[]): Block[] {
  if (spans.length === 0) return []
  const sorted = [...spans].sort((a, b) => a.startMs - b.startMs)
  const blocks: Block[] = []
  let group: Span[] = [sorted[0]!]
  let latestEnd = sorted[0]!.endMs

  for (let i = 1; i < sorted.length; i++) {
    const s = sorted[i]!
    if (s.startMs - latestEnd > GAP_MS) {
      blocks.push(makeBlock(group))
      group = [s]
      latestEnd = s.endMs
    } else {
      group.push(s)
      if (s.endMs > latestEnd) latestEnd = s.endMs
    }
  }
  blocks.push(makeBlock(group))
  return blocks.reverse()
}

export function tickStepS(spanS: number, cols: number): number {
  if (spanS <= 0) return 1
  if (cols <= 0) return STEPS_S[STEPS_S.length - 1]!
  for (const step of STEPS_S) {
    if ((cols * step) / spanS >= 8) return step
  }
  return STEPS_S[STEPS_S.length - 1]!
}

export const CLAUDE = '#7d8590'

export function spanColor(row: Row): string {
  if (row.state === 'failed') return BAD
  if (row.source === 'main') return CLAUDE
  const color = hueOf(row.hue).color
  return color === BAD ? '#0891b2' : color
}

function busyMs(spans: Span[]): number {
  const sorted = [...spans].sort((a, b) => a.startMs - b.startMs)
  let busy = 0
  let curStart = 0
  let curEnd = 0
  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i]!
    if (i === 0) {
      curStart = s.startMs
      curEnd = s.endMs
    } else if (s.startMs <= curEnd) {
      if (s.endMs > curEnd) curEnd = s.endMs
    } else {
      busy += curEnd - curStart
      curStart = s.startMs
      curEnd = s.endMs
    }
  }
  if (sorted.length > 0) busy += curEnd - curStart
  return busy
}

export function turnTitle(prompt: string): string {
  const t = prompt.replace(/^(?:(?:okay|ok|alright|all right|yeah|yes|no|so|well|um+|uh+)[,.!]\s*(?:so\b[,\s]*)?|(?:okay|ok) so\b[,\s]*)+/i, '')
  return t ? t[0]!.toUpperCase() + t.slice(1) : prompt
}

export function longWords(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s long`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m long` : `${Math.floor(m / 60)}h ${m % 60}m long`
}

// Turns and agents oldest first; an agent that started during a turn follows that turn as its child.
export function nestSpans(spans: Span[]): { span: Span; child: boolean }[] {
  const main = spans.filter(s => s.row.source === 'main').sort((a, b) => a.startMs - b.startMs)
  const others = spans.filter(s => s.row.source !== 'main').sort((a, b) => a.startMs - b.startMs)
  const children = new Map<Span, Span[]>()
  const top: Span[] = [...main]
  for (const agent of others) {
    let parent: Span | null = null
    for (const m of main) {
      if (m.startMs <= agent.startMs && agent.startMs <= m.endMs) parent = m
    }
    if (parent) {
      const list = children.get(parent)
      if (list) list.push(agent)
      else children.set(parent, [agent])
    } else {
      top.push(agent)
    }
  }
  top.sort((a, b) => a.startMs - b.startMs)
  const out: { span: Span; child: boolean }[] = []
  for (const s of top) {
    out.push({ span: s, child: false })
    const kids = children.get(s)
    if (kids) {
      for (const k of kids) out.push({ span: k, child: true })
    }
  }
  return out
}

export function claudeSummary(spans: Span[]): string {
  const main = spans.filter(s => s.row.source === 'main')
  if (main.length === 0) return ''
  const busy = busyMs(main)
  if (main.length === 1) return `Claude working ${clockTime(busy)}`
  let minStart = main[0]!.startMs
  let maxEnd = main[0]!.endMs
  for (let i = 1; i < main.length; i++) {
    const s = main[i]!
    if (s.startMs < minStart) minStart = s.startMs
    if (s.endMs > maxEnd) maxEnd = s.endMs
  }
  const between = (maxEnd - minStart) - busy
  return `Claude working ${clockTime(busy)}, between turns ${clockTime(between)}`
}

function barCells(span: Span, block: Block, cols: number): { from: number; len: number } {
  const dur = block.endMs - block.startMs
  if (dur <= 0) return { from: 0, len: 1 }
  const from = Math.min(cols - 1, Math.floor(((span.startMs - block.startMs) / dur) * cols))
  const len = Math.min(cols - from, Math.max(1, Math.round(((span.endMs - span.startMs) / dur) * cols)))
  return { from, len }
}

export function textBar(span: Span, block: Block, cols: number): string {
  if (cols < 1) return ''
  const { from, len } = barCells(span, block, cols)
  return ' '.repeat(from) + '█'.repeat(len)
}

export function laneCells(spans: Span[], block: Block, cols: number): { text: string; color: string }[] {
  if (cols < 1) return []
  const cells = Array.from({ length: cols }, () => '')
  const ordered = [
    ...spans.filter(s => s.row.state !== 'failed'),
    ...spans.filter(s => s.row.state === 'failed'),
  ]
  for (const span of ordered) {
    const { from, len } = barCells(span, block, cols)
    const color = spanColor(span.row)
    for (let i = from; i < from + len; i++) cells[i] = color
  }
  const runs: { text: string; color: string }[] = []
  for (const color of cells) {
    const ch = color ? '█' : ' '
    const last = runs[runs.length - 1]
    if (last && last.color === color) {
      last.text += ch
    } else {
      runs.push({ text: ch, color })
    }
  }
  if (runs.length > 0 && runs[runs.length - 1]!.color === '') runs.pop()
  return runs
}

function formatTick(s: number): string {
  if (s === 0) return '0'
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${h ? `${h}h` : ''}${m ? `${m}m` : ''}${sec ? `${sec}s` : ''}`
}

function axisTicks(spanS: number, cols: number): { col: number; t: number; label: string }[] {
  const step = tickStepS(spanS, cols)
  const ticks: { col: number; t: number; label: string }[] = []
  let end = 0
  for (let t = 0; t <= spanS; t += step) {
    const col = spanS <= 0 ? 0 : Math.floor((t / spanS) * cols)
    const label = formatTick(t)
    if (col + label.length > cols) continue
    if (end > 0 && col <= end) continue
    ticks.push({ col, t, label })
    end = col + label.length
  }
  return ticks
}

export function axisLine(spanS: number, cols: number): string {
  let out = ''
  for (const { col, label } of axisTicks(spanS, cols)) {
    out += ' '.repeat(col - out.length) + label
  }
  return out
}

function barRect(span: Span, block: Block, px: number, color: string): string {
  const dur = block.endMs - block.startMs
  const x = dur <= 0 ? 0 : Math.min(px - 3, Math.floor(((span.startMs - block.startMs) / dur) * px))
  const width = dur <= 0 ? 3 : Math.min(px - x, Math.max(3, Math.round(((span.endMs - span.startMs) / dur) * px)))
  return `<rect x="${x}" y="1" width="${width}" height="8" rx="2" fill="${color}"/>`
}

export function barSvg(span: Span, block: Block, px: number, color: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="10" viewBox="0 0 ${px} 10">${barRect(span, block, px, color)}</svg>`
}

export function laneSvg(spans: Span[], block: Block, px: number): string {
  const ordered = [
    ...spans.filter(s => s.row.state !== 'failed'),
    ...spans.filter(s => s.row.state === 'failed'),
  ]
  const rects = ordered.map(s => barRect(s, block, px, spanColor(s.row))).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="10" viewBox="0 0 ${px} 10">${rects}</svg>`
}

export function axisSvg(spanS: number, cols: number, px: number): string {
  const ticks = axisTicks(spanS, cols).map(({ t, label }) => {
    const x = spanS <= 0 ? 0 : Math.floor((t / spanS) * px)
    return `<text x="${x}" y="11" font-size="11" fill="#888888">${label}</text>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="14" viewBox="0 0 ${px} 14">${ticks.join('')}</svg>`
}

export function Timeline({ E, w, rows, runs, calls, subs, nowMs, turns, isOpen, onToggle, onOpen }: {
  E: Els; w: number; rows: Row[]; runs: RunView[]; calls: DirectCall[]; subs: SubagentView[]; nowMs: number; turns: MainTurn[]
  isOpen: (id: string) => boolean
  onToggle: (id: string) => void | Promise<unknown>
  onOpen: (id: string) => void | Promise<unknown>
}) {
  const { Box, Text, Button, Svg } = E
  const { spans, untimed } = buildSpans(rows, runs, calls, subs, nowMs, turns)
  const blocks = buildBlocks(spans)
  const narrow = w < 50
  const durW = 8
  const nameW = Math.min(40, Math.floor(w * 0.4))
  const cols = Math.max(10, narrow ? w : w - nameW - 3 - durW)
  const px = cols * 7
  const open = isOpen('timeline')
  const shown = open ? blocks : blocks.slice(0, 3)

  return (
    <Box flexDirection="column">
      {blocks.length === 0 ? (
        <Text dimColor>Nothing to chart yet.</Text>
      ) : null}
      {shown.map(block => {
        const dur = block.endMs - block.startMs
        const main = block.spans.filter(s => s.row.source === 'main')
        const agents = block.spans.filter(s => s.row.source !== 'main')
        const modelCounts = new Map<string, number>()
        for (const s of main) {
          if (s.row.who) modelCounts.set(s.row.who, (modelCounts.get(s.row.who) ?? 0) + 1)
        }
        let model = ''
        let bestCount = 0
        for (const [m, count] of modelCounts) {
          if (count > bestCount) {
            model = m
            bestCount = count
          }
        }
        const header = [
          `Started ${feedTime(block.startMs)}`,
          longWords(dur),
          ...(agents.length > 0 ? [`${agents.length} agent${agents.length === 1 ? '' : 's'}`] : []),
          ...(main.length > 0 ? [`${main.length} Claude turn${main.length === 1 ? '' : 's'}`] : []),
          ...(model ? [model] : []),
        ].join(' · ')
        const axis = Svg
          ? <Svg source={axisSvg(dur / 1000, cols, px)} alt="time axis" width={px} height={14} />
          : <Text dimColor>{axisLine(dur / 1000, cols)}</Text>
        const renderRow = (span: Span, child: boolean) => {
          const isMain = span.row.source === 'main'
          const rawName = isMain ? turnTitle(span.row.name) : span.row.name
          const limit = (narrow ? w - durW : nameW) - 2 - (child ? 2 : 0)
          const name = rawName.length > limit
            ? `${rawName.slice(0, Math.max(0, limit - 1))}…`
            : rawName
          const colour = spanColor(span.row)
          // An array, not a fragment: a fragment lays out as its own column, putting the name under the glyph.
          const label = [
            ...(child ? [<Text key="nest" dimColor>{'└ '}</Text>] : []),
            <Text key="glyph" color={colour}>{`${GLYPH[span.row.state]} `}</Text>,
            <Button key={`row-${span.row.id}`} plain label={name} onPress={() => (isMain ? onToggle(span.row.id) : onOpen(span.row.id))} />,
          ]
          const bar = Svg
            ? <Svg source={barSvg(span, block, px, colour)} alt={name} width={px} height={10} />
            : <Text color={colour}>{textBar(span, block, cols)}</Text>
          const durText = <Text dimColor>{` ${clockTime(span.endMs - span.startMs)}`}</Text>
          const extra = [span.row.who === model ? '' : span.row.who, span.row.meta].filter(Boolean).join(' · ')
          const detail = isMain && isOpen(span.row.id) ? (
            <Box key={`detail-${span.row.id}`} flexDirection="column" paddingLeft={4}>
              <Text dimColor wrap="wrap">{span.row.name}</Text>
              {extra ? <Text dimColor>{extra}</Text> : null}
            </Box>
          ) : null
          return narrow ? (
            <Box key={`span-${span.row.id}`} flexDirection="column">
              <Box flexDirection="row">{label}{durText}</Box>
              {bar}
              {detail}
            </Box>
          ) : (
            <Box key={`span-${span.row.id}`} flexDirection="column">
              <Box flexDirection="row">
                <Box width={nameW} flexShrink={0} flexDirection="row">{label}</Box>
                <Box width={1} />
                {Svg ? bar : <Box width={cols} flexShrink={0}>{bar}</Box>}
                {durText}
              </Box>
              {detail}
            </Box>
          )
        }
        const laneKey = `lane-${block.startMs}`
        const laneOpen = isOpen(laneKey)
        const lane = main.length > 0 ? (() => {
          const laneLabel = [
            <Text key="glyph" color={CLAUDE}>{`${laneOpen ? '▾' : '▸'} `}</Text>,
            <Button key={laneKey} plain label="Claude" onPress={() => onToggle(laneKey)} />,
          ]
          const laneBar = Svg
            ? <Svg source={laneSvg(main, block, px)} alt="Claude turns" width={px} height={10} />
            : (
              <Box flexDirection="row">
                {laneCells(main, block, cols).map((run, i) => (
                  run.color ? <Text key={i} color={run.color}>{run.text}</Text> : <Text key={i}>{run.text}</Text>
                ))}
              </Box>
            )
          const laneDur = <Text dimColor>{` ${clockTime(busyMs(main))}`}</Text>
          return narrow ? (
            <Box key={laneKey} flexDirection="column">
              <Box flexDirection="row">{laneLabel}{laneDur}</Box>
              {laneBar}
            </Box>
          ) : (
            <Box key={laneKey} flexDirection="row">
              <Box width={nameW} flexShrink={0} flexDirection="row">{laneLabel}</Box>
              <Box width={1} />
              {Svg ? laneBar : <Box width={cols} flexShrink={0}>{laneBar}</Box>}
              {laneDur}
            </Box>
          )
        })() : null
        const summary = claudeSummary(block.spans)
        return (
          <Box key={`block-${block.startMs}`} flexDirection="column" marginBottom={1}>
            <Text bold>{header}</Text>
            {lane}
            {laneOpen ? nestSpans(block.spans).map(n => renderRow(n.span, n.child)) : agents.map(s => renderRow(s, false))}
            {narrow ? axis : (
              <Box flexDirection="row">
                <Box width={nameW + 1} flexShrink={0} />
                {axis}
              </Box>
            )}
            {summary ? (
              <Text dimColor wrap="wrap">{summary}</Text>
            ) : null}
            {block.alone ? (
              <Text dimColor wrap="wrap">
                {`${block.alone.name} ${block.alone.open ? 'has run alone for' : 'ran alone for'} ${clockTime(block.alone.ms)}`}
              </Text>
            ) : null}
          </Box>
        )
      })}
      {blocks.length > 3 ? (
        <Button
          key="timeline-older"
          plain
          label={open ? 'Hide earlier' : `Show ${blocks.length - 3} earlier`}
          onPress={() => onToggle('timeline')}
        />
      ) : null}
      {untimed > 0 ? (
        <Text dimColor>{`${untimed} agent${untimed === 1 ? ' has' : 's have'} no recorded times`}</Text>
      ) : null}
    </Box>
  )
}
