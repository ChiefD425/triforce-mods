import { expect, mock, test } from 'claude-code/testing'

test('an idle panel reads an unchanged call log once and slows down after a minute', async ($, on) => {
  mock.store(on, {})
  mock.env(on, { USERPROFILE: '/home/user', OS: 'Linux' })
  const clock = mock.clock(on)
  let reads = 0
  let polls = 0
  let mtimeMs = 1
  on('ui.panes', async () => ({ value: [] }))
  on('ui.open', async () => ({ value: { isPlaced: true } }))
  on('fs.list', async (_$: any, e: any) => {
    if (String(e.path).endsWith('/.cerebro/runs')) polls++
    return { value: String(e.path).endsWith('/.cerebro') ? [{ name: 'agy-calls.jsonl', size: 10, mtimeMs }] as any : [] }
  })
  on('fs.read', async (_$: any, e: any) => {
    if (String(e.path).endsWith('agy-calls.jsonl')) reads++
    return { value: '' }
  })
  on('process.run', async () => ({ value: { exitCode: 0, stdout: 'PID PPID ELAPSED COMMAND\n', stderr: '' } }))
  await $.command.run({ command: 'cerebro' })
  for (let i = 0; i < 30; i++) await clock.advance(2000)
  expect(polls >= 30).toBe(true)
  expect(reads).toBe(1)

  const before = polls
  for (let i = 0; i < 10; i++) await clock.advance(2000)
  expect(polls - before).toBe(2)
  expect(reads).toBe(1)

  mtimeMs = 2
  for (let i = 0; i < 5; i++) await clock.advance(2000)
  expect(reads).toBe(2)
})
