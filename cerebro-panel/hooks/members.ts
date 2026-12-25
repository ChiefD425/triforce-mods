import type { DirectCall, RunView, SubagentView, TaskView } from '../types'
import { agyItemFromCall, agyItemFromTask, callName, clockTime, hueFor, shortModel, tokenText, tokensOf } from './cards'

export const SLOW_SHARE = 0.8          // of an attempt's time limit
export const RUNNER_QUIET_MS = 60_000  // the runner writes its file every 20 s
export const AGENT_QUIET_MS = 300_000
export const CALL_LONG_S = 900

export type RowState = 'working' | 'checking' | 'queued' | 'done' | 'failed'
export type Row = {
  id: string; source: 'task' | 'call' | 'sub' | 'main'; name: string; title: string; state: RowState
  who: string; meta: string; lead: string; hue: number; seat: number; runId: string; endedAtMs: number
}
export type HistoryEntry = { id: string; runId: string; endedAtMs: number; rows: Row[] }
export type Alert = { id: string; rowId: string; name: string; text: string; settled: boolean }
export type FeedItem = { n: number; atMs: number; rowId: string; name: string; text: string; tone: 'good' | 'bad' | 'warn' | 'dim' }

export const taskId = (runId: string, key: string) => `task:${runId}:${key}`

const IGNORED_FAIL_KINDS = new Set(['fail', 'retry', 'start', 'check'])

function lastFailureKind(run: RunView, key: string): string {
  const events = run.events ?? []
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const e = events[i]!
    if (e.key === key && !IGNORED_FAIL_KINDS.has(e.kind)) return e.kind
  }
  return ''
}

function taskFailText(run: RunView, task: TaskView): string {
  const kind = lastFailureKind(run, task.key)
  const twice = task.attempts > 1 ? ' twice' : ''
  const note = task.failNote ? `: ${task.failNote}` : ''
  if (kind === 'quota') return "stopped: the model's quota is used up"
  if (task.status === 'lost') return 'the runner exited before it finished'
  if (kind === 'timeout') return `ran out of time${twice}`
  if (kind === 'missing') return `did not write its files${twice}`
  if (task.attempts === 0) return `could not start${note}`
  return `failed its check${twice}`
}

function taskEndedAtMs(run: RunView, key: string): number {
  const events = run.events ?? []
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const e = events[i]!
    if (e.key === key && (e.kind === 'pass' || e.kind === 'fail') && e.atMs > 0) return e.atMs
  }
  return (Date.parse(run.startedAt) || 0) + run.elapsedS * 1000
}

export function buildRows(runs: RunView[], calls: DirectCall[], subs: SubagentView[], nowMs: number): Row[] {
  const rows: Row[] = []

  for (const run of runs) {
    run.tasks.forEach((task, i) => {
      const item = agyItemFromTask(task, i)
      const queued = task.status === 'queued'
      const state: RowState = queued
        ? 'queued'
        : item.phase === 'done'
          ? 'done'
          : item.phase === 'failed'
            ? 'failed'
            : task.phase === 'checking'
              ? 'checking'
              : 'working'
      rows.push({
        id: taskId(run.runId, task.key),
        source: 'task',
        name: task.key,
        title: task.title ?? '',
        state,
        who: item.who,
        meta: queued ? '' : item.meta,
        lead: queued ? 'Queued' : item.lead,
        hue: item.hue,
        seat: item.seat,
        runId: run.runId,
        endedAtMs: state === 'done' || state === 'failed' ? taskEndedAtMs(run, task.key) : 0,
      })
    })
  }

  calls.forEach((call, i) => {
    const item = agyItemFromCall(call, i)
    const finished = item.phase === 'done' || item.phase === 'failed'
    rows.push({
      id: `call:${call.id}`,
      source: 'call',
      name: item.title,
      title: '',
      state: item.phase,
      who: item.who,
      meta: item.meta,
      lead: item.lead,
      hue: item.hue,
      seat: item.seat,
      runId: '',
      endedAtMs: finished && call.startedAtMs ? call.startedAtMs + call.elapsedS * 1000 : 0,
    })
  })

  subs.forEach((s, i) => {
    const running = s.status === 'running'
    const state: RowState = running ? 'working' : s.status === 'completed' ? 'done' : 'failed'
    const who = [s.type, shortModel(s.model), s.effort ?? '', s.background ? 'bg' : ''].filter(Boolean).join(' · ')
    const time = clockTime((running ? nowMs : s.endedAtMs || nowMs) - s.startedAtMs)
    const tok = tokensOf(s)
    const meta = [tok > 0 ? `${tokenText(tok)} tokens` : '', time].filter(Boolean).join(' · ')
    const lead = running
      ? `Step ${s.steps ?? 0} · ${s.now || 'Getting started'}`
      : s.status === 'completed'
        ? 'Done'
        : s.status === 'killed'
          ? 'Stopped'
          : 'Failed'
    rows.push({
      id: `sub:${s.key}`,
      source: 'sub',
      name: s.description || s.type || 'Subagent',
      title: '',
      state,
      who,
      meta,
      lead,
      hue: hueFor(s, i),
      seat: i,
      runId: '',
      endedAtMs: running ? 0 : s.endedAtMs,
    })
  })

  return rows
}

