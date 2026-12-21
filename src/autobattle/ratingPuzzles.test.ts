import { describe, expect, it } from 'vitest'
import '../engine'
import { hydrateSnapshot, ratingPuzzle, samePlan, type RatingPuzzleFile } from './ratingPuzzles'
import type { AiPlan } from '../engine'

const files = Object.values(import.meta.glob('../../scripts/bench/rating-puzzles/*.json', { eager: true, import: 'default' })) as RatingPuzzleFile[]

describe('평가 퍼즐', () => {
  it('모든 평가 퍼즐 판을 되살린다', () => {
    expect(files.length).toBeGreaterThan(0)
    for (const f of files) {
      const g = hydrateSnapshot(f.game)
      expect(g.units.every((u) => typeof u.card === 'object')).toBe(true)
      expect(ratingPuzzle(f).side).toBe(f.side)
    }
  })

  it('평가한 수와 같은 수를 알아본다 (👎 수를 다시 고르면 틀림)', () => {
    const f = files.find((x) => x.plan.kind === 'ability')!
    const g = hydrateSnapshot(f.game)
    const o = f.plan.option as { id: string; card: string }
    const same = { kind: 'ability', option: { unit: o.card, ability: { id: o.id.split(':')[1] } } } as unknown as AiPlan
    const other = { kind: 'ability', option: { unit: o.card, ability: { id: 'Something Else' } } } as unknown as AiPlan
    expect(samePlan(same, f.plan, g)).toBe(true)
    expect(samePlan(other, f.plan, g)).toBe(false)
    expect(ratingPuzzle(f).ok(same, g)).toBe(f.vote === 'up')
  })
})
