import { describe, expect, it } from 'vitest'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../data/scenario'
import { randomRoster } from '../autobattle/rosterGen'
import { pick, seededRng } from '../autobattle/rng'
import { decisionSeed, matchupGame, type Matchup } from '../autobattle/runner'
import { playGame, seeded, setAiParams, setDecisionRng, setEngineRng, type ChoiceEntry } from '../engine'
import { RACE_DATA } from './races'
import { buildReplay } from './replay'
import { diff, packReplay, patch, unpackReplay } from './replayPack'

describe('굳힌 다시 보기', () => {
  it('조각 넣기·지우기·줄이기', () => {
    const a = { x: 1, y: [1, 2, 3], z: { q: 1 }, w: 'k' }
    const b = { x: 2, y: [1, 5], z: { q: 1, r: [1] }, v: null }
    const got = patch(a, diff(a, b))
    expect(got).toEqual(b)
    expect(a).toEqual({ x: 1, y: [1, 2, 3], z: { q: 1 }, w: 'k' })
  })
  it('한 판을 굳혔다 풀면 단계마다 판이 같다', async () => {
    const rng = seededRng(33)
    const m: Matchup = {
      rosters: { A: randomRoster(RACE_DATA.find((r) => r.id === 'protoss')!, rng, { mineralCap: 1000 }), B: randomRoster(RACE_DATA.find((r) => r.id === 'zerg')!, rng, { mineralCap: 1000 }) },
      missionId: pick(rng, MISSION_CARDS).id,
      deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
      scale: scaleForMineralCap(1000),
      terrainSeed: 12,
    }
    const seed = 33
    const prevE = setEngineRng(seeded(seed))
    const prevD = setDecisionRng(decisionSeed(seed))
    setAiParams({ A: { look: 0 }, B: { look: 0 } })
    const entries: ChoiceEntry[] = []
    await playGame({ onChoice: (e) => entries.push(e) }, matchupGame(m), 4000)
    const rp = await buildReplay(matchupGame(m), seed, entries)
    setEngineRng(prevE)
    setDecisionRng(prevD)
    setAiParams({})
    const packed = JSON.parse(JSON.stringify(packReplay(rp)))
    const back = unpackReplay(packed)
    expect(back.frames.length).toBe(rp.frames.length)
    rp.frames.forEach((f, k) => expect(JSON.parse(JSON.stringify(back.frames[k].game))).toEqual(JSON.parse(JSON.stringify(f.game))))
    const size = JSON.stringify(packed).length
    console.log('frames', rp.frames.length, 'g0', JSON.stringify(packed.g0).length, 'total', size)
    expect(size).toBeLessThan(3_000_000)
  }, 180000)
})
