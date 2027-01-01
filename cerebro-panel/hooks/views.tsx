import type { DirectCall, RunView, SubagentView } from '../types'
import { ACCENT, AgyCard, agyItemFromCall, agyItemFromTask, agyModel, BAD, clockTime, GEMINI, GOOD, hueOf, SubagentCard, WARN, wrapWords } from './cards'
import { feedTime, taskId } from './members'
import type { Alert, FeedItem, HistoryEntry, Row } from './members'
import { SWARM_H, swarmSvg } from './sprites'

export type Els = { Box: any; Text: any; Button: any; Svg: any | null }
export type Tab = 'now' | 'history' | 'timeline' | 'handoffs'
export const HISTORY_LIMIT = 20
export const LINGER_MS = 180_000
export const SWARM_AT = 6
export const GLYPH: Record<Row['state'], string> = { working: '●', checking: '◐', queued: '○', done: '✓', failed: '✗' }
type Act = () => void | Promise<unknown>

const isLingering = (r: Row, nowMs: number) =>
  (r.state === 'done' || r.state === 'failed') && r.endedAtMs > 0 && nowMs - r.endedAtMs >= 0 && nowMs - r.endedAtMs < LINGER_MS

function findAgent(rowId: string, runs: RunView[], calls: DirectCall[], subs: SubagentView[]) {
  for (const run of runs) {
    const idx = run.tasks.findIndex(t => taskId(run.runId, t.key) === rowId)
    if (idx !== -1) return { kind: 'task' as const, task: run.tasks[idx]!, seat: idx }
  }
  const cIdx = calls.findIndex(c => `call:${c.id}` === rowId)
  if (cIdx !== -1) return { kind: 'call' as const, call: calls[cIdx]!, seat: cIdx }
  const sIdx = subs.findIndex(s => `sub:${s.key}` === rowId)
  if (sIdx !== -1) return { kind: 'sub' as const, sub: subs[sIdx]!, seat: sIdx }
  return null
}

export function AgentCard({ E, w, rowId, runs, calls, subs, nowMs, tick, onOpen }: {
  E: Els
  w: number
  rowId: string
  runs: RunView[]
  calls: DirectCall[]
  subs: SubagentView[]
  nowMs: number
  tick: number
  onOpen?: (id: string) => void | Promise<unknown>
}) {
  const { Box, Text, Svg } = E
  const found = findAgent(rowId, runs, calls, subs)
  if (!found) return null
  const openProps = onOpen ? { Button: E.Button, open: { key: `row-${rowId}`, onPress: () => onOpen(rowId) } } : {}
  if (found.kind === 'task') {
    return <AgyCard item={agyItemFromTask(found.task, found.seat)} width={w} tick={tick} Box={Box} Text={Text} Svg={Svg} {...openProps} />
  }
  if (found.kind === 'call') {
    return <AgyCard item={agyItemFromCall(found.call, found.seat)} width={w} tick={tick} Box={Box} Text={Text} Svg={Svg} {...openProps} />
  }
  return (
    <SubagentCard
      item={found.sub}
      seat={found.seat}
      hue={typeof found.sub.hue === 'number' ? found.sub.hue : found.seat}
      width={w}
      nowMs={nowMs}
      tick={tick}
      Box={Box}
      Text={Text}
      Svg={Svg}
      {...openProps}
    />
  )
}

function toneText(Text: any, text: string, tone: FeedItem['tone']) {
  if (tone === 'good') return <Text color={GOOD}>{text}</Text>
  if (tone === 'bad') return <Text color={BAD}>{text}</Text>
  if (tone === 'warn') return <Text color={WARN}>{text}</Text>
  return <Text dimColor>{text}</Text>
}

function runSummary(Text: any, run: RunView | undefined, finished: number, total: number) {
  const elapsed = run ? clockTime(run.elapsedS * 1000) : '0:00'
  const fail = run?.fail ?? 0
  const isStale = run?.isStale ?? false
  const state = run?.state ?? ''
  const doneText = `${finished} of ${total} done · ${elapsed}`
    + (fail > 0 ? ` · ${fail} failed` : '')
    + (isStale ? ' · stopped' : '')
  const colour = fail > 0 || isStale ? BAD : state === 'live' ? WARN : GOOD
  return <Text color={colour}>{doneText}</Text>
}