/** Finished work, newest first. A run's finished tasks stay together as one entry, placed by the latest of them. */
export function buildHistory(rows: Row[]): HistoryEntry[] {
  const entries: HistoryEntry[] = []
  const byRun = new Map<string, HistoryEntry>()
  for (const row of rows) {
    if (row.state !== 'done' && row.state !== 'failed') continue
    if (row.runId !== '') {
      let entry = byRun.get(row.runId)
      if (!entry) {
        entry = { id: `run:${row.runId}`, runId: row.runId, endedAtMs: row.endedAtMs, rows: [] }
        byRun.set(row.runId, entry)
        entries.push(entry)
      }
      entry.rows.push(row)
      if (row.endedAtMs > entry.endedAtMs) entry.endedAtMs = row.endedAtMs
    } else {
      entries.push({ id: row.id, runId: '', endedAtMs: row.endedAtMs, rows: [row] })
    }
  }
  for (const entry of entries) {
    if (entry.rows.length > 1) entry.rows.sort((a, b) => b.endedAtMs - a.endedAtMs)
  }
  entries.sort((a, b) => b.endedAtMs - a.endedAtMs)
  return entries
}

export function buildAlerts(runs: RunView[], calls: DirectCall[], subs: SubagentView[], nowMs: number): Alert[] {
  const alerts: Alert[] = []

  for (const run of runs) {
    const live = run.state === 'live' && !run.isStale
    if (live && typeof run.updatedAtMs === 'number' && run.updatedAtMs > 0 && nowMs - run.updatedAtMs > RUNNER_QUIET_MS) {
      const firstRunning = run.tasks.find(t => t.status === 'running')
      if (firstRunning) {
        const rowId = taskId(run.runId, firstRunning.key)
        alerts.push({
          id: `${rowId}:quiet`,
          rowId,
          name: run.runName,
          text: `no update from the runner for ${clockTime(nowMs - run.updatedAtMs)}`,
          settled: false,
        })
      }
    }

    run.tasks.forEach((task, i) => {
      const item = agyItemFromTask(task, i)
      const rowId = taskId(run.runId, task.key)
      if (item.phase === 'failed') {
        alerts.push({
          id: `${rowId}:failed`,
          rowId,
          name: task.key,
          text: taskFailText(run, task),
          settled: true,
        })
      }
      if (live && task.status === 'running' && task.timeoutS > 0 && task.phase !== 'checking') {
        const spent =
          typeof task.attemptElapsedS === 'number' && task.attemptElapsedS > 0
            ? task.attemptElapsedS
            : task.attempts <= 1
              ? task.elapsedS
              : 0
        if (spent >= SLOW_SHARE * task.timeoutS) {
          alerts.push({
            id: `${rowId}:slow`,
            rowId,
            name: task.key,
            text: `near its time limit, ${clockTime(spent * 1000)} of ${clockTime(task.timeoutS * 1000)}`,
            settled: false,
          })
        }
      }
    })
  }

  for (const call of calls) {
    const rowId = `call:${call.id}`
    const name = callName(call.head || '')
    if (call.state === 'fail') {
      alerts.push({ id: `${rowId}:failed`, rowId, name, text: 'failed', settled: true })
    } else if (call.state === 'lost') {
      alerts.push({ id: `${rowId}:failed`, rowId, name, text: 'ended without reporting back', settled: true })
    } else if (call.state === 'live' && call.elapsedS > CALL_LONG_S) {
      alerts.push({
        id: `${rowId}:slow`,
        rowId,
        name,
        text: `running for ${clockTime(call.elapsedS * 1000)}, longer than usual`,
        settled: false,
      })
    }
  }

  for (const s of subs) {
    const rowId = `sub:${s.key}`
    const name = s.description || s.type || 'Subagent'
    if (s.status === 'failed') {
      alerts.push({ id: `${rowId}:failed`, rowId, name, text: 'failed', settled: true })
    } else if (s.status === 'running') {
      const quiet = nowMs - Math.max(s.lastAtMs ?? 0, s.startedAtMs)
      if (quiet > AGENT_QUIET_MS) {
        alerts.push({
          id: `${rowId}:quiet`,
          rowId,
          name,
          text: `no activity for ${clockTime(quiet)}`,
          settled: false,
        })
      }
    }
  }

  return alerts
}

