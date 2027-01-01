import { arch, BAD, crab, GOOD, hueOf, HUES, knot, mix } from './cards'

export type Activity = 'terminal' | 'edit' | 'read' | 'web' | 'think'
export type Mood = 'working' | 'done' | 'failed' | 'stopped'

export const SCENE_W = 48
export const SCENE_H = 60
export const SWARM_H = 72

const CELL = 2.6
const OUTLINE = '#2b1d16'
const EYE = '#2b1d16'
const REDUCED = '@media (prefers-reduced-motion: reduce){*{animation:none!important}}'
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
const MAX_SWARM_AGENTS = 60

const mod = (n: number, m: number) => ((n % m) + m) % m
const r1 = (n: number) => Math.round(n * 10) / 10

export function activityOf(line: string): Activity {
  if (line.startsWith('Running')) return 'terminal'
  if (line.startsWith('Editing ') || line.startsWith('Writing ')) return 'edit'
  if (line.startsWith('Reading ') || line.startsWith('Searching files')) return 'read'
  if (line.startsWith('Searching the web') || line.startsWith('Opening ')) return 'web'
  return 'think'
}

function outlinedRects(
  body: [number, number][],
  fillAt: (x: number, y: number) => string,
  eyes: [number, number][],
  ox: number,
  oy: number,
): string {
  const has = new Set(body.map(([x, y]) => `${x},${y}`))
  const ring = new Set<string>()
  for (const [x, y] of body) {
    for (const [ax, ay] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const k = `${ax},${ay}`
      if (!has.has(k)) ring.add(k)
    }
  }
  const rect = (x: number, y: number, c: string) =>
    `<rect x="${r1((x + 1) * CELL + ox)}" y="${r1((y + 1) * CELL + oy)}" width="${CELL}" height="${CELL}" fill="${c}"/>`
  const parts: string[] = []
  for (const k of ring) {
    const [x, y] = k.split(',').map(Number)
    parts.push(rect(x!, y!, OUTLINE))
  }
  for (const [x, y] of body) parts.push(rect(x, y, fillAt(x, y)))
  for (const [x, y] of eyes) parts.push(rect(x, y, EYE))
  return parts.join('')
}

function petBody(pet: 'crab' | 'arch' | 'knot', hue: number, frame: number): string {
  const ox = r1((SCENE_W - 18 * CELL) / 2)
  const base = hueOf(hue).color
  if (pet === 'crab') {
    const { body, eyes } = crab(frame)
    return outlinedRects(body, () => base, eyes, ox, 1)
  }
  if (pet === 'knot') {
    return outlinedRects(knot(frame), () => base, [], ox, -1)
  }
  const body = arch(frame)
  const top = Math.min(...body.map(([, y]) => y))
  const shade = (y: number) => (y - top <= 2 ? mix(base, '#ffffff', 0.45) : y - top <= 4 ? mix(base, '#ffffff', 0.2) : base)
  return outlinedRects(body, (_x, y) => shade(y), [], ox, -1)
}

function monitorShell(): string {
  return (
    '<rect x="8" y="38" width="32" height="18" fill="#7f9589"/>' +
    '<rect x="10" y="40" width="28" height="14" fill="#111111"/>' +
    '<rect x="21" y="56" width="6" height="2" fill="#7f9589"/>' +
    '<rect x="16" y="58" width="16" height="2" fill="#7f9589"/>'
  )
}

