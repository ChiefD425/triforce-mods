import { expect, test } from 'claude-code/testing'
import { arch, archGlyph, mix } from './cards'

test('mix blends two colours', () => {
  expect(mix('#000000', '#ffffff', 0)).toBe('#000000')
  expect(mix('#000000', '#ffffff', 1)).toBe('#ffffff')
  expect(mix('#2563eb', '#ffffff', 0.5)).toBe('#92b1f5')
})

test('the arch rests on even frames and floats on odd ones', () => {
  const rest = arch(0)
  const float = arch(1)
  expect(rest.length).toBe(float.length)
  expect(Math.min(...rest.map(([, y]) => y))).toBe(2)
  expect(Math.min(...float.map(([, y]) => y))).toBe(1)
  // Open underneath: the middle of the bottom row is empty.
  expect(rest.some(([x, y]) => x === 7 && y === 11)).toBe(false)
  expect(rest.some(([x, y]) => x === 1 && y === 11)).toBe(true)
})

test('archGlyph has two lines per frame', () => {
  expect(archGlyph(0).length).toBe(2)
  expect(archGlyph(1)).not.toEqual(archGlyph(0))
})
