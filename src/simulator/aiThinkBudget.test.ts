import { describe, expect, it } from 'vitest'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../data/scenario'
import { randomRoster } from '../autobattle/rosterGen'
import { pick, seededRng } from '../autobattle/rng'
import { decisionSeed, matchupGame, type Matchup } from '../autobattle/runner'
import { aiThink, planToWire, playGame, seeded, setAiThinkListener, setDecisionRng, setEngineRng, type AiThinkStep, type FlowHooks } from '../engine'
import { RACE_DATA } from './races'

/**
 * 화면(워커)의 판단 시간 한도: 오래 걸리면 화면에서 다시 계산하지 않고(창이 멈춘다) 한 수 앞 보기를 줄인다.
 * 0이면 한 수 앞 보기 없이 가중치 추첨 그대로, 아주 짧으면 후보 둘까지만 돌려 본다.
 */
const race = (id: string) => RACE_DATA.find((r) => r.id === id)!

describe('AI 판단 시간 한도', () => {
  it('한도 0은 한 수 앞 보기 없이, 짧은 한도는 후보 둘까지만 돌려 본다', async () => {
    const seed = 5
    const rng = seededRng(seed)
    const m: Matchup = {
      rosters: { A: randomRoster(race('terran'), rng, { mineralCap: 800 }), B: randomRoster(race('zerg'), rng, { mineralCap: 800 }) },
      missionId: pick(rng, MISSION_CARDS).id,
      deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
      scale: scaleForMineralCap(800),
      terrainSeed: seed,
    }
    const prevE = setEngineRng(seeded(seed))
    const prevD = setDecisionRng(decisionSeed(seed))
    let thinks = 0
    let tried = 0
    let maxTries = 0
    try {
      const h: FlowHooks = {
        think: async (g, side, focus) => {
          thinks++
          const quick = await aiThink(g, side, focus, 0)
          expect(planToWire(quick.picked)).toEqual(planToWire(quick.sampled))
          // 짧은 한도: 'try' 단계 (돌려 본 후보) 수를 센다
          if (!focus && (g.phase === 'movement' || g.phase === 'assault') && tried < 6) {
            let n = 0
            setAiThinkListener((s: AiThinkStep) => {
              if (s.t === 'try') n++
            })
            try {
              await aiThink(g, side, focus, 1)
            } finally {
              setAiThinkListener(null)
            }
            if (n > 0) tried++
            maxTries = Math.max(maxTries, n)
          }
          return quick
        },
      }
      const end = await playGame(h, matchupGame(m))
      expect(end.phase).toBe('gameOver')
    } finally {
      setEngineRng(prevE)
      setDecisionRng(prevD)
    }
    expect(thinks).toBeGreaterThan(20)
    expect(tried).toBeGreaterThan(0)
    expect(maxTries).toBeLessThanOrEqual(2)
  }, 240000)
})
