import { expect, test } from 'claude-code/testing'
import type { DirectCall, RunView, SubagentView, TaskView } from '../types'
import { agyItemFromTask } from './cards'
import { buildAlerts, buildFeed, buildHistory, buildRows, feedTime, openAlerts, statusText, taskId } from './members'
import { noteToolUse, noteTurnStep } from './subagents'

const usage = { input: 0, output: 0, thinking: 0, cacheRead: 0 }
const NOW = 1_800_000_000_000
const task = (over: Partial<TaskView>): TaskView => ({
  key: 't', taskdir: '', engine: 'agy', model: 'gemini-helium-medium', status: 'running', attempts: 1,
  elapsedS: 10, timeoutS: 900, verdict: '', failNote: '', tokens: 0, usage, ...over,
})
const run = (tasks: TaskView[], over: Partial<RunView> = {}): RunView => ({
  runId: 'r1', runName: 'fixes', state: 'live', startedAt: new Date(NOW).toISOString(), elapsedS: 10, pass: 0, fail: 0,
  isFinished: false, isStale: false, tasks, tokens: 0, usage, updatedAtMs: NOW, ...over,
})
const call = (over: Partial<DirectCall>): DirectCall => ({
  id: 'c1', state: 'live', head: 'Port it', model: 'gemini-helium-low', cwd: '/w/app', elapsedS: 5, inputTokens: 0, outputTokens: 0, ...over,
})
const sub = (over: Partial<SubagentView>): SubagentView => ({
  key: 's1', agentId: 'a1', description: 'Research', type: 'Explore', model: 'claude-opus-5-5', background: false, status: 'running',
  startedAtMs: NOW - 60_000, endedAtMs: 0, tokens: 0, input: 0, output: 0, cacheRead: 0, toolUses: 0, ...over,
})
const ev = (seq: number, key: string, kind: string, attempt = 1, text = '') => ({ seq, atMs: NOW + seq * 1000, key, kind, attempt, text })

test('buildRows gives one list of tasks, calls and subagents', () => {
  const rows = buildRows(
    [run([task({ key: 'a', title: 'Fix A', phase: 'checking', attempts: 2 }), task({ key: 'b', status: 'queued', attempts: 0 }), task({ key: 'c', status: 'done', verdict: 'PASS' }), task({ key: 'd', status: 'failed' })])],
    [call({})],
    [sub({ steps: 3, now: 'Reading x.ts', liveTokens: 4000 }), sub({ key: 's2', status: 'killed', endedAtMs: NOW })],
    NOW,
  )
  expect(rows.map(r => [r.id, r.state])).toEqual([
    ['task:r1:a', 'checking'], ['task:r1:b', 'queued'], ['task:r1:c', 'done'], ['task:r1:d', 'failed'],
    ['call:c1', 'working'], ['sub:s1', 'working'], ['sub:s2', 'failed'],
  ])
  expect(rows[0]!.title).toBe('Fix A')
  expect(rows[0]!.lead).toBe('Attempt 2 · checking')
  expect(rows[1]!.lead).toBe('Queued')
  expect(rows[1]!.meta).toBe('')
  expect(rows[5]!.lead).toBe('Step 3 · Reading x.ts')
  expect(rows[5]!.meta).toBe('4k tokens · 1:00')
  expect(rows[5]!.who).toBe('Explore · Opus 5.5')
})

test('a working task shows the time of its current attempt against the limit', () => {
  expect(agyItemFromTask(task({ elapsedS: 700, attemptElapsedS: 60, attempts: 2 }), 0).meta).toBe('1:00 / 15:00')
  expect(agyItemFromTask(task({ elapsedS: 65 }), 0).meta).toBe('1:05 / 15:00')
})

test('buildAlerts explains why a task failed', () => {
  const failed = (over: Partial<TaskView>, events: ReturnType<typeof ev>[] = []) =>
    buildAlerts([run([task({ status: 'failed', attempts: 2, ...over })], { events })], [], [], NOW)[0]
  expect(failed({})).toEqual({ id: 'task:r1:t:failed', rowId: 'task:r1:t', name: 't', text: 'failed its check twice', settled: true })
  expect(failed({ attempts: 1 })!.text).toBe('failed its check')
  expect(failed({ attempts: 0, failNote: 'no repo' })!.text).toBe('could not start: no repo')
  expect(failed({ status: 'lost' })!.text).toBe('the runner exited before it finished')
  expect(failed({}, [ev(1, 't', 'check-failed'), ev(2, 't', 'retry', 2), ev(3, 't', 'timeout', 2), ev(4, 't', 'fail', 2)])!.text).toBe('ran out of time twice')
  expect(failed({}, [ev(1, 't', 'missing'), ev(2, 't', 'fail', 2)])!.text).toBe('did not write its files twice')
  expect(failed({}, [ev(1, 't', 'quota'), ev(2, 't', 'fail', 2)])!.text).toBe("stopped: the model's quota is used up")
  expect(failed({}, [ev(1, 'other', 'quota')])!.text).toBe('failed its check twice')
})

