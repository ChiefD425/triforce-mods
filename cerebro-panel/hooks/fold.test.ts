import { expect, mock, test } from 'claude-code/testing'
import type { RenderPropsOf } from 'claude-code'

const paneProps: RenderPropsOf['Pane'] = {
  title: 'Cerebro',
  isFocused: false,
  bodyColumns: 80,
  placement: 'dock',
  scroll: { offset: 0, bodyRows: 40 },
  view: {},
}

test('older finished sub-agents fold behind a button', async ($, on) => {
  mock.store(on, {})
  mock.env(on, { USERPROFILE: 'C:/Users/user', OS: 'Windows_NT' })
  mock.clock(on)
  on('ui.panes', async () => ({ value: [] }))
  on('ui.open', async () => ({ value: { isPlaced: true } }))
  on('fs.list', async () => ({ value: [] }))
  on('fs.read', async () => ({ value: '' }))
  on('process.run', async () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }))
  let done = 0
  on('tool.call', async () => ({ result: { agentId: `a${++done}`, totalTokens: 1000, totalToolUseCount: 1, usage: { input_tokens: 900, output_tokens: 100, cache_read_input_tokens: 0 } } }) as never)

  for (const n of [1, 2, 3, 4, 5]) {
    await $.tool.call({ tool: 'Agent', description: `Job ${n}`, prompt: 'p', subagent_type: 'Explore' } as never)
  }
  const ui = await $.ui.mount({ plugin: 'cerebro-panel', surface: 'terminal', component: 'Pane', requestId: 'cerebro-runs', props: paneProps })
  const folded = JSON.stringify(await ui.drawn())
  expect(folded).toContain('Finished · 5')
  expect(folded).toContain('▸ 2 older')
  expect((folded.match(/Job \d/g) ?? []).length).toBe(3)

  await ui.press({ key: 'fold-subs' })
  const open = JSON.stringify(await ui.drawn())
  expect(open).toContain('Show fewer')
  expect((open.match(/Job \d/g) ?? []).length).toBe(5)
})
