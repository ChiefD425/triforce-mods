import { expect, mock, test } from 'claude-code/testing'
import type { RenderPropsOf } from 'claude-code'
import { quotaBanner } from './register'

const paneProps: RenderPropsOf['Pane'] = {
  title: 'Cerebro', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {},
}

async function mountRun($: any, on: any) {
  mock.store(on, {})
  mock.env(on, { USERPROFILE: '/home/user', OS: 'Linux' })
  const clock = mock.clock(on)
  const now = Date.now() + 1000
  const at = (s: number) => new Date(now + s * 1000).toISOString()
  const base = { engine: 'agy', model: 'gemini-helium-medium', timeout_s: 900, check_output_tail: [], tokens: 0 }
  const run = {
    run_id: 'r1', run_name: 'parser fixes', state: 'live', started_at: at(0), elapsed_s: 90, pass: 1, fail: 1, finished: false, tokens: 0,
    tasks: [
      { ...base, key: 'exporter', title: 'Escape commas', status: 'failed', verdict: 'FAIL', attempts: 2, elapsed_s: 60, owns: ['src/exporter.py'],
        files: [{ path: 'src/exporter.py', add: 12, del: 3 }], files_total: 1, check_output: ['E  assert 1 == 2'], log: '/w/logs/exporter.log' },
      { ...base, key: 'parser', title: 'Handle empty cells', status: 'running', phase: 'checking', attempts: 1, elapsed_s: 30, attempt_elapsed_s: 30 },
      { ...base, key: 'docs', status: 'queued', attempts: 0, elapsed_s: 0 },
      { ...base, key: 'tests', status: 'done', verdict: 'PASS', attempts: 1, elapsed_s: 20 },
    ],
    events: [
      { seq: 1, t: at(0), key: '', kind: 'run-start', attempt: 0, text: '4 tasks' },
      { seq: 2, t: at(1), key: 'exporter', kind: 'start', attempt: 1, text: '' },
      { seq: 3, t: at(20), key: 'exporter', kind: 'check-failed', attempt: 1, text: 'E  assert 1 == 2' },
      { seq: 4, t: at(21), key: 'exporter', kind: 'retry', attempt: 2, text: '' },
      { seq: 5, t: at(60), key: 'exporter', kind: 'fail', attempt: 2, text: '' },
      { seq: 6, t: at(61), key: 'tests', kind: 'pass', attempt: 1, text: '' },
    ],
  }
  const statuses: (string | undefined)[] = []
  on('ui.panes', async () => ({ value: [] }))
  on('ui.open', async () => ({ value: { isPlaced: true } }))
  on('ui.status', async (_$: any, e: any) => { statuses.push(e.text); return { value: undefined } })
  on('fs.list', async (_$: any, e: any) => ({ value: String(e.path).endsWith('runs') ? [{ name: 'r1.json', mtimeMs: now }] : [] }))
  on('fs.read', async (_$: any, e: any) => ({ value: String(e.path).endsWith('r1.json') ? JSON.stringify(run) : '' }))
  on('process.run', async () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }))
  await $.command.run({ command: 'cerebro' })
  await clock.advance(2100)
  const ui = await $.ui.mount({ plugin: 'cerebro-panel', surface: 'terminal', component: 'Pane', requestId: 'cerebro-runs', props: paneProps })
  return { ui, text: async () => JSON.stringify(await ui.drawn()), statuses }
}

test('the overview puts failures first and folds finished work', async ($, on) => {
  const { text } = await mountRun($, on)
  const t = await text()
  expect(t).toContain('1 working · 1 needs you')
  expect(t).toContain('Needs you · 1')
  expect(t).toContain('failed its check twice')
  expect(t).toContain('2 of 4 done · 1:30 · 1 failed')
  expect(t).toContain('Attempt 1 · checking')
  expect(t).toContain('Handle empty cells')
  expect(t).toContain('Queued · 1: docs')
  expect(t).not.toContain('row-task:r1:tests')
  expect(t.indexOf('Needs you')).toBeLessThan(t.indexOf('Handle empty cells'))
})

test('opening a failed task shows why and clears the needs-you count', async ($, on) => {
  const { ui, text } = await mountRun($, on)
  await ui.press({ key: 'alert-task:r1:exporter:failed' })
  const t = await text()
  for (const part of ['Escape commas', 'src/exporter.py', ' +12', ' −3', 'E  assert 1 == 2', 'started attempt 2', 'Copy log path']) {
    expect(t, part).toContain(part)
  }
  expect(t).not.toContain('needs you')
  await ui.press({ key: 'back' })
  const back = await text()
  expect(back).toContain('1 working')
  expect(back).not.toContain('Needs you')
})

test('the board lists activity newest first and filters it', async ($, on) => {
  const { ui, text } = await mountRun($, on)
  await ui.press({ key: 'tab-board' })
  const all = await text()
  expect(all.indexOf('failed for good')).toBeLessThan(all.indexOf('started with 4 tasks'))
  await ui.press({ key: 'board-problems' })
  const bad = await text()
  expect(bad).toContain('failed for good')
  expect(bad).toContain('started attempt 2')
  expect(bad).not.toContain('started with 4 tasks')
  await ui.press({ key: 'post-5' })
  await ui.press({ key: 'only' })
  const only = await text()
  expect(only).toContain('Only exporter')
  expect(only).not.toContain('started with 4 tasks')
  await ui.press({ key: 'board-only' })
  expect(await text()).toContain('started with 4 tasks')
})

test('the members tab groups every agent by state', async ($, on) => {
  const { ui, text } = await mountRun($, on)
  await ui.press({ key: 'tab-members' })
  const t = await text()
  const order = ['Active · 1', 'Queued · 1', 'Failed · 1', 'Finished · 1'].map(x => t.indexOf(x))
  expect(order.every(i => i >= 0)).toBe(true)
  expect([...order].sort((a, b) => a - b)).toEqual(order)
})

test('the status bar counts live work and what needs the user', async ($, on) => {
  const { statuses } = await mountRun($, on)
  expect(JSON.stringify(statuses)).toContain('cerebro: 1 working · 1 needs you')
})

test('quotaBanner speaks only when a window is spent', () => {
  expect(quotaBanner(null, 0)).toBe('')
  expect(quotaBanner({ fiveHour: { pct: 4, resetAtMs: 0 }, weekly: { pct: 40, resetAtMs: 0 } } as never, 0)).toBe('')
  expect(quotaBanner({ fiveHour: { pct: 0, resetAtMs: 0 }, weekly: { pct: 40, resetAtMs: 0 } } as never, 0)).toContain("Gemini's 5-hour quota is used up")
})
