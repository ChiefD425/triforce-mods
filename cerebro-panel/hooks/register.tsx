import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

// The /mods switchboard: "cerebro-panel": false in ~/.claude/mods/switches.json turns this mod off in every chat.
let switchedOff = false
let switchWatch: { cancel: () => void } | null = null

async function readSwitch($: EngineInterface): Promise<void> {
  try {
    const home = ((await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || '').replace(/\\/g, '/')
    const path = `${home}/.claude/mods/switches.json`
    if (!home || !(await $.fs.exists(path))) {
      switchedOff = false
      return
    }
    const json = JSON.parse(String(await $.fs.read(path))) as Record<string, unknown> | null
    switchedOff = !!json && typeof json === 'object' && json['cerebro-panel'] === false
  } catch {
    switchedOff = false
  }
}

function watchSwitch($: EngineInterface): void {
  switchWatch ??= $.clock.every(3000, () => {
    void readSwitch($)
  })
}

import type { DirectCall, MainTurn, RunView, SubagentView, SwarmView, TaskView, Usage } from '../types'
import { completeTurn, startTurn, stepTurn } from './mainturns'
import { handoffTitle, newestHandoffs, resumePrompt, parseResumeArgs } from './handoffs'
import {
  applyAgentList,
  describeTool,
  hasRunningBackground,
  linkSpawn,
  noteToolUse,
  noteTurnComplete,
  noteTurnStep,
  recordFinish,
  recordStart,
} from './subagents'
import { tokensOf } from './cards'
import { Detail, Header, History, Now } from './views'
import { Timeline } from './timeline'
import type { Tab } from './views'
import { buildAlerts, buildFeed, buildHistory, buildRows, openAlerts, statusText } from './members'
import {
  asUsed,
  claudeQuotaFrom,
  formatReset,
  isQuotaProcess,
  nextQuotaPollAt,
  parseQuota,
  QUOTA_COMMAND,
  QUOTA_RETRY_MS,
  quotaColor,
  shouldPollQuota,
  showGeminiCard,
  weeklyQuotaColor,
} from './quota'
import type { Quota, QuotaFamily, QuotaWindow } from './quota'
export async function loadSubagents($: EngineInterface, sessionId: string): Promise<SubagentView[]> {
  try {
    const raw = await $.store.get('subagents')
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const map = raw as Record<string, SubagentView[]>
      const list = map[sessionId]
      if (Array.isArray(list)) {
        return list
      }
    }
    return []
  } catch {
    return []
  }
}

function sessionStartTime(views: SubagentView[]): number {
  if (!views || views.length === 0) return 0
  let min = Infinity
  for (const v of views) {
    if (typeof v.startedAtMs === 'number' && v.startedAtMs < min) {
      min = v.startedAtMs
    }
  }
  return min === Infinity ? 0 : min
}

export async function saveSubagents(
  $: EngineInterface,
  sessionId: string,
  list: SubagentView[]
): Promise<void> {
  try {
    let map: Record<string, SubagentView[]> = {}
    try {
      const raw = await $.store.get('subagents')
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        map = { ...(raw as Record<string, SubagentView[]>) }
      }
    } catch {}
    map[sessionId] = list

    const entries = Object.entries(map)
    if (entries.length > 20) {
      entries.sort((a, b) => sessionStartTime(b[1]) - sessionStartTime(a[1]))
      const trimmed = Object.fromEntries(entries.slice(0, 20))
      await $.store.set('subagents', trimmed)
    } else {
      await $.store.set('subagents', map)
    }
  } catch {}
}

export async function loadMainTurns($: EngineInterface, sessionId: string): Promise<MainTurn[]> {
  try {
    const raw = await $.store.get('mainturns')
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const map = raw as Record<string, MainTurn[]>
      const list = map[sessionId]
      if (Array.isArray(list)) {
        return list
      }
    }
    return []
  } catch {
    return []
  }
}

function newestMainTurnTime(turns: MainTurn[]): number {
  let max = 0
  for (const t of turns) {
    if (typeof t.startedAtMs === 'number' && t.startedAtMs > max) max = t.startedAtMs
  }
  return max
}

export async function saveMainTurns(
  $: EngineInterface,
  sessionId: string,
  list: MainTurn[]
): Promise<void> {
  try {
    let map: Record<string, MainTurn[]> = {}
    try {
      const raw = await $.store.get('mainturns')
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        map = { ...(raw as Record<string, MainTurn[]>) }
      }
    } catch {}
    map[sessionId] = list

    const entries = Object.entries(map)
    if (entries.length > 20) {
      entries.sort((a, b) => newestMainTurnTime(b[1]) - newestMainTurnTime(a[1]))
      const trimmed = Object.fromEntries(entries.slice(0, 20))
      await $.store.set('mainturns', trimmed)
    } else {
      await $.store.set('mainturns', map)
    }
  } catch {}
}


const PANE = 'cerebro-runs'
export const SESSION_START = Date.now()
let sessionStartMs = SESSION_START
let sessionStartResolved = false

export async function resolveSessionStart($: EngineInterface, nowMs: number): Promise<number> {
  try {
    const id = await $.session.id()
    const raw = await $.store.get('sessionStarts')
    const map: Record<string, number> =
      raw !== null && typeof raw === 'object' && !Array.isArray(raw)
        ? { ...(raw as Record<string, number>) }
        : {}
    if (typeof map[id] === 'number') {
      return map[id]
    }
    // First sighting may come hours into a session (the mod installed mid-way): go back to when it began.
    const began = (await $.session.usage().catch(() => undefined))?.startedAt
    map[id] = typeof began === 'number' && began > 0 && began < nowMs ? began : nowMs
    const sortedEntries = Object.entries(map)
      .filter((entry): entry is [string, number] => typeof entry[1] === 'number')
      .sort((a, b) => b[1] - a[1])
      .slice(0, 50)
    const trimmedMap: Record<string, number> = Object.fromEntries(sortedEntries)
    await $.store.set('sessionStarts', trimmedMap)
    return map[id]
  } catch (err) {
    console.error('resolveSessionStart error:', err)
    return SESSION_START
  }
}

export const PS_PROCESS_SCRIPT =
  `$now = Get-Date; 'PID PPID ELAPSED_SECONDS COMMANDLINE'; Get-CimInstance Win32_Process -Filter "Name = 'agy.exe' or Name = 'python.exe' or Name = 'pythonw.exe' or Name = 'node.exe'" | ForEach-Object { $elapsed = if ($_.CreationDate) { [int][Math]::Max(0, [Math]::Floor(($now - $_.CreationDate).TotalSeconds)) } else { 0 }; $cmd = if ($_.CommandLine) { $_.CommandLine -replace '[\\r\\n]+', ' ' } else { '' }; "$($_.ProcessId) $($_.ParentProcessId) $elapsed $cmd" }`