test('buildAlerts flags tasks near their limit and a runner gone quiet', () => {
  const texts = (r: RunView) => buildAlerts([r], [], [], NOW).map(a => a.text)
  expect(texts(run([task({ attemptElapsedS: 719 })]))).toEqual([])
  expect(texts(run([task({ attemptElapsedS: 720 })]))).toEqual(['near its time limit, 12:00 of 15:00'])
  expect(texts(run([task({ attemptElapsedS: 800, phase: 'checking' })]))).toEqual([])
  expect(texts(run([task({ elapsedS: 1000, attempts: 2 })]))).toEqual([])
  expect(texts(run([task({ timeoutS: 0, attemptElapsedS: 9999 })]))).toEqual([])
  expect(texts(run([task({}), task({ key: 'u' })], { updatedAtMs: NOW - 65_000 }))).toEqual(['no update from the runner for 1:05'])
  expect(texts(run([task({})], { updatedAtMs: undefined }))).toEqual([])
  expect(texts(run([task({ attemptElapsedS: 800 })], { isStale: true, updatedAtMs: NOW - 200_000 }))).toEqual([])
})

test('buildAlerts covers direct calls and subagents', () => {
  const text = (calls: DirectCall[], subs: SubagentView[]) => buildAlerts([], calls, subs, NOW).map(a => `${a.name}: ${a.text}${a.settled ? '' : ' (live)'}`)
  expect(text([call({ elapsedS: 900 }), call({ state: 'done' })], [])).toEqual([])
  expect(text([call({ elapsedS: 901 })], [])).toEqual(['Port it: running for 15:01, longer than usual (live)'])
  expect(text([call({ state: 'fail' }), call({ state: 'lost' })], [])).toEqual(['Port it: failed', 'Port it: ended without reporting back'])
  expect(text([], [sub({ status: 'killed' }), sub({ status: 'completed' })])).toEqual([])
  expect(text([], [sub({ status: 'failed' })])).toEqual(['Research: failed'])
  expect(text([], [sub({ startedAtMs: NOW - 900_000, lastAtMs: NOW - 10_000 })])).toEqual([])
  expect(text([], [sub({ startedAtMs: NOW - 900_000, lastAtMs: NOW - 370_000 })])).toEqual(['Research: no activity for 6:10 (live)'])
})

test('openAlerts hides acknowledged alerts and puts failures first', () => {
  const live = { id: 'x:slow', rowId: 'x', name: 'x', text: 's', settled: false }
  const dead = { id: 'y:failed', rowId: 'y', name: 'y', text: 'f', settled: true }
  expect(openAlerts([live, dead], [])).toEqual([dead, live])
  expect(openAlerts([live, dead], ['y:failed'])).toEqual([live])
  expect(openAlerts([live, dead], ['x:slow'])).toEqual([dead])
})

test('buildFeed merges runner events, calls and subagents by time', () => {
  const r = run([task({})], { events: [ev(1, '', 'run-start', 0, '1 task'), ev(2, 't', 'start'), ev(4, 't', 'check-failed', 1, 'boom'), ev(5, 't', 'retry', 2), ev(8, 't', 'pass', 2), { ...ev(9, 't', 'start'), atMs: 0 }] })
  const feed = buildFeed([r], [call({ state: 'done', startedAtMs: NOW + 3000, elapsedS: 3 })], [sub({ status: 'completed', startedAtMs: NOW, endedAtMs: NOW + 7000 })])
  expect(feed.map(f => `${f.n} ${f.name} ${f.text}`)).toEqual([
    '1 Research started', '2 fixes started with 1 task', '3 t started', '4 Port it started', '5 t failed its check: boom',
    '6 t started attempt 2', '7 Port it done', '8 Research done', '9 t passed on attempt 2',
  ])
  expect(feed[1]!.rowId).toBe('')
  expect(feed[4]!.rowId).toBe(taskId('r1', 't'))
  expect(feed[4]!.tone).toBe('bad')
  expect(buildFeed([run([task({})])], [call({})], [])).toEqual([])
})

test('feedTime and statusText', () => {
  expect(feedTime(new Date(2026, 0, 2, 9, 5).getTime())).toBe('09:05')
  const rows = buildRows([run([task({}), task({ key: 'q', status: 'queued' })])], [], [], NOW)
  expect(statusText(rows, 0)).toBe('1 working')
  expect(statusText(rows, 1)).toBe('1 working · 1 needs you')
  expect(statusText([], 2)).toBe('2 need you')
  expect(statusText([], 0)).toBe('')
})

test('subagent helpers stamp the last activity', () => {
  expect(noteToolUse([sub({})], 'a1', 'Reading', 42)[0]!.lastAtMs).toBe(42)
  expect(noteToolUse([sub({})], 'a1', 'Reading')[0]!.lastAtMs).toBeUndefined()
  expect(noteTurnStep([sub({})], 'a1', '', '', null, 43)[0]!.lastAtMs).toBe(43)
})

test('buildHistory lists finished work newest first and keeps a run together', () => {
  const r = run([task({ key: 'a', status: 'done' }), task({ key: 'b' }), task({ key: 'c', status: 'failed' })], { events: [ev(5, 'a', 'pass'), ev(20, 'c', 'fail', 2)] })
  const rows = buildRows([r], [call({ state: 'done', startedAtMs: NOW + 8000, elapsedS: 2 }), call({ id: 'c2' })], [sub({ status: 'completed', endedAtMs: NOW + 30_000 }), sub({ key: 's2' })], NOW)
  expect(buildHistory(rows).map(h => [h.id, h.endedAtMs - NOW, h.rows.map(x => x.name)])).toEqual([
    ['sub:s1', 30_000, ['Research']], ['run:r1', 20_000, ['c', 'a']], ['call:c1', 10_000, ['Port it']],
  ])
  expect(buildHistory([])).toEqual([])
  const old = buildRows([run([task({ status: 'done' })], { elapsedS: 7 })], [], [], NOW)
  expect(old[0]!.endedAtMs).toBe(NOW + 7000)
})
