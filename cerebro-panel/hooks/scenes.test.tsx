import { expect, test } from 'claude-code/testing'
import type { DirectCall, SubagentView, TaskView } from '../types'
import { agyItemFromCall, agyItemFromTask } from './cards'
import { buildRows } from './members'
import { LINGER_MS, Now, SWARM_AT } from './views'
import type { Els } from './views'

const usage = { input: 0, output: 0, thinking: 0, cacheRead: 0 }
const NOW = 1_800_000_000_000

const task = (over: Partial<TaskView>): TaskView => ({
  key: 't', taskdir: '', engine: 'agy', model: 'gemini-helium-medium', status: 'running', attempts: 1,
  elapsedS: 10, timeoutS: 900, verdict: '', failNote: '', tokens: 0, usage, ...over,
})

const call = (over: Partial<DirectCall>): DirectCall => ({
  id: 'c1', state: 'live', head: 'Port it', model: 'gemini-helium-low', cwd: '/w/app', elapsedS: 5, inputTokens: 0, outputTokens: 0, ...over,
})

const sub = (over: Partial<SubagentView>): SubagentView => ({
  key: 's1', agentId: 'a1', description: 'Research', type: 'Explore', model: 'claude-opus-5-5', background: false, status: 'running',
  startedAtMs: NOW - 60_000, endedAtMs: 0, tokens: 0, input: 0, output: 0, cacheRead: 0, toolUses: 0, ...over,
})

const stubEls: Els = { Box: 'Box', Text: 'Text', Button: 'Button', Svg: 'Svg' }

function collect(node: any, out: { svgs: Record<string, any>[]; text: string[] } = { svgs: [], text: [] }) {
  if (node == null || typeof node === 'boolean') return out
  if (typeof node === 'string' || typeof node === 'number') {
    out.text.push(String(node))
    return out
  }
  if (Array.isArray(node)) {
    for (const child of node) collect(child, out)
    return out
  }
  if (typeof node === 'object' && 'type' in node && 'props' in node) {
    if (typeof node.type === 'function') {
      collect(node.type(node.props), out)
      return out
    }
    if (node.type === 'Svg') out.svgs.push(node.props)
    collect(node.children ?? node.props?.children, out)
  }
  return out
}

function renderNow(subs: SubagentView[], E: Els = stubEls) {
  const rows = buildRows([], [], subs, NOW)
  return collect(Now({
    E,
    w: 60,
    runs: [],
    calls: [],
    subs,
    rows,
    alerts: [],
    quota: null,
    banner: '',
    empty: null,
    finished: subs.filter(s => s.status !== 'running').length,
    nowMs: NOW,
    tick: 0,
    onOpen: () => {},
  }))
}

test('agyItemFromTask sets activity and mood', () => {
  const checking = agyItemFromTask(task({ phase: 'checking' }), 0)
  expect(checking.activity).toBe('terminal')
  expect(checking.mood).toBe('working')

  const running = agyItemFromTask(task({ phase: 'running' }), 0)
  expect(running.activity).toBe('edit')
  expect(running.mood).toBe('working')

  const lost = agyItemFromTask(task({ status: 'lost' }), 0)
  expect(lost.mood).toBe('stopped')

  const failed = agyItemFromTask(task({ status: 'failed' }), 0)
  expect(failed.mood).toBe('failed')

  const done = agyItemFromTask(task({ status: 'done' }), 0)
  expect(done.mood).toBe('done')
})

test('agyItemFromCall sets activity and mood', () => {
  const live = agyItemFromCall(call({ state: 'live' }), 0)
  expect(live.mood).toBe('working')
  expect(live.activity).toBe('think')

  expect(agyItemFromCall(call({ state: 'done' }), 0).mood).toBe('done')
  expect(agyItemFromCall(call({ state: 'fail' }), 0).mood).toBe('failed')
  expect(agyItemFromCall(call({ state: 'lost' }), 0).mood).toBe('stopped')
})

test('Now lingers ended subagents for LINGER_MS', () => {
  expect(LINGER_MS).toBe(180_000)
  const subs = [
    sub({ key: 'recent', agentId: 'r', description: 'Ended 175s ago', status: 'completed', endedAtMs: NOW - 175_000 }),
    sub({ key: 'old', agentId: 'o', description: 'Ended 185s ago', status: 'completed', endedAtMs: NOW - 185_000 }),
  ]
  const out = renderNow(subs)
  const joined = out.text.join(' ')
  expect(joined).toContain('Ended 175s ago')
  expect(joined).not.toContain('Ended 185s ago')
  expect(joined).toContain('0 live')
  expect(joined).toContain('Nothing is running.')
})

test('Now renders a Swarm Svg when 6 or more live subs exist, none for 5', () => {
  expect(SWARM_AT).toBe(6)
  const makeSubs = (n: number) =>
    Array.from({ length: n }, (_, i) => sub({ key: `s${i}`, agentId: `a${i}`, description: `Sub ${i}` }))

  const five = renderNow(makeSubs(5))
  expect(five.svgs.filter(s => String(s.alt ?? '').startsWith('Swarm:'))).toHaveLength(0)

  const six = renderNow(makeSubs(6))
  const swarms = six.svgs.filter(s => String(s.alt ?? '').startsWith('Swarm:'))
  expect(swarms).toHaveLength(1)
  expect(swarms[0]!.alt).toBe('Swarm: 0 of 6 done, 0 failed')
})
