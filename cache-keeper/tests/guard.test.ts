import { describe, expect, mock, test, tier } from 'claude-code/testing'

tier('user')

const HOUR = 60 * 60 * 1000

describe('cold-send guard', () => {
  for (const kind of ['composer', 'sdk'] as const) {
    test(`asks before a cold send from ${kind}`, async ($, on) => {
      const clock = mock.clock(on, { now: 1_000_000 })
      const asked: string[] = []
      on('tool.call', ($, e) => {
        asked.push(e.tool)
        const q = ((e as any).questions ?? (e as any).args?.questions)[0].question
        return { result: { questions: [], answers: { [q]: 'Cancel' } } } as never
      })
      on('turn.step', async function* ($, e) {
        return {
          turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], stopReason: 'end_turn',
          usage: { input_tokens: 2, output_tokens: 1, cache_read_input_tokens: 200000, cache_creation_input_tokens: 500, model: 'claude-fable-5-1' },
        }
      })
      on('prompt.submit', ($, e) => ({ text: e.text }))
      on('ui.toast', () => ({ value: undefined }))

      for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'claude-fable-5-1', messageCount: 1 })) void _
      await clock.advance(3 * HOUR)
      const r = await $.prompt.submit({ text: 'hi', wait: false, origin: { kind } })

      expect(asked).toEqual(['AskUserQuestion'])
      expect(r.drop).toMatch(/Cancelled by cache-keeper/)
    })
  }
})
