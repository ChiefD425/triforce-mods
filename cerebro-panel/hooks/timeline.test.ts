import { expect, test } from 'claude-code/testing'
import { toTaskView } from './register'
import { axisLine, axisSvg, barSvg, buildBlocks, buildSpans, CLAUDE, claudeSummary, laneCells, laneSvg, longWords, nestSpans, spanColor, textBar, tickStepS, turnTitle } from './timeline'
import type { Span } from './timeline'

const row = (id: string, state = 'done'): any => ({
  id, source: 'sub', name: id, title: '', state, who: '', meta: '', lead: '', hue: 0, seat: 0, runId: '', endedAtMs: 0,
})
const span = (id: string, fromS: number, toS: number, open = false): Span => ({ row: row(id), startMs: fromS * 1000, endMs: toS * 1000, open })

test('toTaskView maps the runner start and end times', () => {
  const t = toTaskView({ key: 'a', start_ms: 5, end_ms: 9 })
  expect([t.startedAtMs, t.endedAtMs]).toEqual([5, 9])
  expect(toTaskView({ key: 'a' }).startedAtMs).toBe(0)
})

test('buildSpans applies the start and end rules of each source', () => {
  const task = (key: string, status: string, startedAtMs: number, endedAtMs: number, attempts = 1): any => ({ key, status, startedAtMs, endedAtMs, attempts })
  const runs: any[] = [
    { runId: 'r', isStale: false, updatedAtMs: 9000, tasks: [task('run', 'running', 1000, 0), task('done', 'done', 1000, 4000), task('noend', 'done', 1000, 0), task('old', 'done', 0, 0), task('queued', 'queued', 0, 0, 0)] },
    { runId: 's', isStale: true, updatedAtMs: 8000, tasks: [task('cut', 'lost', 2000, 0), task('kept', 'done', 2000, 3000), task('never', 'lost', 0, 0, 0)] },
  ]
  const calls: any[] = [
    { id: 'live', state: 'live', startedAtMs: 1000, elapsedS: 1 },
    { id: 'ok', state: 'done', startedAtMs: 1000, elapsedS: 2 },
    { id: 'lost', state: 'lost', startedAtMs: 1000, elapsedS: 500 },
    { id: 'nostart', state: 'done', elapsedS: 2 },
  ]
  const subs: any[] = [
    { key: 'on', status: 'running', startedAtMs: 1000, endedAtMs: 0 },
    { key: 'back', status: 'completed', startedAtMs: 5000, endedAtMs: 4000 },
  ]
  const ids = ['task:r:run', 'task:r:done', 'task:r:noend', 'task:r:old', 'task:r:queued', 'task:s:cut', 'task:s:kept', 'task:s:never', 'call:live', 'call:ok', 'call:lost', 'call:nostart', 'sub:on', 'sub:back']
  const rows = ids.map(id => row(id, id === 'task:r:queued' ? 'queued' : 'done'))
  const { spans, untimed } = buildSpans(rows, runs, calls, subs, 10000)
  expect(spans.map(s => `${s.row.id} ${s.startMs} ${s.endMs} ${s.open}`)).toEqual([
    'task:r:run 1000 10000 true',
    'task:r:done 1000 4000 false',
    'task:r:noend 1000 9000 false',
    'task:s:cut 2000 8000 false',
    'task:s:kept 2000 3000 false',
    'call:live 1000 10000 true',
    'call:ok 1000 3000 false',
    'call:lost 1000 1000 false',
    'sub:on 1000 10000 true',
    'sub:back 5000 5000 false',
  ])
  expect(untimed).toBe(2)
})

test('a gap over 5 minutes starts a new block, newest first', () => {
  expect(buildBlocks([span('a', 0, 10), span('b', 310, 320)]).length).toBe(1)
  const two = buildBlocks([span('a', 0, 10), span('b', 311, 320)])
  expect(two.map(b => b.spans[0]!.row.id)).toEqual(['b', 'a'])
})

test('gaps count from the latest end so far', () => {
  const blocks = buildBlocks([span('long', 0, 1000), span('short', 10, 20), span('late', 900, 1100)])
  expect(blocks.length).toBe(1)
  expect([blocks[0]!.startMs, blocks[0]!.endMs]).toEqual([0, 1100000])
})

test('ran alone needs overlap, 30 s and a tenth of the block', () => {
  const alone = (...spans: Span[]) => buildBlocks(spans)[0]!.alone
  expect(alone(span('a', 0, 70), span('b', 10, 100))).toEqual({ name: 'b', ms: 30000, open: false })
  expect(alone(span('a', 0, 71), span('b', 10, 100))).toBeNull()
  expect(alone(span('a', 0, 950), span('b', 10, 1000))).toBeNull()
  expect(alone(span('a', 0, 10), span('b', 20, 100))).toBeNull()
  expect(alone(span('a', 0, 100, true), span('b', 5, 100, true))).toBeNull()
  expect(alone(span('a', 5, 5))).toBeNull()
})