function workingScreen(activity: Activity): { css: string; body: string } {
  if (activity === 'terminal') {
    return {
      css: '.cur{animation:bl 1s steps(1) infinite}@keyframes bl{0%,49%{opacity:1}50%,100%{opacity:0}}',
      body:
        '<g class="scr-terminal">' +
        `<rect x="12" y="42" width="2" height="2" fill="${GOOD}"/>` +
        '<rect x="16" y="42" width="14" height="2" fill="#9ca3af"/>' +
        `<rect x="12" y="46" width="2" height="2" fill="${GOOD}"/>` +
        '<rect x="16" y="46" width="10" height="2" fill="#6b7280"/>' +
        `<rect x="12" y="50" width="2" height="2" fill="${GOOD}"/>` +
        `<rect class="cur" x="16" y="50" width="2" height="2" fill="${GOOD}"/>` +
        '</g>',
    }
  }
  if (activity === 'edit') {
    return {
      css:
        '.edg{transform-box:fill-box;transform-origin:left center;animation:grow 1.6s ease-in-out infinite}' +
        '@keyframes grow{0%{transform:scaleX(.1)}60%,100%{transform:scaleX(1)}}',
      body:
        '<g class="scr-edit">' +
        '<rect x="12" y="42" width="16" height="2" fill="#dc2626"/>' +
        '<rect x="12" y="46" width="22" height="2" fill="#16a34a" class="edg"/>' +
        '<rect x="12" y="50" width="12" height="2" fill="#6b7280"/>' +
        '</g>',
    }
  }
  if (activity === 'read') {
    return {
      css:
        '.hl{animation:rd 2s steps(1) infinite}' +
        '@keyframes rd{0%{transform:translateY(0)}33%{transform:translateY(3px)}66%{transform:translateY(6px)}}',
      body:
        '<g class="scr-read">' +
        '<rect x="13" y="41" width="22" height="12" fill="#f4f1ea"/>' +
        '<rect class="hl" x="14" y="42" width="20" height="3" fill="#eab308"/>' +
        '<rect x="15" y="43" width="16" height="1" fill="#6b7280"/>' +
        '<rect x="15" y="46" width="18" height="1" fill="#6b7280"/>' +
        '<rect x="15" y="49" width="14" height="1" fill="#6b7280"/>' +
        '</g>',
    }
  }
  if (activity === 'web') {
    return {
      css:
        '.wb1{animation:ld 1.8s steps(1) infinite}.wb2{animation:ld 1.8s steps(1) .45s infinite}.wb3{animation:ld 1.8s steps(1) .9s infinite}' +
        '@keyframes ld{0%,20%{opacity:.15}21%,100%{opacity:1}}',
      body:
        '<g class="scr-web">' +
        '<rect x="11" y="41" width="26" height="12" fill="#f4f1ea"/>' +
        '<rect x="11" y="41" width="26" height="3" fill="#2563eb"/>' +
        '<rect class="wb1" x="13" y="46" width="10" height="5" fill="#93c5fd"/>' +
        '<rect class="wb2" x="25" y="46" width="10" height="2" fill="#9ca3af"/>' +
        '<rect class="wb3" x="25" y="49" width="10" height="2" fill="#9ca3af"/>' +
        '</g>',
    }
  }
  return {
    css:
      '.d0,.d1,.d2{animation:th 1.2s ease-in-out infinite}.d1{animation-delay:.2s}.d2{animation-delay:.4s}' +
      '@keyframes th{0%,100%{opacity:.25}50%{opacity:1}}',
    body:
      '<g class="scr-think">' +
      '<rect class="d0" x="17" y="46" width="3" height="3" fill="#e5e7eb"/>' +
      '<rect class="d1" x="23" y="46" width="3" height="3" fill="#e5e7eb"/>' +
      '<rect class="d2" x="29" y="46" width="3" height="3" fill="#e5e7eb"/>' +
      '</g>',
  }
}

const sceneCache = new Map<string, string>()

export function sceneSvg(o: {
  pet: 'crab' | 'arch' | 'knot'
  hue: number
  mood: Mood
  activity: Activity
  seat: number
}): string {
  const h = mod(o.hue, HUES.length)
  const s = mod(o.seat, 5)
  const key = `${o.pet}|${h}|${o.mood}|${o.mood === 'working' ? o.activity : ''}|${s}`
  const hit = sceneCache.get(key)
  if (hit) return hit

  let css = REDUCED
  let petMarkup = ''
  let scrMarkup = ''

  if (o.mood === 'working') {
    const delay = -(s * 0.18).toFixed(2)
    css +=
      `.p0{animation:f0 .9s steps(1) infinite;animation-delay:${delay}s}` +
      `.p1{animation:f1 .9s steps(1) infinite;animation-delay:${delay}s}` +
      '@keyframes f0{0%,49%{opacity:1}50%,100%{opacity:0}}' +
      '@keyframes f1{0%,49%{opacity:0}50%,100%{opacity:1}}'
    petMarkup =
      `<g class="p0">${petBody(o.pet, h, 0)}</g>` +
      `<g class="p1" opacity="0">${petBody(o.pet, h, 1)}</g>`
    if (o.pet === 'crab') {
      css +=
        `.p2{animation:bk 3.6s steps(1) infinite;animation-delay:${delay}s}` +
        '@keyframes bk{0%,91%{opacity:0}92%,97%{opacity:1}98%,100%{opacity:0}}'
      petMarkup += `<g class="p2" opacity="0">${petBody('crab', h, 2)}</g>`
    }
    const scr = workingScreen(o.activity)
    css += scr.css
    scrMarkup = scr.body
  } else if (o.mood === 'done') {
    css +=
      '.hop{animation:hop .45s ease-in-out;animation-iteration-count:2}' +
      '@keyframes hop{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}'
    const frame = o.pet === 'crab' ? 3 : 0
    petMarkup = `<g class="hop">${petBody(o.pet, h, frame)}</g>`
    scrMarkup =
      '<g class="scr-done">' +
      `<rect x="18" y="47" width="2" height="2" fill="${GOOD}"/>` +
      `<rect x="20" y="49" width="2" height="2" fill="${GOOD}"/>` +
      `<rect x="22" y="47" width="2" height="2" fill="${GOOD}"/>` +
      `<rect x="24" y="45" width="2" height="2" fill="${GOOD}"/>` +
      `<rect x="26" y="43" width="2" height="2" fill="${GOOD}"/>` +
      `<rect x="28" y="41" width="2" height="2" fill="${GOOD}"/>` +
      '</g>'
  } else if (o.mood === 'failed') {
    css +=
      '.flk{animation:flk .35s steps(1) 3 forwards}' +
      '@keyframes flk{0%{opacity:0}50%,100%{opacity:1}}'
    petMarkup = `<g transform="translate(0,2)">${petBody(o.pet, h, 0)}</g>`
    scrMarkup =
      '<g class="scr-failed flk">' +
      `<rect x="19" y="43" width="2" height="2" fill="${BAD}"/>` +
      `<rect x="21" y="45" width="2" height="2" fill="${BAD}"/>` +
      `<rect x="23" y="47" width="2" height="2" fill="${BAD}"/>` +
      `<rect x="25" y="49" width="2" height="2" fill="${BAD}"/>` +
      `<rect x="27" y="51" width="2" height="2" fill="${BAD}"/>` +
      `<rect x="27" y="43" width="2" height="2" fill="${BAD}"/>` +
      `<rect x="25" y="45" width="2" height="2" fill="${BAD}"/>` +
      `<rect x="21" y="49" width="2" height="2" fill="${BAD}"/>` +
      `<rect x="19" y="51" width="2" height="2" fill="${BAD}"/>` +
      '</g>'
  } else {
    css += '.off{animation:off 1.2s ease-out forwards}@keyframes off{from{opacity:.35}to{opacity:0}}'
    petMarkup = `<g>${petBody(o.pet, h, 0)}</g>`
    scrMarkup =
      '<g class="scr-stopped">' +
      '<rect class="off" x="10" y="40" width="28" height="14" fill="#9ca3af"/>' +
      '</g>'
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SCENE_W}" height="${SCENE_H}" viewBox="0 0 ${SCENE_W} ${SCENE_H}" shape-rendering="crispEdges">` +
    `<style>${css}</style>` +
    petMarkup +
    monitorShell() +
    scrMarkup +
    '</svg>'

  sceneCache.set(key, svg)
  return svg
}

