import { describe, expect, it } from 'vitest'
import { squadTierUnavailableNotice } from './rosterCalc'
import { zergling } from '../data/zerg/units/zergling'
import { zealot } from '../data/protoss/units/zealot'
import type { UnitCard } from '../types'

describe('squadTierUnavailableNotice', () => {
  it('저글링 6기 칸은 편성 최소 크기를 알려 준다', () => {
    expect(squadTierUnavailableNotice(zergling, 0)?.ko).toBe('편성은 12기부터 (6기 이하는 게임 중 손실 표시)')
    expect(squadTierUnavailableNotice(zergling, 1)).toBeNull()
    expect(squadTierUnavailableNotice(zergling, 2)).toBeNull()
  })

  it('질럿 1기 칸도 같은 방식', () => {
    expect(squadTierUnavailableNotice(zealot, 0)?.ko).toBe('편성은 3기부터 (1기 이하는 게임 중 손실 표시)')
  })

  it('고를 수 있는 칸 사이의 칸은 같은 비용의 큰 칸을 알려 준다', () => {
    const unit = {
      ...zealot,
      squad: [
        { modelMin: 1, modelMax: 1, supply: 1, pts: 100 },
        { modelMin: 2, modelMax: 2, supply: 1, pts: 150 },
        { modelMin: 3, modelMax: 3, supply: 2, pts: 150 },
      ],
    } as UnitCard
    expect(squadTierUnavailableNotice(unit, 1)?.ko).toBe('2기는 편성 불가: 같은 비용으로 3기 (이 칸은 게임 중 손실 표시)')
  })
})
