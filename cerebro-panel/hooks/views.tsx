import type { DirectCall, RunView, SubagentView } from '../types'
import { ACCENT, AgyCard, agyItemFromCall, agyItemFromTask, BAD, clockTime, cut, GEMINI, GOOD, hueOf, SubagentCard, tokenText, tokensOf, WARN } from './cards'
import { feedTime, taskId } from './members'
import type { Alert, FeedItem, Row } from './members'

export type Els = { Box: any; Text: any; Button: any; Svg: any | null }
export type Tab = 'overview' | 'board' | 'members' | 'handoffs'
export const BOARD_LIMIT = 40
export const DONE_LIMIT = 10
const GLYPH: Record<Row['state'], string> = { working: '●', checking: '◐', queued: '○', done: '✓', failed: '✗' }
type Act = () => void | Promise<unknown>

function toneText(Text: any, text: string, tone: FeedItem['tone']) {
  if (tone === 'good') return <Text color={GOOD}>{text}</Text>
  if (tone === 'bad') return <Text color={BAD}>{text}</Text>
  if (tone === 'warn') return <Text color={WARN}>{text}</Text>
  return <Text dimColor>{text}</Text>
}

export function Header({ E, w, status, alertCount, tab, counts, onTab }: {
  E: Els
  w: number
  status: string
  alertCount: number
  tab: Tab
  counts: { board: number; members: number; handoffs: number }
  onTab: (tab: Tab) => void | Promise<unknown>
}) {
  const { Box, Text, Button } = E
  const tabs: { id: Tab; hotkey: string; label: string }[] = [
    { id: 'overview', hotkey: '1', label: 'Overview' },
    { id: 'board', hotkey: '2', label: counts.board > 0 ? `Board ${counts.board}` : 'Board' },
    { id: 'members', hotkey: '3', label: counts.members > 0 ? `Members ${counts.members}` : 'Members' },
    { id: 'handoffs', hotkey: '4', label: counts.handoffs > 0 ? `Handoffs ${counts.handoffs}` : 'Handoffs' },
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
            hotkey={t.hotkey}
            label={t.label}
            variant={tab === t.id ? 'primary' : 'secondary'}
            onPress={() => onTab(t.id)}
          />
        ))}
      </Box>
    </Box>
  )
}

