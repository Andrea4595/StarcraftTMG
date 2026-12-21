import { describe, expect, it } from 'vitest'
import { RACE_DATA } from '../simulator/races'
import { upgradeNeeds, upgradesMissingNeeds, withUpgradeNeeds } from './upgradeNeeds'
import { findUnit } from './rosterCalc'

const ids = (unitId: string, race: string) => {
  const card = findUnit(RACE_DATA.find((r) => r.id === race)!, unitId)!
  return { card, at: (id: string) => card.upgrades.findIndex((u) => u.ability.id === id) }
}

describe('업그레이드 선행 관계', () => {
  it('공성전차: 충격포·공성 모드 업그레이드는 모드 변환이 있어야 한다', () => {
    for (const [unit, race] of [['Siege Tank', 'terran'], ['Infested Siege Tank', 'zerg']] as const) {
      const { card, at } = ids(unit, race)
      const mode = at('Mode Transformation')
      for (const u of ['Coordinated Strike', 'Shaped Blast', 'Smart Shells']) expect(upgradeNeeds(card, at(u)), `${unit} ${u}`).toEqual([mode])
      expect(upgradeNeeds(card, mode)).toEqual([])
      expect(withUpgradeNeeds(card, [at('Shaped Blast')])).toEqual([mode, at('Shaped Blast')].sort())
      expect(upgradesMissingNeeds(card, [at('Smart Shells')])).toEqual([at('Smart Shells')])
    }
  })

  it('기본으로 얻는 상태는 선행 조건이 아니다 (바퀴 잠복)', () => {
    const { card, at } = ids('Roach', 'zerg')
    expect(upgradeNeeds(card, at('Tunneling Claws'))).toEqual([])
  })

  it('선행 관계는 공성전차 둘뿐이다 (카드 데이터가 바뀌면 다시 본다)', () => {
    const found: string[] = []
    for (const race of RACE_DATA) for (const u of race.units) u.upgrades.forEach((_, i) => { if (upgradeNeeds(u, i).length) found.push(u.id) })
    expect([...new Set(found)].sort()).toEqual(['Infested Siege Tank', 'Siege Tank'])
  })
})
