import type { MainTurn } from '../types'

type UsageCounts = {
  input_tokens?: number | null
  output_tokens?: number | null
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
}

const MAX_TURNS = 200

function countOf(v: number | null | undefined): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0
}

function sumUsage(usage: UsageCounts | null): number {
  if (!usage) return 0
  return (
    countOf(usage.input_tokens) +
    countOf(usage.output_tokens) +
    countOf(usage.cache_read_input_tokens) +
    countOf(usage.cache_creation_input_tokens)
  )
}

export function turnLabel(text: string): string {
  const clean = text.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
  if (!clean) return 'continued turn'
  return clean.length > 300 ? `${clean.slice(0, 299)}…` : clean
}

export function startTurn(list: MainTurn[], turnId: string, text: string, nowMs: number): MainTurn[] {
  if (list.some(t => t.turnId === turnId)) return list
  const next: MainTurn[] = [
    ...list,
    {
      turnId,
      prompt: turnLabel(text),
      model: '',
      tokens: 0,
      startedAtMs: nowMs,
      endedAtMs: 0,
      status: 'running',
    },
  ]
  return next.length > MAX_TURNS ? next.slice(-MAX_TURNS) : next
}

export function stepTurn(
  list: MainTurn[],
  turnId: string,
  model: string,
  usage: UsageCounts | null,
  nowMs: number,
): MainTurn[] {
  let next = list
  let idx = next.findIndex(t => t.turnId === turnId)
  if (idx === -1) {
    next = startTurn(next, turnId, '', nowMs)
    idx = next.findIndex(t => t.turnId === turnId)
  }
  const prev = next[idx]!
  const added = sumUsage(usage)
  const nextModel = model || prev.model
  const nextTokens = prev.tokens + added
  if (nextModel === prev.model && nextTokens === prev.tokens && next === list) return list
  const copy = next.slice()
  copy[idx] = { ...prev, model: nextModel, tokens: nextTokens }
  return copy
}

export function completeTurn(
  list: MainTurn[],
  turnId: string,
  failed: boolean,
  usage: UsageCounts | null,
  nowMs: number,
): MainTurn[] {
  const idx = list.findIndex(t => t.turnId === turnId)
  if (idx === -1) return list
  const prev = list[idx]!
  if (prev.status !== 'running') return list
  const total = sumUsage(usage)
  const copy = list.slice()
  copy[idx] = {
    ...prev,
    status: failed ? 'failed' : 'done',
    endedAtMs: nowMs,
    tokens: total > 0 ? total : prev.tokens,
  }
  return copy
}