export function RowLine({ E, w, row, onOpen }: {
  E: Els
  w: number
  row: Row
  onOpen: (id: string) => void | Promise<unknown>
}) {
  const { Box, Text, Button } = E
  const glyph = GLYPH[row.state]
  const glyphEl = row.state === 'failed'
    ? <Text color={BAD}>{glyph}</Text>
    : row.state === 'done'
      ? <Text color={GOOD}>{glyph}</Text>
      : row.state === 'queued'
        ? <Text dimColor>{glyph}</Text>
        : <Text color={hueOf(row.hue).color}>{glyph}</Text>
  const showSecond = row.state === 'working' || row.state === 'checking' || row.state === 'failed'
  const room = Math.max(10, w - row.meta.length - 4)
  const name = cut(row.name, room)
  const left = room - name.length - 1
  const title = row.title !== '' && left >= 8 ? cut(row.title, left) : ''
  return (
    <Box key={`line-${row.id}`} flexDirection="column" width={w}>
      <Box flexDirection="row" justifyContent="space-between" width={w}>
        <Button
          key={`row-${row.id}`}
          plain
          label={`${row.name} · ${row.lead}`}
          onPress={() => onOpen(row.id)}
        >
          {glyphEl}
          <Text bold>{` ${name}`}</Text>
          {title !== '' ? <Text dimColor>{` ${title}`}</Text> : null}
        </Button>
        <Text dimColor>{row.meta}</Text>
      </Box>
      {showSecond ? (
        <Text wrap="truncate-end">
          {'  '}
          <Text dimColor>{row.lead}</Text>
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
  const { Box, Text, Button } = E
  if (alerts.length === 0) return null
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text bold color={BAD}>{`Needs you · ${alerts.length}`}</Text>
      {alerts.map(alert => (
        <Button
          key={`alert-${alert.id}`}
          plain
          label={`${alert.name} · ${alert.text}`}
          onPress={() => onOpen(alert.rowId)}
        >
          <Text color={alert.settled ? BAD : WARN}>! </Text>
          <Text bold>{cut(alert.name, 40)}</Text>
          {` ${cut(alert.text, Math.max(10, w - 6 - Math.min(40, alert.name.length)))}`}
        </Button>
      ))}
    </Box>
  )
}

export function Overview({ E, w, runs, rows, alerts, subs, quota, banner, empty, isOpen, onToggle, onOpen }: {
  E: Els
  w: number
  runs: RunView[]
  rows: Row[]
  alerts: Alert[]
  subs: SubagentView[]
  quota: any
  banner: string
  empty: any | null
  isOpen: (id: string) => boolean
  onToggle: (id: string) => void | Promise<unknown>
  onOpen: (id: string) => void | Promise<unknown>
}) {
  const { Box, Text, Button } = E

  const sideGroup = (source: 'call' | 'sub', title: string, colour: string, id: string) => {
    const mine = rows.filter(r => r.source === source)
    if (mine.length === 0) return null
    const live = mine.filter(r => r.state === 'working' || r.state === 'checking')
    const finished = mine.filter(r => r.state === 'done' || r.state === 'failed')
    const open = isOpen(id)
    const sum = source === 'sub' ? subs.reduce((acc, s) => acc + tokensOf(s), 0) : 0
    const right = source === 'sub'
      ? (sum > 0 ? `${tokenText(sum)} tokens` : '')
      : (live.length > 0 ? `${live.length} live` : 'idle')
    return (
      <Box key={id} flexDirection="column" marginBottom={1}>
        <Box flexDirection="row" justifyContent="space-between" width={w}>
          <Text bold color={colour}>{title}</Text>
          <Text dimColor>{right}</Text>
        </Box>
        {live.map(row => (
          <RowLine key={`row-${row.id}`} E={E} w={w} row={row} onOpen={onOpen} />
        ))}
        {finished.length > 0 ? (
          <Button
            key={`fold-${id}`}
            plain
            label={`${open ? '▾' : '▸'} Finished · ${finished.length}`}
            onPress={() => onToggle(id)}
          />
        ) : null}
        {open ? finished.map(row => (
          <RowLine key={`row-${row.id}`} E={E} w={w} row={row} onOpen={onOpen} />
        )) : null}
      </Box>
    )
  }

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
        const over = mine.filter(r => r.state === 'done' || r.state === 'failed')
        const live = mine.filter(r => r.state === 'working' || r.state === 'checking')
        const queued = mine.filter(r => r.state === 'queued')
        const id = `run:${run.runId}`
        const open = isOpen(id)
        const doneText = `${over.length} of ${mine.length} done · ${clockTime(run.elapsedS * 1000)}`
          + (run.fail > 0 ? ` · ${run.fail} failed` : '')
          + (run.isStale ? ' · stopped' : '')
        const colour = run.fail > 0 || run.isStale ? BAD : run.state === 'live' ? WARN : GOOD
        return (
          <Box key={`run-${run.runId}`} flexDirection="column" marginBottom={1}>
            <Box flexDirection="row" justifyContent="space-between" width={w}>
              <Button
                key={id}
                plain
                label={`${run.runName} · ${doneText}`}
                onPress={() => onToggle(id)}
              >
                <Text bold>{`${open ? '▾' : '▸'} ${cut(run.runName, Math.max(8, w - doneText.length - 5))}`}</Text>
              </Button>
              <Text color={colour}>{doneText}</Text>
            </Box>
            {live.map(row => (
              <RowLine key={`row-${row.id}`} E={E} w={w} row={row} onOpen={onOpen} />
            ))}
            {queued.length > 0 ? (
              <Text dimColor wrap="truncate-end">{`○ Queued · ${queued.length}: ${queued.map(r => r.name).join(', ')}`}</Text>
            ) : null}
            {open ? over.map(row => (
              <RowLine key={`row-${row.id}`} E={E} w={w} row={row} onOpen={onOpen} />
            )) : null}
          </Box>
        )
      })}
      {sideGroup('call', 'Gemini subagents', GEMINI, 'calls')}
      {sideGroup('sub', 'Claude subagents', ACCENT, 'subs')}
    </Box>
  )
}

