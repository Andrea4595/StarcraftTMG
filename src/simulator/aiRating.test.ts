import { describe, expect, it } from 'vitest'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../data/scenario'
import { randomRoster } from '../autobattle/rosterGen'
import { seededRng } from '../autobattle/rng'
import { matchupGame } from '../autobattle/runner'
import { aiOptions } from '../engine'
import { RACE_DATA } from './races'
import { AI_RATING_TAG, RATING_CONTEXT_MAX, ratingDoc, topOptions } from './aiRating'
import { tipPlans } from './tip'

/** AI 평가: 판 상황·고른 수·후보가 JSON으로 다시 읽히고, 카드는 id만 남는다 */
describe('AI 평가', () => {
  const rng = seededRng(5)
  const g = matchupGame({
    rosters: {
      A: randomRoster(RACE_DATA.find((r) => r.id === 'terran')!, rng, { mineralCap: 800 }),
      B: randomRoster(RACE_DATA.find((r) => r.id === 'zerg')!, rng, { mineralCap: 800 }),
    },
    missionId: MISSION_CARDS[0].id,
    deploymentId: BATTLEFIELD_CARDS[0].id,
    scale: scaleForMineralCap(800),
    terrainSeed: 5,
  })
  it('추천 평가를 문서로 만든다', () => {
    const side = g.turn
    const opts = aiOptions(g, side)
    const plans = tipPlans(g, side, opts)
    const d = ratingDoc({ kind: 'tip', vote: 'down', comment: '  마커로 가야지  ', game: g, side, plan: plans[0] ?? null, plans, options: topOptions(opts), shown: { text: '추천', why: ['이유'] } })
    expect(d.text).toBe(`${AI_RATING_TAG} 👎 추천] 마커로 가야지`)
    expect(d.context.length).toBeLessThanOrEqual(RATING_CONTEXT_MAX)
    const c = JSON.parse(d.context)
    expect(c.kind).toBe('ai-rating')
    expect(c.rating).toMatchObject({ kind: 'tip', vote: 'down', comment: '마커로 가야지', side })
    expect(c.options.length).toBeLessThanOrEqual(8)
    expect(typeof c.game.units[0].card).toBe('string')
    expect(c.game.round).toBe(g.round)
  })
  it('코멘트 없이 👍만도 된다', () => {
    const d = ratingDoc({ kind: 'ai', vote: 'up', comment: '', game: g, side: 'B', plan: { kind: 'pass' } })
    expect(d.text).toBe(`${AI_RATING_TAG} 👍 AI]`)
    expect(JSON.parse(d.context).plan).toEqual({ kind: 'pass' })
  })
})