test('tickStepS stays on the list at the edges', () => {
  expect(tickStepS(0, 40)).toBe(1)
  expect(tickStepS(60, 0)).toBe(28800)
  expect(tickStepS(240, 40)).toBe(60)
  expect(tickStepS(36000, 40)).toBe(7200)
})

test('textBar places the bar, keeps one character and stays inside cols', () => {
  const block = buildBlocks([span('a', 0, 100)])[0]!
  expect(textBar(span('x', 50, 100), block, 10)).toBe('     █████')
  expect(textBar(span('x', 100, 100), block, 10)).toBe('         █')
  expect(textBar(span('x', 0, 100), block, 0)).toBe('')
  const flat = buildBlocks([span('a', 5, 5)])[0]!
  expect(textBar(flat.spans[0]!, flat, 10)).toBe('█')
})

test('axisLine labels round steps that fit', () => {
  expect(axisLine(240, 40)).toBe('0         1m        2m        3m')
  expect(axisLine(0, 40)).toBe('0')
})

test('barSvg scales the bar and keeps a visible stub inside the width', () => {
  const block = buildBlocks([span('a', 0, 100)])[0]!
  expect(barSvg(span('x', 50, 100), block, 200, '#f00')).toContain('<rect x="100" y="1" width="100" height="8" rx="2" fill="#f00"/>')
  expect(barSvg(span('x', 100, 100), block, 200, '#f00')).toContain('<rect x="197" y="1" width="3"')
  const flat = buildBlocks([span('a', 5, 5)])[0]!
  expect(barSvg(flat.spans[0]!, flat, 200, '#f00')).toContain('<rect x="0" y="1" width="3"')
})

test('axisSvg places the same labels as the text axis', () => {
  const svg = axisSvg(240, 40, 280)
  expect(svg).toContain('<text x="70" y="11" font-size="11" fill="#888888">1m</text>')
  expect(svg).not.toContain('>4m<')
})

const turn = (id: string, fromS: number, toS: number, state = 'done'): Span => ({ ...span(id, fromS, toS), row: { ...row(id, state), source: 'main' } })

test('red means failed: finished turns are neutral and no agent wears the failure colour', () => {
  expect(spanColor(turn('t', 0, 1).row)).toBe(CLAUDE)
  expect(spanColor(turn('t', 0, 1, 'failed').row)).toBe('#dc2626')
  expect(spanColor(row('a', 'failed'))).toBe('#dc2626')
  for (let hue = 0; hue < 16; hue++) expect(spanColor({ ...row('a'), hue })).not.toBe('#dc2626')
})

test('claudeSummary counts overlap once and ignores agents', () => {
  expect(claudeSummary([span('a', 0, 100)])).toBe('')
  expect(claudeSummary([turn('fix it', 0, 65), span('a', 0, 500)])).toBe('Claude working 1:05')
  expect(claudeSummary([turn('one', 0, 60), turn('two', 30, 120), turn('three', 180, 200), span('a', 0, 900)]))
    .toBe('Claude working 2:20, between turns 1:00')
})

test('the lane holds every turn in one line, failures on top', () => {
  const spans = [turn('a', 0, 20), turn('bad', 40, 60, 'failed'), turn('c', 50, 80)]
  const block = buildBlocks([...spans, span('agent', 0, 100)])[0]!
  expect(laneCells(spans, block, 10)).toEqual([
    { text: '██', color: CLAUDE },
    { text: '  ', color: '' },
    { text: '██', color: '#dc2626' },
    { text: '██', color: CLAUDE },
  ])
  expect(laneCells(spans, block, 0)).toEqual([])
  const svg = laneSvg(spans, block, 200)
  expect(svg.match(/<rect /g)!.length).toBe(3)
  expect(svg.lastIndexOf('#dc2626')).toBeGreaterThan(svg.lastIndexOf(CLAUDE))
})

test('turnTitle drops spoken openers only', () => {
  expect(turnTitle("Okay, so it's called Pitwatch")).toBe("It's called Pitwatch")
  expect(turnTitle("No, I'm using the APK")).toBe("I'm using the APK")
  expect(turnTitle('Okay so fix it')).toBe('Fix it')
  expect(turnTitle('No tests fail')).toBe('No tests fail')
  expect(turnTitle('OK button is broken')).toBe('OK button is broken')
  expect(turnTitle('Okay, so')).toBe('Okay, so')
})

test('longWords reads as a length, not a clock time', () => {
  expect([longWords(45000), longWords(1035000), longWords(3900000)]).toEqual(['45s long', '17m long', '1h 5m long'])
})

test('nestSpans puts an agent under the turn it started in', () => {
  const got = nestSpans([span('late', 500, 600), turn('two', 100, 200), span('kid', 150, 400), turn('one', 0, 50), span('gap', 60, 70)])
  expect(got.map(n => `${n.span.row.id} ${n.child}`)).toEqual(['one false', 'gap false', 'two false', 'kid true', 'late false'])
})