const autoOpenedForAtom = atom({ plugin: 'cerebro-panel', key: 'autoOpenedFor' } as const, '')
const pollAtom = atom({ plugin: 'cerebro-panel', key: 'poll' } as const, { at: 0, files: 0, error: '', runsDir: '' })
const subagentsVersionAtom = atom({ plugin: 'cerebro-panel', key: 'subagentsVersion' } as const, 0)
const quotaVersionAtom = atom({ plugin: 'cerebro-panel', key: 'quotaVersion' } as const, 0)
const NO_VIEW = { tab: 'now', sel: '', open: [] as string[], seen: [] as string[] }
const viewAtom = atom({ plugin: 'cerebro-panel', key: 'view' } as const, NO_VIEW)

// Module-level variables
let latestRuns: RunView[] = []
let latestDirectCalls: DirectCall[] = []
let latestRunsDir = ''
let subagents: SubagentView[] = []
let mainTurns: MainTurn[] = []
let subagentSessionId = ''
let latestQuota: Quota | null = null
// Claude's own 5-hour and weekly limits, as the engine last measured them.
let latestClaude: QuotaFamily | null = null
let quotaPolledAt = 0
// Every open session polls, so an idle one must cost next to nothing: after a minute without live work or
// a turn, only every 5th tick runs.
const IDLE_AFTER_TICKS = 30
const IDLE_EVERY = 5
let idleTicks = 0
// The call log's text, reused until its size or mtime changes
let callsCache: { stamp: string; text: string } | null = null
let quotaInFlight = false
let quotaFailing = false
export function setSubagentsForTest(list: SubagentView[]): void { subagents = list }
export function setQuotaForTest(q: Quota | null): void { latestQuota = q }

// Module-level cache: file name -> { mtimeMs, view }
const runCache = new Map<string, { mtimeMs: number; view: RunView }>()

export function selectSessionRuns(views: RunView[], sinceMs: number, sessionId = ''): RunView[] {
  // Newest attempt wins: drop a run file whose every task key reappears in a newer file of the same run name.
  const scoped = sessionId ? views.filter(r => r.session === sessionId) : views
  const seen = new Map<string, Set<string>>()
  const latest = [...scoped]
    .sort((a, b) => (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0))
    .filter(r => {
      const keys = seen.get(r.runName) ?? new Set<string>()
      const superseded = r.runName !== '' && r.tasks.length > 0 && r.tasks.every(t => keys.has(t.key))
      for (const t of r.tasks) keys.add(t.key)
      seen.set(r.runName, keys)
      return !superseded
    })
  const kept = latest
    .filter(r => {
      if (sessionId) return true
      if (r.state === 'live' && !r.isStale) return true
      const t = Date.parse(r.startedAt)
      return !Number.isNaN(t) && t >= sinceMs
    })
    // A stale run's process is gone, so its unfinished tasks are lost, not running.
    .map(r => (r.isStale ? { ...r, tasks: r.tasks.map(t => (isFinishedTask(t) ? t : { ...t, status: 'lost' })) } : r))
  return kept.sort((a, b) => {
    const aLive = a.state === 'live' && !a.isStale
    const bLive = b.state === 'live' && !b.isStale
    if (aLive !== bLive) {
      return aLive ? -1 : 1
    }
    const aTime = Date.parse(a.startedAt) || 0
    const bTime = Date.parse(b.startedAt) || 0
    return bTime - aTime
  })
}

export function isFinishedTask(t: { status: string }): boolean {
  return t.status !== 'running' && t.status !== 'queued'
}

function getFirstToken(cmd: string): string {
  const trimmed = cmd.trim()
  if (trimmed.startsWith('"')) {
    const end = trimmed.indexOf('"', 1)
    if (end !== -1) {
      return trimmed.slice(0, end + 1)
    }
  } else if (trimmed.startsWith("'")) {
    const end = trimmed.indexOf("'", 1)
    if (end !== -1) {
      return trimmed.slice(0, end + 1)
    }
  }
  return trimmed.split(/\s+/)[0] ?? ''
}

function isAgyProcess(args: string): boolean {
  const firstToken = getFirstToken(args)
  let unquoted = firstToken
  if (
    (unquoted.startsWith('"') && unquoted.endsWith('"')) ||
    (unquoted.startsWith("'") && unquoted.endsWith("'"))
  ) {
    unquoted = unquoted.slice(1, -1)
  }
  const basename = unquoted.split(/[/\\]/).pop() ?? ''
  const noExt = basename.replace(/\.exe$/i, '')
  return noExt.toLowerCase() === 'agy'
}

export function parseEtime(text: string): number {
  if (typeof text !== 'string') return 0
  const trimmed = text.trim()
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed)
  }
  const m = trimmed.match(/^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/)
  if (!m) return 0
  const days = m[1] ? Number(m[1]) : 0
  const hours = m[2] ? Number(m[2]) : 0
  const minutes = Number(m[3])
  const seconds = Number(m[4])
  return days * 86400 + hours * 3600 + minutes * 60 + seconds
}

// agy-print.js writes ISO strings, while tests and older callers may pass epoch ms.
function tsMs(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  if (typeof v === 'string') {
    const ms = Date.parse(v)
    return Number.isFinite(ms) ? ms : 0
  }
  return 0
}

