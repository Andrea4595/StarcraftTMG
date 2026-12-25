import { afterEach, describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { hydralisk } from '../data/zerg/units/hydralisk'
import { MISSION_CARDS } from '../data/scenario'
import { aiOptions, aiThink, newGame, type Game } from '.'
import { aiParam, setAiParams, setPlanOverlay } from './aiParams'
import { roundPlanCandidates } from './roundPlan'
import { roundPlanOf } from './flow'

// 사용자 2026-12-25: AI가 라운드마다 계획(마커 지키기·몰아치기·핵심 적 잡기)을 세우고 그에 맞춰 움직인다
const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const place = (g: Game, uid: string, x: number, y: number): Game => ({ ...g, units: g.units.map((u) => (u.uid === uid ? { ...u, onField: true, models: u.models.map((m, i) => ({ ...m, x: x + (i % 3) * 1.1, y: y + Math.floor(i / 3) * 1.1 })) } : u)) })
function setup(): Game {
  let g = newGame(
    { board: { w: 54, h: 36 }, markers: [{ n: 1, x: 27, y: 18 }], mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } },
    [{ side: 'A', card: marine, models: 4 }, { side: 'B', card: zergling, models: 6 }, { side: 'B', card: hydralisk, models: 2 }],
  )
  g = place(g, 'A-Marine', 20, 18)
  g = place(g, 'B-Zergling', 34, 18)
  g = place(g, 'B-Hydralisk', 28, 24)
  return { ...g, phase: 'assault', turn: 'A', roundAsked: g.round }
}
afterEach(() => setAiParams({}))

describe('라운드 계획', () => {
  it('후보: 그대로·마커 지키기·몰아치기 + 위협 큰 적 둘', () => {
    const ids = roundPlanCandidates(setup(), 'A').map((p) => p.id)
    expect(ids.slice(0, 3)).toEqual(['base', 'hold', 'push'])
    expect(ids.filter((x) => x.startsWith('focus:')).sort()).toEqual(['focus:B-Hydralisk', 'focus:B-Zergling'])
  })

  it('계획 배율은 그 쪽 손잡이에만 곱해진다', () => {
    setPlanOverlay('A', { id: 'hold', mult: { marker: 1.8 } })
    expect(aiParam('A', 'marker')).toBeCloseTo(1.8)
    expect(aiParam('B', 'marker')).toBe(1)
  })

  it('핵심 적 잡기: 그 적을 쏘는 가중치가 커진다', () => {
    const g = setup()
    const shot = (uid: string) => Math.max(0, ...aiOptions(g, 'A').filter((o) => o.plan.kind === 'shoot' && o.plan.target === uid).map((o) => o.weight))
    const before = shot('B-Hydralisk')
    expect(before).toBeGreaterThan(0)
    setPlanOverlay('A', { id: 'focus:B-Hydralisk', mult: {}, focus: 'B-Hydralisk' })
    expect(shot('B-Hydralisk')).toBeCloseTo(before * 2)
  })

  it('켜면 진짜 판단 앞에 라운드 계획을 하나 골라 둔다 (끄면 안 고른다)', async () => {
    const g = setup()
    setAiParams({ A: { look: 0, roundPlan: 1 } })
    await aiThink(g, 'A')
    const p = roundPlanOf(g, 'A')
    expect(p).toBeDefined()
    expect(roundPlanCandidates(g, 'A').map((x) => x.id)).toContain(p!.id)
    setAiParams({ B: { look: 0 } })
    await aiThink(g, 'B')
    expect(roundPlanOf(g, 'B')).toBeUndefined()
  }, 60000)
})
