import { expect, mock, test } from 'claude-code/testing'
import type { RenderPropsOf } from 'claude-code'
import { quotaBanner } from './register'
import { wrapWords } from './cards'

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
      { ...base, key: 'exporter', title: 'Escape commas', status: 'failed', verdict: 'FAIL', attempts: 2, elapsed_s: 60, start_ms: now + 1000, end_ms: now + 60000, owns: ['src/exporter.py'],
        files: [{ path: 'src/exporter.py', add: 12, del: 3 }], files_total: 1, check_output: ['E  assert 1 == 2'], log: '/w/logs/exporter.log' },
      { ...base, key: 'parser', title: 'Handle empty cells', status: 'running', phase: 'checking', attempts: 1, elapsed_s: 30, attempt_elapsed_s: 30, start_ms: now + 2000 },
      { ...base, key: 'docs', status: 'queued', attempts: 0, elapsed_s: 0 },
      { ...base, key: 'tests', status: 'done', verdict: 'PASS', attempts: 1, elapsed_s: 20, start_ms: now + 3000, end_ms: now + 23000 },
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

test('Now shows what needs you and what is live, not finished work', async ($, on) => {
  const { text } = await mountRun($, on)
  const t = await text()
  for (const part of ['1 working · 1 needs you', 'Now 2', 'History 2', 'Needs you · 1', 'failed its check twice', '2 of 4 done · 1:30 · 1 failed', 'Attempt 1 · checking', 'Handle empty cells', 'Queued · 1: docs']) {
    expect(t, part).toContain(part)
  }
  expect(t).not.toContain('row-task:r1:tests')
  expect(t).not.toContain('row-task:r1:exporter')
  expect(t).not.toContain('Board')
  expect(t).not.toContain('Members')
  expect(t.indexOf('Needs you')).toBeLessThan(t.indexOf('Handle empty cells'))
})

test('History lists finished tasks under their run, newest first', async ($, on) => {
  const { ui, text } = await mountRun($, on)
  await ui.press({ key: 'tab-history' })
  const t = await text()
  expect(t).toContain('parser fixes')
  expect(t).toContain('Passed')
  expect(t).toContain('Failed on attempt 2')
  expect(t).not.toContain('row-task:r1:parser')
  expect(t.indexOf('row-task:r1:tests')).toBeGreaterThan(-1)
  expect(t.indexOf('row-task:r1:tests')).toBeLessThan(t.indexOf('row-task:r1:exporter'))
})

test('opening a failed task shows why and clears the needs-you count', async ($, on) => {
  const { ui, text } = await mountRun($, on)
  await ui.press({ key: 'alert-task:r1:exporter:failed' })
  const t = await text()
  for (const part of ['Escape commas', 'src/exporter.py', ' +12', ' −3', 'E  assert 1 == 2', 'started attempt 2', 'Copy log path']) {
    expect(t, part).toContain(part)
  }
  expect(t).not.toContain('needs you')
  expect(t).not.toContain('Show on board')
  await ui.press({ key: 'back' })
  const back = await text()
  expect(back).toContain('1 working')
  expect(back).not.toContain('Needs you')
})

test('wrapWords keeps every word and breaks only oversized ones', () => {
  expect(wrapWords('Port the quota card to the new layout', 14)).toEqual(['Port the quota', 'card to the', 'new layout'])
  expect(wrapWords('a  b\n c', 10)).toEqual(['a b c'])
  expect(wrapWords('abcdefgh ij', 3)).toEqual(['abc', 'def', 'gh', 'ij'])
  expect(wrapWords('', 5)).toEqual([])
  expect(wrapWords('ab', 0)).toEqual(['a', 'b'])
})