function NameLines({ E, id, label, lead, name, width, right, onPress }: {
  E: Els
  id: string
  label: string
  lead: any
  name: string
  width: number
  right: any | null
  onPress: Act
}) {
  const { Box, Text, Button } = E
  const lines = wrapWords(name, width)
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" justifyContent="space-between">
        <Button key={id} plain label={label} onPress={onPress}>
          {lead}
          <Text bold>{lines[0] ?? ''}</Text>
        </Button>
        {right}
      </Box>
      {lines.slice(1).map((line, i) => (
        <Text key={`${id}-l${i + 1}`} bold>{`  ${line}`}</Text>
      ))}
    </Box>
  )
}

export function Header({ E, w, status, alertCount, tab, counts, onTab }: {
  E: Els
  w: number
  status: string
  alertCount: number
  tab: Tab
  counts: { now: number; history: number; handoffs: number }
  onTab: (tab: Tab) => void | Promise<unknown>
}) {
  const { Box, Text, Button } = E
  const tabs: { id: Tab; label: string }[] = [
    { id: 'now', label: counts.now > 0 ? `Now ${counts.now}` : 'Now' },
    { id: 'history', label: counts.history > 0 ? `History ${counts.history}` : 'History' },
    { id: 'timeline', label: 'Timeline' },
    { id: 'handoffs', label: counts.handoffs > 0 ? `Handoffs ${counts.handoffs}` : 'Handoffs' },
  ]
  return (
    <Box flexDirection="column" width={w} marginBottom={1}>
      <Box flexDirection="row" justifyContent="space-between" marginBottom={1}>
        <Text bold>Cerebro</Text>
        {status !== '' ? (
          <Text bold color={alertCount > 0 ? BAD : GOOD}>{status}</Text>
        ) : (
          <Text dimColor>idle</Text>
        )}
      </Box>
      <Box flexDirection="row" gap={1} flexWrap="wrap">
        {tabs.map(t => (
          <Button
            key={`tab-${t.id}`}
            label={t.label}
            variant={tab === t.id ? 'primary' : 'secondary'}
            onPress={() => onTab(t.id)}
          />
        ))}
      </Box>
    </Box>
  )
}

export function RowLine({ E, w, row, when, onOpen }: {
  E: Els
  w: number
  row: Row
  when: boolean
  onOpen: (id: string) => void | Promise<unknown>
}) {
  const { Box, Text } = E
  const glyph = GLYPH[row.state]
  const glyphEl = row.state === 'failed'
    ? <Text color={BAD}>{`${glyph} `}</Text>
    : row.state === 'done'
      ? <Text color={GOOD}>{`${glyph} `}</Text>
      : row.state === 'queued'
        ? <Text dimColor>{`${glyph} `}</Text>
        : <Text color={hueOf(row.hue).color}>{`${glyph} `}</Text>
  return (
    <Box key={`line-${row.id}`} flexDirection="column" width={w}>
      <NameLines
        E={E}
        id={`row-${row.id}`}
        label={`${row.name} · ${row.lead}`}
        lead={glyphEl}
        name={row.name}
        width={Math.max(10, w - row.meta.length - 5)}
        right={<Text dimColor>{row.meta}</Text>}
        onPress={() => onOpen(row.id)}
      />
      {row.title !== '' ? wrapWords(row.title, w - 2).map((line, i) => (
        <Text key={`title-${i}`} dimColor>{`  ${line}`}</Text>
      )) : null}
      {row.state !== 'queued' ? (
        <Text wrap="wrap">
          {'  '}
          {when && row.endedAtMs > 0 ? <Text dimColor>{`${feedTime(row.endedAtMs)} · `}</Text> : null}
          {row.state === 'failed' ? <Text color={BAD}>{row.lead}</Text> : <Text dimColor>{row.lead}</Text>}
          {row.who !== '' ? <Text dimColor>{` · ${row.who}`}</Text> : null}
        </Text>
      ) : null}
    </Box>
  )
}

