import { describe, expect, it } from 'vitest'
import { RACE_DATA } from '../simulator/races'
import { findUnit, supplyPoolOverride } from './rosterCalc'

describe('보급품 한도 계산용 인구수', () => {
  const medic = findUnit(RACE_DATA.find((r) => r.id === 'terran')!, 'Medic')!
  const facilities = medic.upgrades.findIndex((u) => u.ability.id === 'Advanced Medic Facilities')
  const entry = (upgradeIndexes: number[]) => ({ id: 'm', unitId: 'Medic', squadTierIndex: 1, upgradeIndexes })

  it('고급 의무관 시설을 단 의무관은 0으로 센다', () => {
    expect(facilities).toBeGreaterThanOrEqual(0)
    expect(supplyPoolOverride(medic, entry([facilities]))).toBe(0)
  })

  it('업그레이드가 없으면 대신할 값이 없다', () => {
    expect(supplyPoolOverride(medic, entry([]))).toBeUndefined()
  })
})
