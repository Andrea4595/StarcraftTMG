import { describe, expect, it } from 'vitest'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../data/scenario'
import { randomRoster } from '../autobattle/rosterGen'
import { pick, seededRng } from '../autobattle/rng'
import { decisionSeed, matchupGame, type Matchup } from '../autobattle/runner'
import { aiActivation, playGame, seeded, setAiParams, setDecisionRng, setEngineRng, type ChoiceEntry, type Game } from '../engine'
import { RACE_DATA } from './races'
import { planUnit, tipPlans } from './tip'

/** '추천대로 두기': 추천한 첫 수가 그대로 명령이 되어 실행된다 */
describe('추천대로 두기', () => {
  it('추천한 유닛이 그 수대로 활성화한다', async () => {
    const rng = seededRng(5)
    const m: Matchup = {
      rosters: { A: randomRoster(RACE_DATA.find((r) => r.id === 'terran')!, rng, { mineralCap: 800 }), B: randomRoster(RACE_DATA.find((r) => r.id === 'zerg')!, rng, { mineralCap: 800 }) },
      missionId: pick(rng, MISSION_CARDS).id,
      deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
      scale: scaleForMineralCap(800),
      terrainSeed: 9,
    }
    const prevE = setEngineRng(seeded(5))
    const prevD = setDecisionRng(decisionSeed(5))
    setAiParams({ A: { look: 0 }, B: { look: 0 } })
    try {
      // 처음 활성화 차례까지 진행
      let g: Game = matchupGame(m)
      for (let i = 0; i < 40 && g.phase !== 'movement'; i++) g = await playGame({}, g, 1)
      expect(g.phase).toBe('movement')
      // 추천 목록에서 가장 덜 좋은 것(첫 번째가 아닌 것)을 골라 AI 스스로는 고르지 않았을 수도 있는 수를 시킨다
      const plans = tipPlans(g, g.turn)
      expect(plans.length).toBeGreaterThan(0)
      const plan = plans[plans.length - 1]
      const entries: ChoiceEntry[] = []
      const next = await aiActivation({ onChoice: (e) => entries.push(e) }, g, g.turn, plan)
      const first = entries.find((e) => 'c' in e)
      expect(first && 'c' in first ? first.c.t : null).toBe(plan.kind)
      expect(first && 'c' in first && 'unit' in first.c ? first.c.unit : null).toBe(planUnit(plan))
      expect(next.actSeq ?? 0).toBeGreaterThan(g.actSeq ?? 0)
    } finally {
      setEngineRng(prevE)
      setDecisionRng(prevD)
      setAiParams({})
    }
  }, 120000)
})