export function Board({ E, w, feed, only, onlyName, problems, hasOldRuns, isOpen, onToggle, onOpen, onProblems, onClearOnly }: {
  E: Els
  w: number
  feed: FeedItem[]
  only: string
  onlyName: string
  problems: boolean
  hasOldRuns: boolean
  isOpen: (id: string) => boolean
  onToggle: (id: string) => void | Promise<unknown>
  onOpen: (id: string) => void | Promise<unknown>
  onProblems: (value: boolean) => void | Promise<unknown>
  onClearOnly: Act
}) {
  const { Box, Text, Button } = E
  const ordered = [...feed]
    .filter(item => (only === '' || item.rowId === only) && (!problems || item.tone === 'bad' || item.tone === 'warn'))
    .reverse()
  const shown = isOpen('board') ? ordered : ordered.slice(0, BOARD_LIMIT)
  const hidden = ordered.length - shown.length

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap={1} marginBottom={1} flexWrap="wrap">
        <Button
          key="board-all"
          label="All"
          variant={!problems ? 'primary' : 'secondary'}
          onPress={() => onProblems(false)}
        />
        <Button
          key="board-problems"
          label="Problems"
          variant={problems ? 'primary' : 'secondary'}
          onPress={() => onProblems(true)}
        />
        {only !== '' ? (
          <Button
            key="board-only"
            label={`Only ${onlyName} ✕`}
            onPress={onClearOnly}
          />
        ) : null}
      </Box>
      {shown.length === 0 ? (
        <Text dimColor>No activity yet.</Text>
      ) : (
        shown.map(item => {
          const head = `#${item.n} ${feedTime(item.atMs)} `
          const name = cut(item.name, 30)
          const text = cut(item.text, Math.max(10, w - head.length - name.length - 4))
          return item.rowId !== '' ? (
            <Button
              key={`post-${item.n}`}
              plain
              label={`#${item.n} ${item.name} ${item.text}`}
              onPress={() => onOpen(item.rowId)}
            >
              <Text dimColor>{head}</Text>
              <Text bold>{name}</Text>
              {' '}
              {toneText(Text, text, item.tone)}
            </Button>
          ) : (
            <Text key={`post-${item.n}`}>
              <Text dimColor>{head}</Text>
              <Text bold>{name}</Text>
              {' '}
              {toneText(Text, text, item.tone)}
            </Text>
          )
        })
      )}
      {hidden > 0 ? (
        <Button
          key="board-more"
          plain
          label={`▸ ${hidden} older`}
          onPress={() => onToggle('board')}
        />
      ) : null}
      {hasOldRuns ? (
        <Text dimColor wrap="wrap">Runs started by an older mini_cerebro.py have no activity log.</Text>
      ) : null}
    </Box>
  )
}

