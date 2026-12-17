import { describe, expect, it } from 'vitest'
import { RACE_DATA } from '../simulator/races'
import { rosterViolations } from '../roster/rosterValidation'
import { rosterMineralTotal } from '../roster/rosterCalc'
import { randomRoster } from './rosterGen'
import { seededRng } from './rng'

describe('무작위 로스터', () => {
  for (const race of RACE_DATA)
    it(`${race.id}: 편성 규칙을 지키고 광물 한도에 가깝다`, () => {
      const rng = seededRng(7)
      for (let i = 0; i < 20; i++) {
        const r = randomRoster(race, rng)
        expect(rosterViolations(race, r).filter((v) => v.id !== 'card-group')).toEqual([])
        expect(r.units.length).toBeGreaterThan(1)
        expect(rosterMineralTotal(race, r)).toBeGreaterThan(700)
      }
    })

  it('같은 시드는 같은 로스터', () => {
    const a = randomRoster(RACE_DATA[0], seededRng(3))
    const b = randomRoster(RACE_DATA[0], seededRng(3))
    expect(a.units.map((u) => [u.unitId, u.squadTierIndex])).toEqual(b.units.map((u) => [u.unitId, u.squadTierIndex]))
  })
})
