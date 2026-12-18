import { describe, expect, test } from 'vitest'
import { currentSupply, newGame, rollOff, seeded } from '../../engine'
import { LESSONS } from './lessons'

describe('튜토리얼 장', () => {
  test('1장: 굴림 대결은 저그(B)가 이긴다', () => {
    const l = LESSONS.find((x) => x.id === 'basics')!
    expect(rollOff(seeded(l.seed)).winner).toBe('B')
  })

  test('각 장: 양쪽 유닛이 모두 1라운드 보급품 한도 안에 들어간다', () => {
    for (const l of LESSONS) {
      const g = newGame(l.config, l.units)
      for (const side of ['A', 'B'] as const) {
        const total = g.units.filter((u) => u.side === side).reduce((s, u) => s + currentSupply(u), 0)
        expect(total).toBeLessThanOrEqual(l.config.mission.side.supply)
      }
    }
  })
})