export function buildDirectCalls(
  psText: string,
  jsonlText: string,
  nowMs: number,
  sinceMs = 0,
  cerebroDirs: ReadonlySet<string> = new Set(),
  sessionId = '',
): DirectCall[] {
  const psLines = psText.split('\n')
  const psRows: { pid: number; ppid: number; etimes: number; args: string }[] = []
  const psRowsByPid = new Map<number, { pid: number; ppid: number; etimes: number; args: string }>()

  for (let i = 1; i < psLines.length; i++) {
    const line = psLines[i]?.trim() ?? ''
    if (!line) continue
    const m = line.match(/^(\d+)\s+(\d+)\s+([\d:-]+)\s+(.*)$/)
    if (!m) continue
    const args = m[4] ?? ''
    if (isQuotaProcess(args)) continue
    const row = {
      pid: Number(m[1]),
      ppid: Number(m[2]),
      etimes: parseEtime(m[3]),
      args,
    }
    psRows.push(row)
    psRowsByPid.set(row.pid, row)
  }

  // Parse jsonlText
  const starts = new Map<string, any>()
  const ends = new Map<string, any>()
  const startOrder: string[] = []

  for (const line of jsonlText.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const obj = JSON.parse(trimmed)
      if (obj.ev === 'start' && typeof obj.id === 'string') {
        if (String(obj.head ?? '').trim() === '/quota') continue
        starts.set(obj.id, obj)
        startOrder.push(obj.id)
      } else if (obj.ev === 'end' && typeof obj.id === 'string') {
        ends.set(obj.id, obj)
      }
    } catch {
      // ignore malformed lines
    }
  }

  // Find live agy calls in ps
  const livePsCalls: typeof psRows = []
  for (const row of psRows) {
    const args = row.args
    const isAgy = isAgyProcess(args)
    const isPrint = args.includes(' --print') || args.includes(' -p ')
    const isNotHub = !args.includes('--hub')
    if (isAgy && isPrint && isNotHub) {
      // Cerebro may launch agy through the token wrapper, so look a few ancestors up, not just the parent.
      let ancestor = psRowsByPid.get(row.ppid)
      let underCerebro = false
      for (let depth = 0; ancestor && depth < 4; depth++) {
        if (ancestor.args.includes('mini_cerebro.py')) {
          underCerebro = true
          break
        }
        ancestor = psRowsByPid.get(ancestor.ppid)
      }
      if (underCerebro) continue // Cerebro tasks have their own card
      livePsCalls.push(row)
    }
  }

  const liveCalls: DirectCall[] = []
  const claimedLivePids = new Set<number>()
  const claimedStartIds = new Set<string>()

  // Log pairing: start line without end line
  for (const [id, start] of starts.entries()) {
    if (!ends.has(id)) {
      if (start.container === true) {
        const startTs = tsMs(start.ts)
        const ageMs = nowMs - startTs
        if (ageMs < 25 * 60_000) {
          claimedStartIds.add(id)
          if (!sessionId || start.session === sessionId) {
            liveCalls.push({
              id,
              state: 'live',
              head: typeof start.head === 'string' ? start.head : '',
              model: typeof start.model === 'string' ? start.model : '',
              cwd: typeof start.cwd === 'string' ? start.cwd : '',
              elapsedS: Math.round(ageMs / 1000),
              inputTokens: 0,
              outputTokens: 0,
              startedAtMs: startTs,
            })
          }
        }
        continue
      }
      // A call on another machine has no agy child here, only ssh: the wrapper itself shows it is running.
      const wrapper = psRowsByPid.get(start.pid)
      const childRow = psRows.find(r => r.ppid === start.pid) ?? (wrapper?.args.includes('agy-print.js') ? wrapper : undefined)
      if (childRow) {
        claimedLivePids.add(childRow.pid)
        claimedStartIds.add(id)
        if (!sessionId || start.session === sessionId) {
          liveCalls.push({
            id,
            state: 'live',
            head: typeof start.head === 'string' ? start.head : '',
            model: typeof start.model === 'string' ? start.model : '',
            cwd: typeof start.cwd === 'string' ? start.cwd : '',
            elapsedS: childRow.etimes,
            inputTokens: 0,
            outputTokens: 0,
            startedAtMs: tsMs(start.ts),
          })
        }
      }
    }
  }

  // Live bare calls in ps that weren't claimed as a wrapper's child
  if (!sessionId) {
    for (const row of livePsCalls) {
      if (claimedLivePids.has(row.pid)) continue
      const parts = row.args.split(/\s+/)
      const mIdx = parts.indexOf('--model')
      let model = mIdx >= 0 && mIdx + 1 < parts.length ? (parts[mIdx + 1] ?? '') : ''
      if ((model.startsWith('"') && model.endsWith('"')) || (model.startsWith("'") && model.endsWith("'"))) {
        model = model.slice(1, -1)
      }

      let head = ''
      const pIdx = row.args.indexOf('--print ')
      const pShortIdx = row.args.indexOf('-p ')
      if (pIdx >= 0) {
        head = row.args.slice(pIdx + '--print '.length).trim()
      } else if (pShortIdx >= 0) {
        head = row.args.slice(pShortIdx + '-p '.length).trim()
      }
      if ((head.startsWith('"') && head.endsWith('"')) || (head.startsWith("'") && head.endsWith("'"))) {
        head = head.slice(1, -1).trim()
      }
      head = head.replace(/\s+/g, ' ').slice(0, 80)

      liveCalls.push({
        id: `ps-${row.pid}`,
        state: 'live',
        head,
        model,
        cwd: '',
        elapsedS: row.etimes,
        inputTokens: 0,
        outputTokens: 0,
        startedAtMs: nowMs - row.etimes * 1000,
      })
    }
  }

  // Finished and lost calls from jsonl
  const pastCalls: { call: DirectCall; startTs: number }[] = []
  for (const id of startOrder) {
    if (claimedStartIds.has(id)) continue
    const start = starts.get(id)
    if (!start) continue
    if (sessionId && start.session !== sessionId) continue

    const startTs = tsMs(start.ts)
    const end = ends.get(id)
    if (end) {
      const endTs = tsMs(end.ts)
      const elapsedS = Math.max(0, Math.round((endTs - startTs) / 1000))
      pastCalls.push({
        call: {
          id,
          state: end.ok ? 'done' : 'fail',
          head: typeof start.head === 'string' ? start.head : '',
          model: typeof start.model === 'string' ? start.model : '',
          cwd: typeof start.cwd === 'string' ? start.cwd : '',
          elapsedS,
          inputTokens: typeof end.inputTokens === 'number' ? end.inputTokens : 0,
          outputTokens: typeof end.outputTokens === 'number' ? end.outputTokens : 0,
          startedAtMs: startTs,
        },
        startTs,
      })
    } else {
      const ageMs = nowMs - startTs
      if (ageMs > 60_000) {
        pastCalls.push({
          call: {
            id,
            state: 'lost',
            head: typeof start.head === 'string' ? start.head : '',
            model: typeof start.model === 'string' ? start.model : '',
            cwd: typeof start.cwd === 'string' ? start.cwd : '',
            elapsedS: Math.round(ageMs / 1000),
            inputTokens: 0,
            outputTokens: 0,
            startedAtMs: startTs,
          },
          startTs,
        })
      }
    }
  }

  const cutoffMs = sinceMs > 0 ? sinceMs : nowMs - 60 * 60 * 1000
  const recentPast = pastCalls
    .filter(item => (sessionId ? true : item.startTs >= cutoffMs))
    .sort((a, b) => b.startTs - a.startTs)
    .map(item => item.call)

  return [...liveCalls, ...recentPast].filter(c => !cerebroDirs.has(c.cwd))
}

