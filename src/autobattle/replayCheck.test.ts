import { describe, expect, it } from 'vitest'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../data/scenario'
import { RACE_DATA } from '../simulator/races'
import { randomRoster } from './rosterGen'
import { pick, seededRng } from './rng'
import { checkReplay } from './replayCheck'
import type { Matchup } from './runner'

/**
 * 멀티 플레이·리플레이의 바탕: 같은 처음 상태 + 같은 시드 + 같은 선택 기록이면 같은 판.
 * 이 검사가 깨지면 엔진 어딘가가 engineRng·decisionRng 말고 다른 무작위(Math.random, 모듈 전역 번호 등)를 쓴다.
 * 더 많은 판: scripts/replay-check.ts
 */
function matchup(seed: number, a: string, b: string): Matchup {
  const rng = seededRng(seed)
  return {
    rosters: { A: randomRoster(RACE_DATA.find((r) => r.id === a)!, rng, { mineralCap: 1000 }), B: randomRoster(RACE_DATA.find((r) => r.id === b)!, rng, { mineralCap: 1000 }) },
    missionId: pick(rng, MISSION_CARDS).id,
    deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
    scale: scaleForMineralCap(1000),
    terrainSeed: Math.floor(rng() * 2 ** 31),
  }
}

describe('선택 기록으로 같은 판 재현', () => {
  for (const [seed, a, b] of [
    [11, 'terran', 'zerg'],
    [12, 'protoss', 'terran'],
  ] as const)
    it(`${a} vs ${b} (시드 ${seed})`, async () => {
      const r = await checkReplay(matchup(seed, a, b), seed)
      expect(r.problem).toBeUndefined()
      expect(r.ok).toBe(true)
      expect(r.entries.some((e) => 'c' in e && e.c.t === 'attack')).toBe(true)
    }, 300000)
})
