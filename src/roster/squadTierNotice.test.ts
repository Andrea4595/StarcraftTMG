import { describe, expect, it } from 'vitest'
import { squadTierUnavailableNotice } from './rosterCalc'
import { zergling } from '../data/zerg/units/zergling'
import { zealot } from '../data/protoss/units/zealot'
import type { UnitCard } from '../types'

describe('squadTierUnavailableNotice', () => {
  it('저글링 6기 칸은 편성 최소 크기를 알려 준다', () => {
    expect(squadTierUnavailableNotice(zergling, 0)?.ko).toEqual([
      '편성은 12기 또는 18기만 가능해요 (규칙서 9.1.6 항목).',
      '1~6기 칸은 게임 중 손실로 줄었을 때 인구수 0이 된다는 표시예요 (6.1 항목).',
    ])
    expect(squadTierUnavailableNotice(zergling, 1)).toBeNull()
    expect(squadTierUnavailableNotice(zergling, 2)).toBeNull()
  })

  it('질럿 1기 칸도 같은 방식', () => {
    expect(squadTierUnavailableNotice(zealot, 0)?.ko).toEqual([
      '편성은 3기만 가능해요 (규칙서 9.1.6 항목).',
      '1기 칸은 게임 중 손실로 줄었을 때 인구수 1이 된다는 표시예요 (6.1 항목).',
    ])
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
    expect(squadTierUnavailableNotice(unit, 1)?.ko[0]).toBe(
      '2기로는 편성할 수 없어요. 3기와 비용이 같아 구성 선택지에 없어요 (규칙서 9.1.6 항목).',
    )
  })
})