export function formatTokens(n: number): string {
  if (n <= 0) return ''
  if (n < 1000) return String(Math.round(n))
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`
  return `${(n / 1_000_000).toFixed(1)}M`
}

export function sessionTokens(runs: RunView[], calls: DirectCall[], sessionStartMs: number): number {
  let total = 0
  for (const run of runs) {
    const t = Date.parse(run.startedAt)
    if (!Number.isNaN(t) && t >= sessionStartMs) {
      if (typeof run.tokens === 'number' && run.tokens > 0) {
        total += run.tokens
      }
    }
  }
  for (const call of calls) {
    const callAny = call as any
    const rawTime = callAny.startedAt ?? callAny.ts ?? callAny.startTs
    const t = typeof rawTime === 'string' ? Date.parse(rawTime) : typeof rawTime === 'number' ? rawTime : undefined
    if (t === undefined || Number.isNaN(t) || t >= sessionStartMs) {
      const inTok = typeof call.inputTokens === 'number' ? call.inputTokens : 0
      const outTok = typeof call.outputTokens === 'number' ? call.outputTokens : 0
      total += inTok + outTok
    }
  }
  return total
}

export function toUsage(raw: unknown): Usage {
  const o = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const num = (v: unknown): number => (typeof v === 'number' ? v : 0)
  return {
    input: num(o.input),
    output: num(o.output),
    thinking: num(o.thinking),
    cacheRead: num(o.cache_read),
  }
}

export function sessionUsage(runs: RunView[], sessionStartMs: number): Usage {
  const sum: Usage = { input: 0, output: 0, thinking: 0, cacheRead: 0 }
  for (const run of runs) {
    const t = Date.parse(run.startedAt)
    if (!Number.isNaN(t) && t >= sessionStartMs) {
      sum.input += run.usage.input
      sum.output += run.usage.output
      sum.thinking += run.usage.thinking
      sum.cacheRead += run.usage.cacheRead
    }
  }
  return sum
}

export function formatUsage(u: Usage): string {
  const parts: string[] = []
  if (u.input > 0) parts.push(`in ${formatTokens(u.input)}`)
  if (u.output > 0) parts.push(`out ${formatTokens(u.output)}`)
  if (u.thinking > 0) parts.push(`think ${formatTokens(u.thinking)}`)
  if (u.cacheRead > 0) parts.push(`cache ${formatTokens(u.cacheRead)}`)
  return parts.join(' · ')
}

function extractFailNote(tail: unknown): string {
  let line = ''
  if (typeof tail === 'string') {
    line = tail.split('\n')[0] ?? ''
  } else if (Array.isArray(tail) && tail.length > 0) {
    line = String(tail[0] ?? '').split('\n')[0] ?? ''
  }
  return line.slice(0, 160)
}

export function toSwarmView(raw: unknown): SwarmView | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const o = raw as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
  const members = Array.isArray(o.members)
    ? o.members
        .filter((m): m is Record<string, unknown> => isObj(m) && typeof m.name === 'string' && m.name !== '')
        .map(m => ({
          name: str(m.name),
          role: str(m.role),
          phase: str(m.phase),
          model: str(m.model),
          killed: m.killed === true,
        }))
    : []
  const threads = Array.isArray(o.threads)
    ? o.threads.filter(isObj).map(th => ({
        title: str(th.title),
        tasks: Array.isArray(th.tasks) ? th.tasks.filter((x): x is string => typeof x === 'string') : [],
      }))
    : []
  const board = Array.isArray(o.board)
    ? o.board
        .filter((p): p is Record<string, unknown> => isObj(p) && typeof p.agent === 'string' && typeof p.text === 'string')
        .map(p => ({
          seq: typeof p.seq === 'number' ? p.seq : 0,
          agent: str(p.agent),
          text: str(p.text),
        }))
    : []
  return {
    id: str(o.id),
    title: str(o.title),
    goal: str(o.goal),
    members,
    threads,
    boardTotal: typeof o.board_total === 'number' ? o.board_total : 0,
    board,
  }
}

export function toTaskView(t: any): TaskView {
  return {
    key: typeof t.key === 'string' ? t.key : '',
    taskdir: typeof t.taskdir === 'string' ? t.taskdir : '',
    engine: typeof t.engine === 'string' ? t.engine : '',
    model: typeof t.model === 'string' ? t.model : '',
    status: typeof t.status === 'string' ? t.status : '',
    attempts: typeof t.attempts === 'number' ? t.attempts : 0,
    elapsedS: typeof t.elapsed_s === 'number' ? t.elapsed_s : 0,
    timeoutS: typeof t.timeout_s === 'number' ? t.timeout_s : 0,
    verdict: typeof t.verdict === 'string' ? t.verdict : '',
    failNote: extractFailNote(t.check_output_tail),
    tokens: typeof t.tokens === 'number' ? t.tokens : 0,
    usage: toUsage(t.usage),
    title: typeof t.title === 'string' ? t.title : '',
    group: typeof t.group === 'string' ? t.group : '',
    phase: typeof t.phase === 'string' ? t.phase : '',
    log: typeof t.log === 'string' ? t.log : '',
    owns: Array.isArray(t.owns) ? t.owns.filter((x: unknown): x is string => typeof x === 'string') : [],
    checkOutput: Array.isArray(t.check_output) ? t.check_output.filter((x: unknown): x is string => typeof x === 'string') : [],
    mode: t.mode === 'goal' || t.mode === 'swarm' ? t.mode : '',
    swarm: toSwarmView(t.swarm),
    attemptElapsedS: typeof t.attempt_elapsed_s === 'number' ? t.attempt_elapsed_s : 0,
    startedAtMs: typeof t.start_ms === 'number' ? t.start_ms : 0,
    endedAtMs: typeof t.end_ms === 'number' ? t.end_ms : 0,
    filesTotal: typeof t.files_total === 'number' ? t.files_total : 0,
    files: Array.isArray(t.files)
      ? t.files
          .filter((f: any) => f !== null && typeof f === 'object' && typeof f.path === 'string')
          .map((f: any) => ({
            path: f.path as string,
            add: typeof f.add === 'number' ? f.add : 0,
            del: typeof f.del === 'number' ? f.del : 0,
          }))
      : [],
  }
}

export function toRunView(parsed: any, mtimeMs: number, nowMs: number): RunView {
  const state = typeof parsed.state === 'string' ? parsed.state : ''
  const isStale = state === 'live' && nowMs - mtimeMs > 120_000
  return {
    runId: typeof parsed.run_id === 'string' ? parsed.run_id : '',
    runName: typeof parsed.run_name === 'string' ? parsed.run_name : '',
    session: typeof parsed.session === 'string' ? parsed.session : '',
    state,
    startedAt: typeof parsed.started_at === 'string' ? parsed.started_at : '',
    elapsedS: typeof parsed.elapsed_s === 'number' ? parsed.elapsed_s : 0,
    pass: typeof parsed.pass === 'number' ? parsed.pass : 0,
    fail: typeof parsed.fail === 'number' ? parsed.fail : 0,
    isFinished: Boolean(parsed.finished),
    isStale,
    tasks: Array.isArray(parsed.tasks) ? parsed.tasks.map(toTaskView) : [],
    tokens: typeof parsed.tokens === 'number' ? parsed.tokens : 0,
    usage: toUsage(parsed.usage),
    updatedAtMs: mtimeMs,
    events: Array.isArray(parsed.events)
      ? parsed.events
          .filter((e: any) => e !== null && typeof e === 'object')
          .map((e: any) => ({
            seq: typeof e.seq === 'number' ? e.seq : 0,
            atMs: Date.parse(String(e.t)) || 0,
            key: typeof e.key === 'string' ? e.key : '',
            kind: typeof e.kind === 'string' ? e.kind : '',
            text: typeof e.text === 'string' ? e.text : '',
            attempt: typeof e.attempt === 'number' ? e.attempt : 0,
          }))
      : [],
  }
}

async function recordPoll(
  $: EngineInterface,
  files: number,
  error: string,
  forceNow?: number,
  runsDir = latestRunsDir,
): Promise<void> {
  const now = forceNow ?? (await $.clock.now())
  const prev = await read($, pollAtom)
  const currentRunsDir = runsDir || prev.runsDir || ''
  if (
    forceNow !== undefined ||
    prev.files !== files ||
    prev.error !== error ||
    prev.runsDir !== currentRunsDir ||
    now - prev.at >= 10000
  ) {
    await update($, pollAtom, () => ({ at: now, files, error, runsDir: currentRunsDir }))
  }
}

function hasLiveWork(): boolean {
  return (
    latestRuns.some(r => r.state === 'live' && !r.isStale) ||
    latestDirectCalls.some(c => c.state === 'live') ||
    hasRunningBackground(subagents)
  )
}

async function readCallsLog($: EngineInterface, home: string): Promise<string> {
  const dir = `${home}/.cerebro`
  let stamp = ''
  try {
    const f = (await $.fs.list(dir)).find(e => e.name === 'agy-calls.jsonl')
    if (f) stamp = `${f.size}:${f.mtimeMs}`
  } catch {
    // no listing: read the file without the cache
  }
  if (stamp && callsCache?.stamp === stamp) return callsCache.text
  try {
    const lines = String(await $.fs.read(`${dir}/agy-calls.jsonl`)).split(/\r?\n/)
    if (lines[lines.length - 1] === '') lines.pop()
    const text = lines.slice(-2000).join('\n')
    callsCache = stamp ? { stamp, text } : null
    return text
  } catch {
    return ''
  }
}

async function pollQuota($: EngineInterface): Promise<void> {
  if (!shouldPollQuota(quotaPolledAt, Date.now(), quotaInFlight)) {
    return
  }
  if (idleTicks > IDLE_AFTER_TICKS && Date.now() - quotaPolledAt < QUOTA_RETRY_MS) return
  quotaInFlight = true
  quotaPolledAt = Date.now()
  let ok = false
  try {
    const res = await Promise.race([
      $.process.run(QUOTA_COMMAND),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('quota poll timed out')), 25000)),
    ])
    const next = parseQuota(res.stdout ?? '')
    ok = next !== null
    if (next !== null && JSON.stringify(next) !== JSON.stringify(latestQuota)) {
      latestQuota = next
      await update($, quotaVersionAtom, n => n + 1)
    }
  } catch {
    // Keep last good value on network/timeout failure so panel never shows transient errors
  } finally {
    quotaInFlight = false
  }
  quotaPolledAt = nextQuotaPollAt(Date.now(), ok, latestQuota !== null)
  if (quotaFailing === ok) {
    quotaFailing = !ok
    try {
      await update($, quotaVersionAtom, n => n + 1)
    } catch {
      // advisory: a failed redraw nudge never matters
    }
  }
}

async function pollRuns($: EngineInterface): Promise<void> {
  console.log('pollRuns entering')
  let id = ''
  try { id = await $.session.id() } catch {}
  if (id && id !== subagentSessionId) {
    subagentSessionId = id
    subagents = await loadSubagents($, id)
    mainTurns = await loadMainTurns($, id)
    await update($, subagentsVersionAtom, n => n + 1)
  }
  if (!sessionStartResolved) {
    sessionStartResolved = true
    sessionStartMs = await resolveSessionStart($, await $.clock.now())
  }
  void pollQuota($)
  void loadHandoffs($)
  let jsonFilesCount = 0
  try {
    const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? ''
    if (!home) {
      await recordPoll($, 0, 'cannot resolve home directory')
      return
    }
    const runsDir = `${home}/.cerebro/runs`
    latestRunsDir = runsDir

    let entries: any[]
    try {
      entries = await $.fs.list(runsDir)
    } catch (err) {
      // no runs dir yet is the normal state before the first swarm, not an error
      if (!/ENOENT/.test(String(err))) {
        await recordPoll($, 0, `list: ${String(err).slice(0, 160)}`)
        return
      }
      entries = []
    }

    const jsonFiles = entries.filter(e => e.name.endsWith('.json'))
    jsonFilesCount = jsonFiles.length

    // Clean up cache entries whose files no longer exist
    const currentFileNames = new Set(jsonFiles.map(f => f.name))
    for (const cachedName of runCache.keys()) {
      if (!currentFileNames.has(cachedName)) {
        runCache.delete(cachedName)
      }
    }

    const nowMs = await $.clock.now()
    let selectedRuns: RunView[] = []

    if (jsonFiles.length > 0) {
      const parsedViews: RunView[] = []
      for (const f of jsonFiles) {
        const cached = runCache.get(f.name)
        if (cached && cached.mtimeMs === f.mtimeMs) {
          // Update staleness if time progressed
          const isStale = cached.view.state === 'live' && nowMs - f.mtimeMs > 120_000
          if (cached.view.isStale !== isStale) {
            cached.view = { ...cached.view, isStale }
          }
          parsedViews.push(cached.view)
        } else {
          try {
            const raw = await $.fs.read(`${runsDir}/${f.name}`)
            const parsed = JSON.parse(raw)
            const view = toRunView(parsed, f.mtimeMs, nowMs)
            runCache.set(f.name, { mtimeMs: f.mtimeMs, view })
            parsedViews.push(view)
          } catch (err) {
            await recordPoll($, jsonFilesCount, `read/parse: ${String(err).slice(0, 160)}`)
            return
          }
        }
      }

      selectedRuns = selectSessionRuns(parsedViews, sessionStartMs, subagentSessionId)
      console.log('pollRuns parsedViews:', parsedViews.length, 'sessionStartMs:', sessionStartMs, 'selectedRuns:', selectedRuns.length)

      // Auto-open still fires once per newest live runId
      const liveRuns = selectedRuns.filter(r => r.state === 'live')
      const newestLive = liveRuns.find(r => r.runId && !r.isStale) ?? liveRuns[0]
      if (newestLive && newestLive.runId) {
        const openedFor = await read($, autoOpenedForAtom)
        if (openedFor !== newestLive.runId) {
          await update($, autoOpenedForAtom, () => newestLive.runId)
          await ensurePaneOpen($)
        }
      }
    }

    // Fetch direct agy calls
    let psText = ''
    try {
      const isWindows = (await $.env.get('OS')) === 'Windows_NT'
      const psRes = await $.process.run(
        isWindows
          ? ['powershell', '-NoProfile', '-NonInteractive', '-Command', PS_PROCESS_SCRIPT]
          : ['ps', '-eo', 'pid,ppid,etime,args'],
      )
      psText = psRes.stdout ?? ''
    } catch {
      psText = ''
    }

    const jsonlText = await readCallsLog($, home)

    // Calls run inside a Cerebro task folder already have a task card.
    const cerebroDirs = new Set(selectedRuns.flatMap(r => r.tasks.map(t => t.taskdir)).filter(Boolean))
    const nextDirectCalls = buildDirectCalls(psText, jsonlText, nowMs, sessionStartMs, cerebroDirs, subagentSessionId)

    for (const c of nextDirectCalls) {
      if (c.state === 'live' && !openedForCalls.has(c.id)) {
        openedForCalls.add(c.id)
        await ensurePaneOpen($)
      }
    }

    // Check if runs or directCalls changed
    const runsChanged = JSON.stringify(latestRuns) !== JSON.stringify(selectedRuns)
    const directCallsChanged = JSON.stringify(latestDirectCalls) !== JSON.stringify(nextDirectCalls)

    latestRuns = selectedRuns
    latestDirectCalls = nextDirectCalls

    if (hasRunningBackground(subagents)) {
      try {
        const infos = await $.agent.list()
        const next = applyAgentList(subagents, infos, nowMs)
        if (JSON.stringify(next) !== JSON.stringify(subagents)) {
          subagents = next
          await update($, subagentsVersionAtom, n => n + 1)
          if (subagentSessionId) void saveSubagents($, subagentSessionId, subagents)
        }
      } catch {}
    }

    const forceNow = runsChanged || directCallsChanged ? nowMs : undefined
    await recordPoll($, jsonFilesCount, '', forceNow)

    // Status bar: live work and whatever still needs the user
    const { seen } = await read($, viewAtom)
    const waiting = openAlerts(buildAlerts(latestRuns, latestDirectCalls, subagents, nowMs), seen)
    const text = statusText(buildRows(latestRuns, latestDirectCalls, subagents, nowMs), waiting.length)
    await $.ui.status(text ? `cerebro: ${text}` : undefined)
  } catch (err) {
    try {
      await recordPoll($, jsonFilesCount, String(err).slice(0, 160))
    } catch {
      // ignore
    }
  }
}

// Open the pane for any dispatch. Reopens if the user closed it; does nothing while it is open.
async function ensurePaneOpen($: EngineInterface): Promise<void> {
  if (switchedOff) return
  try {
    const panes = await $.ui.panes()
    if (!panes.some(p => p.id === PANE)) void $.ui.open({ id: PANE, title: 'Cerebro' })
  } catch {}
}

// A Bash command that starts a direct agy --print call (token wrapper or bare agy).
export const AGY_DISPATCH = /agy-print\.js|(^|[\s;&|(])agy\s[^\n]*--print\b/

// Direct-call ids the pane was already opened for, so the poll does not reopen a pane the user closed.
const openedForCalls = new Set<string>()

let isPolling = false

// cache-keeper's saved session handoffs, newest first
type HandoffView = { name: string; path: string; when: string; title: string }
let latestHandoffs: HandoffView[] = []
const handoffTitles = new Map<string, string>()

async function loadHandoffs($: EngineInterface): Promise<void> {
  try {
    const home = ((await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || '').replace(/\\/g, '/')
    if (!home) return
    const dir = `${home}/.claude/mods-data/cache-keeper/handoffs`
    let names: string[] = []
    const stamps = new Map<string, string>()
    try {
      for (const f of await $.fs.list(dir)) {
        names.push(String(f.name))
        stamps.set(String(f.name), `${f.size}:${f.mtimeMs}`)
      }
    } catch {
      names = [] // no handoff saved yet
    }
    const next: HandoffView[] = []
    for (const h of newestHandoffs(names, Infinity)) {
      const path = `${dir}/${h.name}`
      const cacheKey = `${h.name}:${stamps.get(h.name) ?? ''}`
      let title = handoffTitles.get(cacheKey)
      if (title === undefined) {
        try {
          title = handoffTitle(String(await $.fs.read(path)))
        } catch {
          title = h.project
        }
        handoffTitles.set(cacheKey, title)
      }
      next.push({ name: h.name, path, when: h.when, title })
    }
    const changed = next.map(handoff => handoff.name + handoff.title).join('|') !== latestHandoffs.map(handoff => handoff.name + handoff.title).join('|')
    latestHandoffs = next
    if (changed) $.ui.invalidate('ui.render')
  } catch {}
}

// Puts the handoff in the prompt box of this chat; the user presses Enter to send it
async function resumeHandoff($: EngineInterface, h: HandoffView): Promise<void> {
  let text = ''
  try {
    text = String(await $.fs.read(h.path))
  } catch {}
  if (!text.trim()) {
    $.ui.toast(`Could not read the handoff at ${h.path}.`, { timeoutMs: 8000 })
    return
  }
  let filled = false
  try {
    const draft = (await $.prompt.read()).text
    const prompt = resumePrompt(h.path, text)
    filled = draft.trim()
      ? !!(await $.prompt.fill({ text: `\n\n${prompt}`, mode: 'append' })).isFilled
      : !!(await $.prompt.fill({ text: prompt })).isFilled
  } catch {
    filled = false
  }
  $.ui.toast(
    filled
      ? `Handoff "${h.title}" is in the prompt box: press Enter to send it.`
      : `Could not fill the prompt box. The handoff is saved at ${h.path}.`,
    { timeoutMs: 10000 },
  )
}

// n = 0 asks which (newest first), n >= 1 takes the nth newest
async function pickAndResume($: EngineInterface, n: number): Promise<void> {
  await loadHandoffs($)
  const list = latestHandoffs
  if (list.length === 0) {
    $.ui.toast('No saved handoff yet. cache-keeper saves one when you press h on its band or type /handoff.', { timeoutMs: 8000 })
    return
  }
  let h: HandoffView | undefined
  if (n > 0) {
    h = list[n - 1]
    if (!h) {
      $.ui.toast(`Only ${list.length} recent handoff${list.length === 1 ? '' : 's'}: pick 1-${list.length}.`, { timeoutMs: 8000 })
      return
    }
  } else if (list.length === 1) {
    h = list[0]
  } else {
    // $.ui.ask shows at most 4 options; older ones via the pane or /cerebro resume n
    const labels = list.slice(0, 4).map((x, i) => `${i + 1}. ${x.when} ${x.title}`)
    let answer = ''
    try {
      answer = await $.ui.ask('Resume which session handoff?', labels)
    } catch {
      return // dismissed
    }
    h = list[labels.indexOf(answer)]
    if (!h) return
  }
  await resumeHandoff($, h)
}

function ensurePolling($: EngineInterface): void {
  if (isPolling) return
  isPolling = true
  $.clock.every(2000, () => {
    idleTicks = hasLiveWork() ? 0 : idleTicks + 1
    if (idleTicks > IDLE_AFTER_TICKS && idleTicks % IDLE_EVERY !== 0) return
    void pollRuns($)
  })
  void pollRuns($)
}

function renderQuotaLine(
  label: string,
  win: QuotaWindow | null | undefined,
  nowMs: number,
  compact: boolean,
  used: boolean,
  Box: any,
  Text: any,
  weekly = false,
) {
  if (!win) {
    return <Text dimColor>{`${label} —`}</Text>
  }
  const resetText = formatReset(win.resetAtMs, nowMs)
  const color = weekly ? weeklyQuotaColor(win, nowMs, used) : quotaColor(win.pct, used)
  if (!compact || !resetText) {
    return (
      <Text>
        <Text dimColor>{`${label} `}</Text>
        <Text color={color}>{`${win.pct}%`}</Text>
        {resetText ? <Text dimColor>{` ${resetText}`}</Text> : null}
      </Text>
    )
  }
  return (
    <Box flexDirection="column">
      <Text>
        <Text dimColor>{`${label} `}</Text>
        <Text color={color}>{`${win.pct}%`}</Text>
      </Text>
      <Text dimColor>{`   ${resetText}`}</Text>
    </Box>
  )
}

function QuotaCard({
  title,
  fam,
  nowMs,
  compact,
  used = false,
  Box,
  Text,
}: {
  title: string
  fam: QuotaFamily | null
  nowMs: number
  compact: boolean
  used?: boolean
  Box: any
  Text: any
}) {
  return (
    <Box borderStyle="round" borderColor="gray" paddingX={1} flexDirection="column">
      <Text dimColor>{title}</Text>
      {renderQuotaLine('5h', fam?.fiveHour, nowMs, compact, used, Box, Text)}
      {renderQuotaLine('wk', fam?.weekly, nowMs, compact, used, Box, Text, true)}
    </Box>
  )
}

/** A line for a spent Gemini window (percent remaining is 0), '' otherwise. */
export function quotaBanner(fam: QuotaFamily | null, nowMs: number): string {
  for (const [name, win] of [['5-hour', fam?.fiveHour], ['weekly', fam?.weekly]] as const) {
    if (win && win.pct <= 0) {
      const reset = formatReset(win.resetAtMs, nowMs)
      return `Gemini's ${name} quota is used up${reset ? `, resets ${reset}` : ''}`
    }
  }
  return ''
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await readSwitch($)
    watchSwitch($)

    try {
      await $.command.register({
        name: 'cerebro',
        description: 'show or hide the Cerebro panel; /cerebro resume [n] puts a saved session handoff in the prompt box',
        argumentHint: '[resume [n]]',
      })
    } catch (err) {
      // A skill or command already holding the name makes the engine refuse it; the pane must still run
      $.ui.toast(`Cerebro: /cerebro is taken (${String((err as Error)?.message ?? err)}). The pane still opens on its own.`, { timeoutMs: 10000 })
    }

    if (!sessionStartResolved) {
      sessionStartResolved = true
      sessionStartMs = await resolveSessionStart($, await $.clock.now())
    }
    try {
      subagentSessionId = await $.session.id()
      subagents = await loadSubagents($, subagentSessionId)
      mainTurns = await loadMainTurns($, subagentSessionId)
    } catch {}
    try { latestClaude = claudeQuotaFrom((await $.session.usage()).rateLimits) } catch {}

    ensurePolling($)

    // Show the pane at every session start. /cerebro still toggles it.
    await ensurePaneOpen($)

    return next(e)
  })

  // The engine's measurements carry Claude's rate limits: keep them for the quota row.
  on('session.measure', async ($, e, next) => {
    if (switchedOff) return next(e)
    try {
      const q = claudeQuotaFrom(e.rateLimits)
      if (q && JSON.stringify(q) !== JSON.stringify(latestClaude)) {
        latestClaude = q
        void update($, quotaVersionAtom, n => n + 1)
      }
    } catch {}
    return next(e)
  })

  on('command.run', { command: 'cerebro' }, async ($, e) => {
    if (switchedOff) return { text: 'Cerebro is off. Turn it on with /mods.' }
    const resume = parseResumeArgs(String(e.args || ''))
    if (resume === -1) return { text: 'Usage: /cerebro resume [n], where 1 is the newest handoff.' }
    if (resume !== null) {
      // Off the hook: a picker opened inside a hook the session is waiting on is refused
      $.clock.after(50, () => {
        void pickAndResume($, resume)
      })
      return { text: 'Loading a saved session handoff into the prompt box.' }
    }
    ensurePolling($)
    const panes = await $.ui.panes()
    const isOpen = panes.some(p => p.id === PANE)
    if (isOpen) {
      await $.ui.close({ id: PANE })
      return { text: 'closed' }
    } else {
      await $.ui.open({ id: PANE, title: 'Cerebro' })
      return { text: 'opened' }
    }
  })

  on('tool.call', { tool: 'Agent' }, async ($, e, next) => {
    if (switchedOff) return next(e)
    await ensurePaneOpen($)
    const now = await $.clock.now()
    subagents = recordStart(subagents, e, now)
    const key = subagents[subagents.length - 1]!.key
    void update($, subagentsVersionAtom, n => n + 1)
    const outcome = await next(e)
    subagents = recordFinish(subagents, key, outcome, await $.clock.now())
    void update($, subagentsVersionAtom, n => n + 1)
    if (subagentSessionId) void saveSubagents($, subagentSessionId, subagents)
    return outcome
  }).catch(($, e, next) => next(e))

  // A subagent's spawn answers its agentId: tie it to the Agent row (or add a row).
  on('agent.spawn', async ($, e, next) => {
    if (switchedOff) return next(e)
    await ensurePaneOpen($)
    const r = await next(e)
    try {
      const id = (r as { agentId?: string }).agentId
      if (id) {
        const model = e.model ?? (r as { model?: string }).model ?? ''
        subagents = linkSpawn(subagents, id, e.description ?? '', e.subagentType ?? '', model, await $.clock.now())
        void update($, subagentsVersionAtom, n => n + 1)
        if (subagentSessionId) void saveSubagents($, subagentSessionId, subagents)
      }
    } catch {}
    return r
  }).catch(($, e, next) => next(e))

  // Every tool call inside a subagent's loop: its live line and step count. Main-chat calls pass by.
  on('tool.call', async ($, e, next) => {
    if (switchedOff) return next(e)
    if (e.tool === 'Bash' && AGY_DISPATCH.test(String((e as { command?: string }).command ?? ''))) {
      await ensurePaneOpen($)
    }
    const id = (e as { agentId?: string }).agentId
    if (id) {
      try {
        const before = subagents
        subagents = noteToolUse(subagents, id, describeTool(e.tool as string, e as unknown as Record<string, unknown>), await $.clock.now())
        if (subagents !== before) void update($, subagentsVersionAtom, n => n + 1)
      } catch {}
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // Main-chat turn started.
  on('turn.start', async ($, e, next) => {
    if (switchedOff) return next(e)
    const r = await next(e)
    try {
      if (!e.agentId) {
        mainTurns = startTurn(mainTurns, e.turnId, e.text ?? '', await $.clock.now())
        void update($, subagentsVersionAtom, n => n + 1)
      }
    } catch {}
    return r
  }).catch(($, e, next) => next(e))

  // Each model request of a subagent or the main chat: its model, effort and tokens.
  on('turn.step', async function* ($, e, next) {
    idleTicks = 0
    if (switchedOff) return yield* next(e)
    const r = yield* next(e)
    try {
      if (e.agentId) {
        const before = subagents
        const effort = e.effort === undefined ? '' : String(e.effort)
        subagents = noteTurnStep(subagents, e.agentId, e.model ?? '', effort, r.usage ?? null, await $.clock.now())
        if (subagents !== before) void update($, subagentsVersionAtom, n => n + 1)
      } else {
        const before = mainTurns
        mainTurns = stepTurn(mainTurns, e.turnId, e.model ?? '', r.usage ?? null, await $.clock.now())
        if (mainTurns !== before) void update($, subagentsVersionAtom, n => n + 1)
      }
    } catch {}
    return r
  })

  // A subagent's or main chat's turn ended.
  on('turn.complete', async ($, e, next) => {
    if (switchedOff) return next(e)
    const r = await next(e)
    try {
      const failed = e.reason === 'error' || e.reason === 'refusal' || e.isAborted
      if (e.agentId) {
        const before = subagents
        subagents = noteTurnComplete(subagents, e.agentId, failed, e.usage ?? null, await $.clock.now())
        if (subagents !== before) {
          void update($, subagentsVersionAtom, n => n + 1)
          if (subagentSessionId) void saveSubagents($, subagentSessionId, subagents)
        }
      } else {
        const before = mainTurns
        mainTurns = completeTurn(mainTurns, e.turnId, failed, e.usage ?? null, await $.clock.now())
        if (mainTurns !== before) {
          void update($, subagentsVersionAtom, n => n + 1)
          if (subagentSessionId) void saveMainTurns($, subagentSessionId, mainTurns)
        }
      }
    } catch {}
    return r
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    if (switchedOff) { const { Text } = $.ui.resolve(e); return <Text dimColor>Cerebro is off. Turn it on with /mods.</Text> }
    // A reloaded module instance has not seen session.start
    ensurePolling($)
    await read($, subagentsVersionAtom)
    await read($, quotaVersionAtom)
    const els = $.ui.resolve(e)
    const { Box, Text, Button } = els
    // Svg draws on desktop, the editor and mobile; the terminal gets glyphs.
    const Svg = e.surface !== 'terminal' && 'Svg' in els ? (els as { Svg: any }).Svg : null
    const E = { Box, Text, Button, Svg }
    const poll = await read($, pollAtom)
    const view = await read($, viewAtom)
    const nowMs = await $.clock.now()
    const runs = latestRuns
    const calls = latestDirectCalls
    const w = Math.max(20, (e.props.bodyColumns || 40) - 3)
    const runsDir = poll.runsDir || latestRunsDir

    const rows = buildRows(runs, calls, subagents, nowMs)
    const alerts = buildAlerts(runs, calls, subagents, nowMs)
    const waiting = openAlerts(alerts, view.seen)
    const feed = buildFeed(runs, calls, subagents)
    const history = buildHistory(rows)
    const finished = rows.filter(r => r.state === 'done' || r.state === 'failed').length
    const live = rows.length - finished
    const tab: Tab = view.tab === 'history' || view.tab === 'timeline' || view.tab === 'handoffs' ? view.tab : 'now'

    const setView = (patch: Partial<typeof NO_VIEW>) => update($, viewAtom, v => ({ ...v, ...patch }))
    const isOpen = (id: string) => view.open.includes(id)
    const onToggle = (id: string) =>
      update($, viewAtom, v => ({ ...v, open: v.open.includes(id) ? v.open.filter(x => x !== id) : [...v.open, id] }))
    // Opening an agent acknowledges its warnings, so they stop counting as "needs you".
    const onOpen = (id: string) => {
      const noted = alerts.filter(a => a.rowId === id).map(a => a.id)
      return update($, viewAtom, v => ({ ...v, sel: id, seen: [...new Set([...v.seen, ...noted])].slice(-200) }))
    }

    const handoffs = latestHandoffs.length === 0 ? null : (
      <Box flexDirection="column" marginBottom={1}>
        <Text bold>{`Handoffs · ${latestHandoffs.length}`}</Text>
        {latestHandoffs.map((handoff, i) => (
          <Button
            key={`handoff-${handoff.name}`}
            plain
            label={`${i + 1}  ${handoff.when}  ${handoff.title}`}
            onPress={async () => {
              await resumeHandoff($, handoff)
            }}
          />
        ))}
        <Text dimColor>Press one to put it in the prompt box, or type /cerebro resume [n].</Text>
      </Box>
    )

    const claudeBusy = mainTurns[mainTurns.length - 1]?.status === 'running'
    const status = [claudeBusy ? 'Claude working' : '', statusText(rows, waiting.length)].filter(Boolean).join(' · ')
    const header = (
      <Header
        E={E}
        w={w}
        status={status}
        alertCount={waiting.length}
        tab={tab}
        counts={{ now: live, history: finished, handoffs: latestHandoffs.length }}
        onTab={nextTab => setView({ tab: nextTab, sel: '' })}
      />
    )

    let body
    if (view.sel !== '') {
      body = (
        <Detail
          E={E} w={w} rowId={view.sel} runs={runs} calls={calls} subs={subagents} alerts={alerts} feed={feed}
          nowMs={nowMs} tick={Math.floor(Date.now() / 600)}
          onBack={() => setView({ sel: '' })}
          onCopy={(text, press) => $.ui.copy({ text, surface: press.surface })}
        />
      )
    } else if (tab === 'history') {
      body = <History E={E} w={w} runs={runs} entries={history} isOpen={isOpen} onToggle={onToggle} onOpen={onOpen} />
    } else if (tab === 'timeline') {
      body = (
        <Timeline
          E={E} w={w} rows={rows} runs={runs} calls={calls} subs={subagents} nowMs={nowMs} turns={mainTurns}
          isOpen={isOpen} onToggle={onToggle} onOpen={onOpen}
        />
      )
    } else if (tab === 'handoffs') {
      body = handoffs ?? <Text dimColor>No saved handoff yet.</Text>
    } else {
      const total = sessionTokens(runs, calls, sessionStartMs)
      const usageText = formatUsage(sessionUsage(runs, sessionStartMs))
      const subTotal = subagents.reduce((acc, s) => acc + tokensOf(s), 0)
      const quota = (
        <Box flexDirection="row" gap={1} marginBottom={1}>
          {total > 0 && (
            <Box borderStyle="round" borderColor="gray" paddingX={1} flexDirection="column">
              <Text dimColor>Gemini tokens</Text>
              <Text bold>{formatTokens(total)}</Text>
              {usageText !== '' && <Text dimColor wrap="truncate-end">{usageText}</Text>}
            </Box>
          )}
          {subTotal > 0 && (
            <Box borderStyle="round" borderColor="gray" paddingX={1} flexDirection="column">
              <Text dimColor>Subagent tokens</Text>
              <Text bold>{formatTokens(subTotal)}</Text>
            </Box>
          )}
          {showGeminiCard(quotaFailing, !!latestQuota?.gemini) && (
            <QuotaCard title="Gemini used" fam={asUsed(latestQuota?.gemini ?? null)} nowMs={Date.now()} compact={w < 70} used Box={Box} Text={Text} />
          )}
          <QuotaCard title="Claude used" fam={latestClaude} nowMs={Date.now()} compact={w < 70} used Box={Box} Text={Text} />
        </Box>
      )
      let empty = null
      if (rows.length === 0 && runs.length === 0) {
        let line
        if (poll.error !== '') line = <Text color="red">{`poll error: ${poll.error}`}</Text>
        else if (poll.at === 0) line = <Text dimColor>{`Polling ${runsDir} ...`}</Text>
        else if (poll.files > 0) line = <Text dimColor>{`Saw ${poll.files} run files, reading...`}</Text>
        else line = <Text dimColor>No Cerebro run yet. Start one with mini_cerebro.py.</Text>
        empty = <Box flexDirection="column">{line}</Box>
      }
      body = (
        <Now
          E={E} w={w} runs={runs} calls={calls} subs={subagents} rows={rows} alerts={waiting} quota={quota}
          banner={quotaBanner(latestQuota?.gemini ?? null, Date.now())} empty={empty}
          finished={finished} nowMs={nowMs} tick={Math.floor(Date.now() / 600)} onOpen={onOpen}
        />
      )
    }

    return (
      <Box flexDirection="column" width={w} marginLeft={1}>
        {header}
        {body}
      </Box>
    )
  })
}