test('a long name is drawn in full on every tab', async ($, on) => {
  const long = 'Rewrite the settings importer so that it keeps unknown keys and reports each one it could not read in the summary'
  mock.store(on, {})
  mock.env(on, { USERPROFILE: '/home/user', OS: 'Linux' })
  const clock = mock.clock(on)
  const at = Date.now() + 1000
  const log = [
    { ev: 'start', id: 'g1', pid: 11, ts: at, model: 'gemini-helium-low', cwd: '/w/app', head: long },
    { ev: 'end', id: 'g1', ts: at + 20000, status: 1, ok: false, inputTokens: 1000, outputTokens: 200 },
  ].map(x => JSON.stringify(x)).join('\n')
  on('ui.panes', async () => ({ value: [] }))
  on('ui.open', async () => ({ value: { isPlaced: true } }))
  on('fs.list', async () => ({ value: [] }))
  on('fs.read', async (_$, e) => ({ value: String(e.path).endsWith('agy-calls.jsonl') ? log : '' }))
  on('process.run', async () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }))
  await $.command.run({ command: 'cerebro' } as never)
  await clock.advance(2100)
  const ui = await $.ui.mount({ plugin: 'cerebro-panel', surface: 'terminal', component: 'Pane', requestId: 'cerebro-runs', props: { ...paneProps, bodyColumns: 50 } })
  const last = long.split(' ').at(-1)!
  const bold = async () => [...JSON.stringify(await ui.drawn()).matchAll(/"bold":true\},"children":\["([^"]+)"\]/g)].map(m => m[1]!.trim()).join(' ')
  expect(await bold()).toContain(long)
  await ui.press({ key: 'tab-history' })
  expect(await bold()).toContain(long)
  expect(JSON.stringify(await ui.drawn())).toContain(last)
  expect(JSON.stringify(await ui.drawn())).not.toContain('…')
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

test('a live agent is a full card with its full name, and its title opens it', async ($, on) => {
  const { ui, text } = await mountRun($, on)
  const t = await text()
  expect(t.includes('▟▘▝▙') || t.includes('▗▛▜▖')).toBe(true)
  expect(t).toContain('"borderStyle":"round"')
  expect(t).toContain('Handle empty cells')
  expect(t).toContain('Helium medium · agy')
  await ui.press({ key: 'row-task:r1:parser' })
  const detail = await text()
  expect(detail).toContain('← Back')
  expect(detail).toContain('Handle empty cells')
})

test('a live subagent card keeps its long description, steps and crab', async ($, on) => {
  mock.clock(on)
  const long = 'Review the settings importer for silent failures and list each one with the file and line it happens on'
  on('agent.spawn', async () => ({ agentId: 'z1', model: 'claude-sonnet-5-5' }) as never)
  on('tool.call', async () => ({ result: 'ok' }) as never)
  await $.agent.spawn({ prompt: 'p', description: long, subagentType: 'code-reviewer' } as never)
  await $.tool.call({ tool: 'Read', file_path: '/r/importer.ts', agentId: 'z1' } as never)
  await $.tool.call({ tool: 'Grep', pattern: 'catch', agentId: 'z1' } as never)
  const ui = await $.ui.mount({ plugin: 'cerebro-panel', surface: 'terminal', component: 'Pane', requestId: 'cerebro-runs', props: { ...paneProps, bodyColumns: 60 } })
  const t = JSON.stringify(await ui.drawn())
  const bold = [...t.matchAll(/"bold":true\},"children":\["([^"]+)"\]/g)].map(m => m[1]!.trim()).join(' ')
  expect(bold).toContain(long)
  expect(t.includes('▟█▙') || t.includes('▜█▛')).toBe(true)
  expect(t).toContain('code-reviewer')
  expect(t).toContain('Step 2 · ')
  expect(t).toContain('Reading importer.ts')
})

test('Timeline charts each started agent and opens its detail', async ($, on) => {
  const { ui, text } = await mountRun($, on)
  await ui.press({ key: 'tab-timeline' })
  const t = await text()
  for (const part of ['row-task:r1:exporter', 'row-task:r1:parser', 'row-task:r1:tests', '3 agents', '█']) {
    expect(t, part).toContain(part)
  }
  expect(t).not.toContain('row-task:r1:docs')
  expect(t).not.toContain('no recorded times')
  await ui.press({ key: 'row-task:r1:tests' })
  const detail = await text()
  expect(detail).toContain('← Back')
  expect(detail).not.toContain('3 agents')
})