export function AlertList({ E, w, alerts, onOpen }: {
  E: Els
  w: number
  alerts: Alert[]
  onOpen: (id: string) => void | Promise<unknown>
}) {
  const { Box, Text } = E
  if (alerts.length === 0) return null
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text bold color={BAD}>{`Needs you · ${alerts.length}`}</Text>
      {alerts.map(alert => (
        <Box key={`al-${alert.id}`} flexDirection="column">
          <NameLines
            E={E}
            id={`alert-${alert.id}`}
            label={`${alert.name} · ${alert.text}`}
            lead={<Text color={alert.settled ? BAD : WARN}>! </Text>}
            name={alert.name}
            width={w - 4}
            right={null}
            onPress={() => onOpen(alert.rowId)}
          />
          {wrapWords(alert.text, w - 2).map((line, i) => (
            <Text key={`al-${alert.id}-${i}`} color={alert.settled ? BAD : WARN}>{`  ${line}`}</Text>
          ))}
        </Box>
      ))}
    </Box>
  )
}

export function Now({ E, w, runs, calls, subs, rows, alerts, quota, banner, empty, finished, nowMs, tick, onOpen }: {
  E: Els
  w: number
  runs: RunView[]
  calls: DirectCall[]
  subs: SubagentView[]
  rows: Row[]
  alerts: Alert[]
  quota: any
  banner: string
  empty: any | null
  finished: number
  nowMs: number
  tick: number
  onOpen: (id: string) => void | Promise<unknown>
}) {
  const { Box, Text, Svg } = E
  const px = Math.max(120, Math.floor(w * 7))

  const liveGroup = (source: 'call' | 'sub', title: string, colour: string, id: string) => {
    const live = rows.filter(r => r.source === source && (r.state === 'working' || r.state === 'checking'))
    const lingering = rows.filter(r => r.source === source && isLingering(r, nowMs))
    const shown = [...live, ...lingering]
    if (shown.length === 0) return null
    const doneCount = lingering.length
    const failedCount = lingering.filter(r => r.state === 'failed').length
    return (
      <Box key={id} flexDirection="column" marginBottom={1}>
        <Box flexDirection="row" justifyContent="space-between" width={w}>
          <Text bold color={colour}>{title}</Text>
          <Text dimColor>{`${live.length} live`}</Text>
        </Box>
        {Svg && shown.length >= SWARM_AT ? (
          <Svg source={swarmSvg({ done: doneCount, total: shown.length, failed: failedCount, width: px })} alt={`Swarm: ${doneCount} of ${shown.length} done, ${failedCount} failed`} width={px} height={SWARM_H} />
        ) : null}
        {shown.map(row => (
          <AgentCard key={`row-${row.id}`} E={E} w={w} rowId={row.id} runs={runs} calls={calls} subs={subs} nowMs={nowMs} tick={tick} onOpen={onOpen} />
        ))}
      </Box>
    )
  }

  const anyLive = rows.some(r => r.state === 'working' || r.state === 'checking' || r.state === 'queued')

  return (
    <Box flexDirection="column">
      {quota}
      {banner !== '' ? (
        <Box marginBottom={1}>
          <Text bold color={BAD}>{banner}</Text>
        </Box>
      ) : null}
      <AlertList E={E} w={w} alerts={alerts} onOpen={onOpen} />
      {empty}
      {runs.map(run => {
        const mine = rows.filter(r => r.runId === run.runId)
        const live = mine.filter(r => r.state === 'working' || r.state === 'checking')
        const lingering = mine.filter(r => isLingering(r, nowMs))
        const queued = mine.filter(r => r.state === 'queued')
        if (live.length === 0 && queued.length === 0 && lingering.length === 0) return null
        const over = mine.filter(r => r.state === 'done' || r.state === 'failed')
        const failed = mine.filter(r => r.state === 'failed')
        const runSwarm = Boolean(Svg) && mine.length >= SWARM_AT
        const cards = [...live, ...lingering]
        return (
          <Box key={`run-${run.runId}`} flexDirection="column" marginBottom={1}>
            <Box flexDirection="row" justifyContent="space-between" width={w}>
              <Text bold wrap="wrap">{run.runName}</Text>
              {runSummary(Text, run, over.length, mine.length)}
            </Box>
            {runSwarm ? (
              <Svg source={swarmSvg({ done: over.length, total: mine.length, failed: failed.length, width: px })} alt={`Swarm: ${over.length} of ${mine.length} done, ${failed.length} failed`} width={px} height={SWARM_H} />
            ) : null}
            {cards.map(row => {
              const task = !runSwarm && Svg ? run.tasks.find(t => taskId(run.runId, t.key) === row.id) : undefined
              const workers = task && task.mode === 'swarm' && task.status === 'running' && task.swarm
                ? task.swarm.members.filter(m => m.role !== 'coordinator').length
                : 0
              const card = (
                <AgentCard key={`row-${row.id}`} E={E} w={w} rowId={row.id} runs={runs} calls={calls} subs={subs} nowMs={nowMs} tick={tick} onOpen={onOpen} />
              )
              if (workers >= 2) {
                return (
                  <Box key={`sw-${row.id}`} flexDirection="column">
                    <Svg source={swarmSvg({ done: 0, total: workers, failed: 0, width: px })} alt={`Swarm: 0 of ${workers} done, 0 failed`} width={px} height={SWARM_H} />
                    {card}
                  </Box>
                )
              }
              return card
            })}
            {queued.length > 0 ? (
              <Text dimColor wrap="wrap">{`○ Queued · ${queued.length}: ${queued.map(r => r.name).join(', ')}`}</Text>
            ) : null}
          </Box>
        )
      })}
      {liveGroup('call', 'Gemini subagents', GEMINI, 'calls')}
      {liveGroup('sub', 'Claude subagents', ACCENT, 'subs')}
      {!anyLive && empty === null ? (
        <Text dimColor>
          {finished > 0 ? `Nothing is running. ${finished} finished, see History.` : 'Nothing is running.'}
        </Text>
      ) : null}
    </Box>
  )
}

