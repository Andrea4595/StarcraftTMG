import { describe, expect, it } from 'vitest'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../data/scenario'
import { randomRoster } from '../autobattle/rosterGen'
import { pick, seededRng } from '../autobattle/rng'
import { decisionSeed, matchupGame, type Matchup } from '../autobattle/runner'
import { aiThink, decisionRng, planToWire, playGame, seeded, setAiParams, setDecisionRng, setEngineRng, thoughtFromWire, thoughtToWire, type FlowHooks, type Game } from '../engine'
import { RACE_DATA } from './races'

/**
 * 자동 상대 판단을 Web Worker에서 계산할 때와 같은 길: 판을 복사(structuredClone)해 계산하고,
 * 함수를 뺀 판단을 다시 복사해 원래 판의 선택지로 되돌린다. 화면에서 바로 계산한 것과 같은 수여야 한다.
 */
const race = (id: string) => RACE_DATA.find((r) => r.id === id)!

async function viaWire(game: Game, side: Game['turn'], focus: string | undefined, counter: { n: number }) {
  const seed = Math.floor(decisionRng() * 4294967296)
  const prev = setDecisionRng(seeded(seed))
  try {
    const local = await aiThink(game, side, focus)
    setDecisionRng(seeded(seed))
    const sent = structuredClone(game)
    const far = structuredClone(thoughtToWire(await aiThink(sent, side, focus)))
    const back = thoughtFromWire(game, far)
    expect(planToWire(back.picked)).toEqual(planToWire(local.picked))
    expect(back.options.length).toBe(local.options.length)
    if (back.picked.kind === 'ability') expect(typeof back.picked.option.apply).toBe('function')
    counter.n++
    return back
  } finally {
    setDecisionRng(prev)
  }
}

describe('AI 판단 Web Worker 주고받기', () => {
  for (const [a, b, seed] of [['terran', 'zerg', 3], ['protoss', 'terran', 4], ['zerg', 'protoss', 6]] as const) {
    it(`${a} vs ${b}: 복사본에서 계산한 판단이 같은 수로 돌아온다`, async () => {
      const rng = seededRng(seed)
      const m: Matchup = {
        rosters: { A: randomRoster(race(a), rng, { mineralCap: 800 }), B: randomRoster(race(b), rng, { mineralCap: 800 }) },
        missionId: pick(rng, MISSION_CARDS).id,
        deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
        scale: scaleForMineralCap(800),
        terrainSeed: seed,
      }
      const prevE = setEngineRng(seeded(seed))
      const prevD = setDecisionRng(decisionSeed(seed))
      setAiParams({ A: { look: 0 }, B: { look: 0 } })
      try {
        const counter = { n: 0 }
        const h: FlowHooks = { think: (g, side, focus) => viaWire(g, side, focus, counter) }
        const end = await playGame(h, matchupGame(m))
        expect(end.phase).toBe('gameOver')
        expect(counter.n).toBeGreaterThan(20)
      } finally {
        setEngineRng(prevE)
        setDecisionRng(prevD)
        setAiParams({})
      }
    }, 240000)
  }
})
