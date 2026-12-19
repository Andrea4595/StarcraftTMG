import { describe, expect, it } from 'vitest'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../data/scenario'
import { randomRoster } from '../autobattle/rosterGen'
import { pick, seededRng } from '../autobattle/rng'
import { decisionSeed, matchupGame, type Matchup } from '../autobattle/runner'
import { playGame, seeded, setAiParams, setDecisionRng, setEngineRng, type Game } from '../engine'
import { RACE_DATA } from './races'
import { tipPlans } from './tip'
import { tipReasons } from './tipReason'

const localize = (r: { ko?: string; en: string }) => r.ko ?? r.en

/** 추천 코멘트: 게임 내내 추천마다 이유가 한 줄 이상, 세 줄 이하로 나온다 */
describe('추천 코멘트', () => {
  it('추천마다 이유를 붙인다', async () => {
    const races = ['terran', 'zerg', 'protoss']
    for (const seed of [3, 7]) {
      const rng = seededRng(seed)
      const m: Matchup = {
        rosters: {
          A: randomRoster(RACE_DATA.find((r) => r.id === races[seed % 3])!, rng, { mineralCap: 800 }),
          B: randomRoster(RACE_DATA.find((r) => r.id === races[(seed + 1) % 3])!, rng, { mineralCap: 800 }),
        },
        missionId: pick(rng, MISSION_CARDS).id,
        deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
        scale: scaleForMineralCap(800),
        terrainSeed: seed,
      }
      const prevE = setEngineRng(seeded(seed))
      const prevD = setDecisionRng(decisionSeed(seed))
      setAiParams({ A: { look: 0 }, B: { look: 0 } })
      try {
        let g: Game = matchupGame(m)
        const kinds = new Set<string>()
        for (let i = 0; i < 220 && g.phase !== 'gameOver'; i++) {
          if (g.phase === 'movement' || g.phase === 'assault' || g.phase === 'combat')
            for (const p of tipPlans(g, g.turn)) {
              const rs = tipReasons(g, p, localize as never)
              kinds.add(p.kind)
              expect(rs.length).toBeGreaterThan(0)
              expect(rs.length).toBeLessThanOrEqual(3)
              for (const r of rs) expect(r.ko.length * r.en.length).toBeGreaterThan(0)
            }
          g = await playGame({}, g, 1)
        }
        expect(kinds.size).toBeGreaterThan(2)
      } finally {
        setEngineRng(prevE)
        setDecisionRng(prevD)
        setAiParams({})
      }
    }
  }, 300000)
})