export function History({ E, w, runs, entries, isOpen, onToggle, onOpen }: {
  E: Els
  w: number
  runs: RunView[]
  entries: HistoryEntry[]
  isOpen: (id: string) => boolean
  onToggle: (id: string) => void | Promise<unknown>
  onOpen: (id: string) => void | Promise<unknown>
}) {
  const { Box, Text, Button } = E
  if (entries.length === 0) {
    return <Text dimColor>Nothing has finished yet.</Text>
  }
  const shown = isOpen('history') ? entries : entries.slice(0, HISTORY_LIMIT)
  const hidden = entries.length - shown.length
  return (
    <Box flexDirection="column">
      {shown.map(entry => {
        const run = entry.runId !== '' ? runs.find(r => r.runId === entry.runId) : undefined
        return (
          <Box key={`hist-${entry.id}`} flexDirection="column" marginBottom={1}>
            {entry.runId !== '' ? (
              <Box flexDirection="row" justifyContent="space-between" width={w}>
                <Text bold wrap="wrap">{run?.runName ?? ''}</Text>
                {runSummary(Text, run, entry.rows.length, run ? run.tasks.length : entry.rows.length)}
              </Box>
            ) : null}
            {entry.rows.map(row => (
              <RowLine key={`row-${row.id}`} E={E} w={w} row={row} when={true} onOpen={onOpen} />
            ))}
          </Box>
        )
      })}
      {hidden > 0 ? (
        <Button
          key="history-more"
          plain
          label={`▸ ${hidden} older`}
          onPress={() => onToggle('history')}
        />
      ) : null}
    </Box>
  )
}