/** What still needs the user: alerts not yet acknowledged, failures first. A later failure has its own id, so it shows again. */
export function openAlerts(alerts: Alert[], seen: string[]): Alert[] {
  const hidden = new Set(seen)
  const settled: Alert[] = []
  const live: Alert[] = []
  for (const a of alerts) {
    if (!hidden.has(a.id)) (a.settled ? settled : live).push(a)
  }
  return [...settled, ...live]
}

type RawFeedItem = Omit<FeedItem, 'n'>

function eventFeed(kind: string, attempt: number, text: string): { text: string; tone: FeedItem['tone'] } {
  const colon = text ? `: ${text}` : ''
  switch (kind) {
    case 'run-start': return { text: `started with ${text}`, tone: 'dim' }
    case 'start': return { text: 'started', tone: 'dim' }
    case 'check': return { text: 'finished, now being checked', tone: 'dim' }
    case 'check-failed': return { text: `failed its check${colon}`, tone: 'bad' }
    case 'timeout': return { text: 'ran out of time', tone: 'bad' }
    case 'missing': return { text: `did not write its files${colon}`, tone: 'bad' }
    case 'quota': return { text: "stopped: the model's quota is used up", tone: 'bad' }
    case 'retry': return { text: `started attempt ${attempt}`, tone: 'warn' }
    case 'pass': return { text: `passed${attempt > 1 ? ` on attempt ${attempt}` : ''}`, tone: 'good' }
    case 'fail': return { text: 'failed for good', tone: 'bad' }
    case 'run-end': return { text: `finished: ${text}`, tone: 'dim' }
    default: return { text: text || kind, tone: 'dim' }
  }
}

export function buildFeed(runs: RunView[], calls: DirectCall[], subs: SubagentView[]): FeedItem[] {
  const items: RawFeedItem[] = []

  for (const run of runs) {
    for (const e of run.events ?? []) {
      if (e.atMs <= 0) continue
      const rowId = e.key ? taskId(run.runId, e.key) : ''
      const name = e.key || run.runName
      const { text, tone } = eventFeed(e.kind, e.attempt, e.text)
      items.push({ atMs: e.atMs, rowId, name, text, tone })
    }
  }

  for (const call of calls) {
    if (typeof call.startedAtMs !== 'number' || call.startedAtMs <= 0) continue
    const rowId = `call:${call.id}`
    const name = callName(call.head || '')
    items.push({ atMs: call.startedAtMs, rowId, name, text: 'started', tone: 'dim' })
    if (call.state !== 'live') {
      const endMs = call.startedAtMs + call.elapsedS * 1000
      if (call.state === 'done') items.push({ atMs: endMs, rowId, name, text: 'done', tone: 'good' })
      else if (call.state === 'fail') items.push({ atMs: endMs, rowId, name, text: 'failed', tone: 'bad' })
      else if (call.state === 'lost') items.push({ atMs: endMs, rowId, name, text: 'ended without reporting back', tone: 'bad' })
    }
  }

  for (const s of subs) {
    const rowId = `sub:${s.key}`
    const name = s.description || s.type || 'Subagent'
    items.push({ atMs: s.startedAtMs, rowId, name, text: 'started', tone: 'dim' })
    if (s.endedAtMs > 0 && s.status !== 'running') {
      if (s.status === 'completed') items.push({ atMs: s.endedAtMs, rowId, name, text: 'done', tone: 'good' })
      else if (s.status === 'failed') items.push({ atMs: s.endedAtMs, rowId, name, text: 'failed', tone: 'bad' })
      else if (s.status === 'killed') items.push({ atMs: s.endedAtMs, rowId, name, text: 'was stopped', tone: 'warn' })
    }
  }

  items.sort((a, b) => a.atMs - b.atMs)
  return items.map((item, i) => ({ n: i + 1, ...item }))
}

export function feedTime(ms: number): string {
  const d = new Date(ms)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function statusText(rows: Row[], alertCount: number): string {
  const working = rows.filter(r => r.state === 'working' || r.state === 'checking').length
  const parts: string[] = []
  if (working > 0) parts.push(`${working} working`)
  if (alertCount > 0) parts.push(`${alertCount} need${alertCount === 1 ? 's' : ''} you`)
  return parts.join(' · ')
}
