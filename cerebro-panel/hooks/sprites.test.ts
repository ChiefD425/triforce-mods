import { expect, test } from 'claude-code/testing'
import { activityOf, sceneSvg, swarmSvg, type Activity } from './sprites'

test('activityOf maps tool line prefixes to activities', () => {
  expect(activityOf('Running: npm test')).toBe('terminal')
  expect(activityOf('Editing hooks/sprites.ts')).toBe('edit')
  expect(activityOf('Writing hooks/sprites.test.ts')).toBe('edit')
  expect(activityOf('Reading hooks/cards.tsx')).toBe('read')
  expect(activityOf('Searching files for crab')).toBe('read')
  expect(activityOf('Searching the web for svg')).toBe('web')
  expect(activityOf('Opening README.md')).toBe('web')
  expect(activityOf('Thinking about layout')).toBe('think')
  expect(activityOf('')).toBe('think')
})

test('sceneSvg is deterministic and cached', () => {
  const a = sceneSvg({ pet: 'crab', hue: 2, mood: 'working', activity: 'terminal', seat: 1 })
  const b = sceneSvg({ pet: 'crab', hue: 2, mood: 'working', activity: 'terminal', seat: 1 })
  expect(a).toBe(b)
  expect(a).toContain('<svg')
  expect(a).toContain('shape-rendering="crispEdges"')
  expect(a).toContain('prefers-reduced-motion')
  expect(a).toContain('opacity="0"')
})

test('sceneSvg renders only the active working screen class', () => {
  const activities: Activity[] = ['terminal', 'edit', 'read', 'web', 'think']
  for (const activity of activities) {
    const svg = sceneSvg({ pet: 'crab', hue: 5, mood: 'working', activity, seat: 0 })
    expect(svg).toContain(`scr-${activity}`)
    expect(svg).toContain('prefers-reduced-motion')
    for (const other of activities) {
      if (other !== activity) expect(svg).not.toContain(`scr-${other}`)
    }
  }
})

test('sceneSvg handles done, failed, and stopped moods', () => {
  const done = sceneSvg({ pet: 'crab', hue: 5, mood: 'done', activity: 'think', seat: 0 })
  expect(done).toContain('scr-done')
  expect(done).toContain('animation-iteration-count:2')
  expect(done).toContain('prefers-reduced-motion')

  const failed = sceneSvg({ pet: 'crab', hue: 5, mood: 'failed', activity: 'think', seat: 0 })
  expect(failed).toContain('scr-failed')
  expect(failed).toContain('prefers-reduced-motion')

  const stopped = sceneSvg({ pet: 'crab', hue: 5, mood: 'stopped', activity: 'think', seat: 0 })
  expect(stopped).toContain('scr-stopped')
  expect(stopped).toContain('prefers-reduced-motion')
})

test('sceneSvg uses hue 5 (#2563eb) for both crab and arch', () => {
  const crabSvg = sceneSvg({ pet: 'crab', hue: 5, mood: 'working', activity: 'think', seat: 0 })
  const archSvg = sceneSvg({ pet: 'arch', hue: 5, mood: 'working', activity: 'think', seat: 0 })
  const knotSvg = sceneSvg({ pet: 'knot', hue: 5, mood: 'working', activity: 'think', seat: 0 })
  expect(crabSvg).toContain('#2563eb')
  expect(archSvg).toContain('#2563eb')
  expect(knotSvg).toContain('#2563eb')
  expect(knotSvg).not.toBe(archSvg)
})

test('swarmSvg renders progress, caps agent squares at 60, and clamps counts', () => {
  const partial = swarmSvg({ done: 3, total: 12, failed: 1, width: 300 })
  expect(partial).toContain('3/12')
  expect(partial).toContain('#dc2626')
  expect(partial).not.toContain('all-done')
  expect(partial).toContain('prefers-reduced-motion')

  const finished = swarmSvg({ done: 12, total: 12, failed: 0, width: 300 })
  expect(finished).toContain('all-done')
  expect(finished).toContain('prefers-reduced-motion')

  const large = swarmSvg({ done: 10, total: 100, failed: 0, width: 300 })
  const agCount = (large.match(/class="ag\b/g) ?? []).length
  expect(agCount).toBeLessThanOrEqual(60)

  const clamped = swarmSvg({ done: 20, total: 5, failed: 0, width: 300 })
  expect(clamped).toContain('5/5')

  const empty = swarmSvg({ done: 0, total: 0, failed: 0, width: 300 })
  expect(empty).toContain('0/0')
  expect((empty.match(/class="ag\b/g) ?? []).length).toBe(0)
})
