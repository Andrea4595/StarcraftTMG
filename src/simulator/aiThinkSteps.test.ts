import { describe, expect, it } from 'vitest'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../data/scenario'
import { randomRoster } from '../autobattle/rosterGen'
import { pick, seededRng } from '../autobattle/rng'
import { decisionSeed, matchupGame, type Matchup } from '../autobattle/runner'
import { aiThink, playGame, seeded, setAiParams, setAiThinkListener, setDecisionRng, setEngineRng, type AiThinkStep } from '../engine'
import { RACE_DATA } from './races'

const race = (id: string) => RACE_DATA.find((r) => r.id === id)!

/** '생각 중' 표시: aiThink가 알리는 단계 (후보 만들기 → 유력한 수 → 돌려 보기 → 결정). 한 수 앞 보기 안쪽 판단은 알리지 않는다 */
describe('AI 생각 단계 알림', () => {
  it('후보를 돌려 본 결과까지 차례대로 알린다', async () => {
    const rng = seededRng(5)
    const m: Matchup = {
      rosters: { A: randomRoster(race('terran'), rng, { mineralCap: 800 }), B: randomRoster(race('zerg'), rng, { mineralCap: 800 }) },
      missionId: pick(rng, MISSION_CARDS).id,
      deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
      scale: scaleForMineralCap(800),
      terrainSeed: 5,
    }
    const prevE = setEngineRng(seeded(5))
    const prevD = setDecisionRng(decisionSeed(5))
    setAiParams({})
    const steps: AiThinkStep[] = []
    let prevL: ReturnType<typeof setAiThinkListener> = null
    const STOP = new Error('stop')
    try {
      // 이동 단계의 첫 판단 하나만 듣는다 (그 앞의 굴림 대결·선공 정하기는 지나간다)
      await playGame(
        {
          think: async (g, side, focus) => {
            if (g.phase !== 'movement' || focus) return null
            prevL = setAiThinkListener((s) => steps.push(s))
            try {
              await aiThink(g, side)
            } finally {
              setAiThinkListener(prevL)
            }
            throw STOP
          },
        },
        matchupGame(m),
      ).catch((e) => {
        if (e !== STOP) throw e
      })
      const kinds = steps.map((s) => s.t)
      expect(kinds[0]).toBe('plan')
      expect(kinds[1]).toBe('options')
      expect(kinds.at(-1)).toBe('done')
      const tries = steps.filter((s) => s.t === 'try')
      expect(tries.length).toBeGreaterThanOrEqual(2)
      expect(steps.filter((s) => s.t === 'scored').length).toBe(tries.length)
      // 한 수 앞 보기 안에서 돈 판단(상대 대응 포함)은 섞이지 않는다
      expect(kinds.filter((k) => k === 'plan').length).toBe(1)
      // 워커로 보낼 수 있다 (함수 없음)
      expect(() => structuredClone(steps)).not.toThrow()
    } finally {
      setEngineRng(prevE)
      setDecisionRng(prevD)
    }
  }, 120000)
})