export function swarmSvg(o: { done: number; total: number; failed: number; width: number }): string {
  const width = Math.max(80, Math.round(o.width))
  const total = Math.max(0, Math.floor(o.total))
  const done = Math.max(0, Math.min(total, Math.floor(o.done)))
  const failed = Math.max(0, Math.min(total, Math.floor(o.failed)))
  const allDone = total > 0 && done >= total
  const goodEnd = Math.max(0, done - failed)
  const failEnd = goodEnd + Math.min(failed, done)

  const sw = 64
  const sh = 44
  const cx = width / 2
  const cy = SWARM_H / 2
  const sx = Math.round(cx - sw / 2)
  const sy = Math.round(cy - sh / 2)

  const screenFill = allDone ? (failed > 0 ? BAD : GOOD) : '#111111'
  const screenCls = allDone ? ' class="all-done"' : ''
  const css =
    REDUCED +
    (allDone
      ? ''
      : '.ag-bob{animation:bob 1.8s ease-in-out infinite}@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}')

  const n = Math.min(total, MAX_SWARM_AGENTS)
  const rxMin = sw / 2 + 8
  const rxMax = Math.max(rxMin, width / 2 - 6)
  const ryMin = sh / 2 + 4
  const ryMax = SWARM_H / 2 - 6

  const squares: string[] = []
  for (let i = 0; i < n; i++) {
    const t = n <= 1 ? 0 : i / (n - 1)
    const angle = i * GOLDEN_ANGLE
    const rx = rxMin + (rxMax - rxMin) * Math.sqrt(t)
    const ry = ryMin + (ryMax - ryMin) * (i % 3) / 2
    const x = Math.max(1, Math.min(width - 6, Math.round(cx + Math.cos(angle) * rx - 2.5)))
    const y = Math.max(1, Math.min(SWARM_H - 6, Math.round(cy + Math.sin(angle) * ry - 2.5)))
    const fill = i < goodEnd ? GOOD : i < failEnd ? BAD : '#d97757'
    const anim = !allDone && i >= failEnd ? ` ag-bob" style="animation-delay:-${((i * 0.23) % 1.8).toFixed(2)}s` : ''
    squares.push(`<rect class="ag${anim}" x="${x}" y="${y}" width="5" height="5" fill="${fill}"/>`)
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${SWARM_H}" viewBox="0 0 ${width} ${SWARM_H}" shape-rendering="crispEdges">` +
    `<style>${css}</style>` +
    squares.join('') +
    `<rect x="${sx - 2}" y="${sy - 2}" width="${sw + 4}" height="${sh + 4}" fill="#7f9589"/>` +
    `<rect${screenCls} x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="${screenFill}"/>` +
    `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-family="monospace" font-size="16" fill="#ffffff">${done}/${total}</text>` +
    '</svg>'
  )
}
