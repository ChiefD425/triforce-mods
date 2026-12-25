import { expect, mock, test } from 'claude-code/testing'
import type { RenderPropsOf } from 'claude-code'
import type { MainTurn } from '../types'
import { completeTurn, startTurn, stepTurn, turnLabel } from './mainturns'
import { buildSpans } from './timeline'

const paneProps: RenderPropsOf['Pane'] = {
  title: 'Cerebro',
  isFocused: false,
  bodyColumns: 80,
  placement: 'dock',
  scroll: { offset: 0, bodyRows: 40 },
  view: {},
}

test('turnLabel strips tags, cuts to 300 chars, and defaults empty text', () => {
  expect(turnLabel('<tag>hello   <b>world</b></tag>')).toBe('hello world')
  expect(turnLabel('a'.repeat(400)).length).toBe(300)
  expect(turnLabel('')).toBe('continued turn')
  expect(turnLabel('  <x></x>  ')).toBe('continued turn')
})

test('startTurn, stepTurn, and completeTurn accumulate and finalize tokens', () => {
  let list: MainTurn[] = []
  list = startTurn(list, 't1', 'fix the bug', 1000)
  expect(list.length).toBe(1)
  expect(list[0]).toMatchObject({ turnId: 't1', prompt: 'fix the bug', status: 'running', tokens: 0 })

  list = stepTurn(list, 't1', 'claude-opus-4', {
    input_tokens: 100,
    output_tokens: 20,
    cache_read_input_tokens: 30,
    cache_creation_input_tokens: 5,
  }, 1500)
  list = stepTurn(list, 't1', '', {
    input_tokens: 10,
    output_tokens: 15,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  }, 2000)
  expect(list[0]?.model).toBe('claude-opus-4')
  expect(list[0]?.tokens).toBe(180)

  const unknown = completeTurn(list, 'missing', false, null, 3000)
  expect(unknown).toBe(list)

  const done = completeTurn(list, 't1', false, {
    input_tokens: 200,
    output_tokens: 50,
    cache_read_input_tokens: 10,
    cache_creation_input_tokens: 4,
  }, 3000)
  expect(done[0]?.status).toBe('done')
  expect(done[0]?.endedAtMs).toBe(3000)
  expect(done[0]?.tokens).toBe(264)

  const mid = stepTurn([], 'mid', 'claude-sonnet-4', { input_tokens: 7 }, 5000)
  expect(mid.length).toBe(1)
  expect(mid[0]).toMatchObject({
    turnId: 'mid',
    prompt: 'continued turn',
    model: 'claude-sonnet-4',
    tokens: 7,
    startedAtMs: 5000,
    status: 'running',
  })
})

test('buildSpans adds running and completed main turns', () => {
  const turns: MainTurn[] = [
    { turnId: 'r', prompt: 'active', model: 'claude-opus-4', tokens: 1200, startedAtMs: 1000, endedAtMs: 0, status: 'running' },
    { turnId: 'd', prompt: 'finished', model: 'claude-sonnet-4', tokens: 0, startedAtMs: 2000, endedAtMs: 6000, status: 'done' },
  ]
  const { spans } = buildSpans([], [], [], [], 10000, turns)
  expect(spans.map(s => [s.row.id, s.startMs, s.endMs, s.open])).toEqual([
    ['main:r', 1000, 10000, true],
    ['main:d', 2000, 6000, false],
  ])
})

test('main turn appears on Timeline and not on Now', async ($, on) => {
  mock.store(on, {})
  mock.env(on, { USERPROFILE: '/home/user', OS: 'Linux' })
  mock.clock(on, { now: 1_000_000 })
  on('ui.panes', async () => ({ value: [] }))
  on('ui.open', async () => ({ value: { isPlaced: true } }))
  on('fs.list', async () => ({ value: [] }))
  on('fs.read', async () => ({ value: '' }))
  on('process.run', async () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }))
  on('turn.start', async (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', async () => ({ text: '' }))

  await $.turn.start({ turnId: 't1', text: 'fix the parser' } as never)
  await $.turn.complete({ turnId: 't1', answer: 'ok', durationMs: 5, isAborted: false, reason: 'answer' } as never)

  const ui = await $.ui.mount({
    plugin: 'cerebro-panel',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'cerebro-runs',
    props: paneProps,
  })

  await ui.press({ key: 'tab-timeline' })
  const timeline = JSON.stringify(await ui.drawn())
  expect(timeline).toMatch(/Claude working 0:00/)
  expect(timeline).toMatch(/1 Claude turn/)
  expect(timeline).not.toContain('row-main:t1')
  await ui.press({ key: 'lane-1000000' })
  expect(JSON.stringify(await ui.drawn())).toContain('row-main:t1')

  await ui.press({ key: 'tab-now' })
  const now = JSON.stringify(await ui.drawn())
  expect(now).not.toContain('fix the parser')
})

test('header says Claude is working during a turn', async ($, on) => {
  mock.store(on, {})
  mock.env(on, { USERPROFILE: '/home/user', OS: 'Linux' })
  mock.clock(on, { now: 1_000_000 })
  on('ui.panes', async () => ({ value: [] }))
  on('ui.open', async () => ({ value: { isPlaced: true } }))
  on('fs.list', async () => ({ value: [] }))
  on('fs.read', async () => ({ value: '' }))
  on('process.run', async () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }))
  on('turn.start', async (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', async () => ({ text: '' }))

  await $.turn.start({ turnId: 't1', text: 'fix the parser' } as never)
  const ui = await $.ui.mount({ plugin: 'cerebro-panel', surface: 'terminal', component: 'Pane', requestId: 'cerebro-runs', props: paneProps })
  expect(JSON.stringify(await ui.drawn())).toContain('Claude working')
})
