import { expect, test } from 'claude-code/testing'
import { buildDirectCalls } from './register'

test('a call running on another machine is live while its wrapper runs', () => {
  const ps = 'PID PPID ELAPSED COMMANDLINE\n500 1 20 node agy-print.js --host box --print @s.md'
  const log = JSON.stringify({ ev: 'start', id: '500-1', pid: 500, ts: new Date(1000).toISOString(), head: 'box: task', model: 'm', cwd: '~/x' })
  const calls = buildDirectCalls(ps, log, 21000, 1)
  expect(calls.map(c => [c.state, c.head])).toEqual([['live', 'box: task']])
  expect(buildDirectCalls('PID PPID ELAPSED COMMANDLINE\n500 1 20 node other.js', log, 21000, 1)).toEqual([])
})
