import { describe, expect, it } from 'vitest'
import { RACE_DATA } from './races'
import { TUTORIAL_ROSTERS } from './tutorialRosters'
import { importRoster } from './rosterImport'
import { rosterViolations } from '../roster/rosterValidation'
import { rosterGasCap, rosterGasTotal, rosterMineralTotal } from '../roster/rosterCalc'

describe('연습 로스터', () => {
  for (const r of Object.values(TUTORIAL_ROSTERS)) {
    it(`${r.name}: 편성 규칙·한도를 지키고 시뮬레이터로 그대로 불러온다`, () => {
      const race = RACE_DATA.find((x) => x.id === r.raceId)!
      expect(rosterViolations(race, r)).toEqual([])
      const minerals = rosterMineralTotal(race, r)
      expect(minerals).toBeLessThanOrEqual(r.mineralCap)
      expect(minerals).toBeGreaterThanOrEqual(r.mineralCap - 60)
      expect(rosterGasTotal(race, r)).toBeLessThanOrEqual(rosterGasCap(r))
      const imp = importRoster(r, 'A')!
      expect(imp.units).toHaveLength(r.units.length)
      expect(imp.skipped).toEqual([])
    })
  }
})