export function Detail({ E, w, rowId, runs, calls, subs, alerts, feed, nowMs, tick, onBack, onCopy }: {
  E: Els
  w: number
  rowId: string
  runs: RunView[]
  calls: DirectCall[]
  subs: SubagentView[]
  alerts: Alert[]
  feed: FeedItem[]
  nowMs: number
  tick: number
  onBack: Act
  onCopy: (text: string, press: any) => void | Promise<unknown>
}) {
  const { Box, Text, Button } = E

  const found = findAgent(rowId, runs, calls, subs)

  const section = (title: string, lines: any[]) => {
    if (lines.length === 0) return null
    return (
      <Box key={`sec-${title}`} flexDirection="column" marginTop={1}>
        <Text bold>{title}</Text>
        {lines}
      </Box>
    )
  }

  const backButton = (
    <Box marginBottom={1}>
      <Button key="back" label="← Back" onPress={onBack} />
    </Box>
  )

  if (!found) {
    return (
      <Box flexDirection="column">
        {backButton}
        <Text dimColor>This agent is no longer listed.</Text>
      </Box>
    )
  }

  const mine = alerts.filter(a => a.rowId === rowId)
  const task = found.kind === 'task' ? found.task : null
  const files = task ? (task.files ?? []) : []
  const activity = feed.filter(item => item.rowId === rowId).slice(-10)

  return (
    <Box flexDirection="column">
      {backButton}
      <AgentCard E={E} w={w} rowId={rowId} runs={runs} calls={calls} subs={subs} nowMs={nowMs} tick={tick} />
      {mine.map(a => (
        <Text key={`alert-${a.id}`} color={BAD} wrap="wrap">{`! ${a.text}`}</Text>
      ))}
      {task ? section('Owns', (task.owns ?? []).map((o, i) => (
        <Text key={`owns-${i}`} dimColor wrap="truncate-end">{o}</Text>
      ))) : null}
      {task && task.swarm ? section('Swarm', [
        ...(task.swarm.title ? [<Text key="sw-title" bold wrap="truncate-end">{task.swarm.title}</Text>] : []),
        ...(task.swarm.goal ? [<Text key="sw-goal" dimColor wrap="truncate-end">{task.swarm.goal}</Text>] : []),
        ...task.swarm.threads.map((th, i) => (
          <Text key={`sw-th-${i}`} dimColor wrap="truncate-end">{`${th.title} · ${th.tasks.join(', ')}`}</Text>
        )),
      ]) : null}
      {task && task.swarm ? section(`Roster · ${task.swarm.members.length}`, task.swarm.members.map((m, i) => {
        // agy leaves members at RUNNING even after the swarm ends, so only show phase while the task is running.
        const state = m.killed ? 'killed' : task.status === 'running' && m.phase ? m.phase.toLowerCase() : 'ended'
        const role = m.role === 'coordinator' ? 'coordinator' : 'worker'
        return (
          <Text key={`sw-m-${i}`} wrap="truncate-end">{`${m.name} · ${role} · ${state} · ${agyModel(m.model)}`}</Text>
        )
      })) : null}
      {task && task.swarm ? section(`Board · last ${Math.min(8, task.swarm.board.length)} of ${task.swarm.boardTotal}`, task.swarm.board.slice(-8).map((p, i) => {
        const firstLine = (p.text.split(/\r?\n/)[0] ?? '').replace(/\s+/g, ' ').trim().slice(0, 160)
        return (
          <Text key={`sw-b-${i}`} wrap="truncate-end">{`#${p.seq} ${p.agent}: ${firstLine}`}</Text>
        )
      })) : null}
      {task ? section(`Files changed · ${task.filesTotal ?? files.length}`, files.map((f, i) => (
        <Text key={`file-${i}`} wrap="truncate-end">
          {f.path}
          <Text color={GOOD}>{` +${f.add}`}</Text>
          <Text color={BAD}>{` −${f.del}`}</Text>
        </Text>
      ))) : null}
      {task ? section('Check output', (task.checkOutput ?? []).length > 0 ? [
        <Box key="check-out" mono flexDirection="column">
          {(task.checkOutput ?? []).map((line, i) => (
            <Text key={`co-${i}`} dimColor wrap="truncate-end">{line}</Text>
          ))}
        </Box>,
      ] : []) : null}
      {section('Activity', activity.map(item => (
        <Text key={`act-${item.n}`} wrap="truncate-end">
          {toneText(Text, `${feedTime(item.atMs)} ${item.text}`, item.tone)}
        </Text>
      )))}
      {task && task.log ? (
        <Box flexDirection="row" gap={1} marginTop={1} flexWrap="wrap">
          <Button key="copy-log" label="Copy log path" onPress={(press: any) => onCopy(task.log!, press)} />
        </Box>
      ) : null}
    </Box>
  )
}