export function Members({ E, w, rows, isOpen, onToggle, onOpen }: {
  E: Els
  w: number
  rows: Row[]
  isOpen: (id: string) => boolean
  onToggle: (id: string) => void | Promise<unknown>
  onOpen: (id: string) => void | Promise<unknown>
}) {
  const { Box, Text, Button } = E
  if (rows.length === 0) {
    return <Text dimColor>No agents in this session yet.</Text>
  }
  const groups: [string, Row[]][] = [
    ['Active', rows.filter(r => r.state === 'working' || r.state === 'checking')],
    ['Queued', rows.filter(r => r.state === 'queued')],
    ['Failed', rows.filter(r => r.state === 'failed')],
    ['Finished', rows.filter(r => r.state === 'done')],
  ]
  return (
    <Box flexDirection="column">
      {groups.map(([title, list]) => {
        if (list.length === 0) return null
        const isDone = title === 'Finished'
        const fold = isDone && !isOpen('members-done')
        const shown = fold ? list.slice(-DONE_LIMIT) : list
        const hidden = list.length - shown.length
        return (
          <Box key={`mem-${title}`} flexDirection="column" marginBottom={1}>
            <Text bold>{`${title} · ${list.length}`}</Text>
            {shown.map(row => (
              <RowLine key={`row-${row.id}`} E={E} w={w} row={row} onOpen={onOpen} />
            ))}
            {hidden > 0 ? (
              <Button
                key="members-more"
                plain
                label={`▸ ${hidden} older`}
                onPress={() => onToggle('members-done')}
              />
            ) : null}
          </Box>
        )
      })}
    </Box>
  )
}

export function Detail({ E, w, rowId, runs, calls, subs, alerts, feed, nowMs, tick, onBack, onOnly, onCopy }: {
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
  onOnly: Act
  onCopy: (text: string, press: any) => void | Promise<unknown>
}) {
  const { Box, Text, Button, Svg } = E

  let found:
    | { kind: 'task'; task: RunView['tasks'][number]; seat: number }
    | { kind: 'call'; call: DirectCall; seat: number }
    | { kind: 'sub'; sub: SubagentView; seat: number }
    | null = null

  for (const run of runs) {
    const idx = run.tasks.findIndex(t => taskId(run.runId, t.key) === rowId)
    if (idx !== -1) {
      found = { kind: 'task', task: run.tasks[idx]!, seat: idx }
      break
    }
  }
  if (!found) {
    const idx = calls.findIndex(c => `call:${c.id}` === rowId)
    if (idx !== -1) found = { kind: 'call', call: calls[idx]!, seat: idx }
  }
  if (!found) {
    const idx = subs.findIndex(s => `sub:${s.key}` === rowId)
    if (idx !== -1) found = { kind: 'sub', sub: subs[idx]!, seat: idx }
  }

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

  const card = found.kind === 'task'
    ? <AgyCard item={agyItemFromTask(found.task, found.seat)} width={w} tick={tick} Box={Box} Text={Text} Svg={Svg} />
    : found.kind === 'call'
      ? <AgyCard item={agyItemFromCall(found.call, found.seat)} width={w} tick={tick} Box={Box} Text={Text} Svg={Svg} />
      : (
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
        />
      )

  const mine = alerts.filter(a => a.rowId === rowId)
  const task = found.kind === 'task' ? found.task : null
  const files = task ? (task.files ?? []) : []
  const activity = feed.filter(item => item.rowId === rowId).slice(-10)

  return (
    <Box flexDirection="column">
      {backButton}
      {card}
      {mine.map(a => (
        <Text key={`alert-${a.id}`} color={BAD} wrap="wrap">{`! ${a.text}`}</Text>
      ))}
      {task ? section('Goal', task.title ? [<Text key="goal" wrap="wrap">{task.title}</Text>] : []) : null}
      {task ? section('Owns', (task.owns ?? []).map((o, i) => (
        <Text key={`owns-${i}`} dimColor wrap="truncate-end">{o}</Text>
      ))) : null}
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
      <Box flexDirection="row" gap={1} marginTop={1} flexWrap="wrap">
        <Button key="only" label="Show on board" onPress={onOnly} />
        {task && task.log ? (
          <Button key="copy-log" label="Copy log path" onPress={(press: any) => onCopy(task.log!, press)} />
        ) : null}
      </Box>
    </Box>
  )
}
