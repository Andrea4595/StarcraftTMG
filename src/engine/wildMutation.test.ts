import { describe, expect, it } from 'vitest'
import { infestedMarine } from '../data/zerg/units/infestedMarine'
import { armedModels, newGame, getUnit, type UnitSetup } from '.'
import { MISSION_CARDS } from '../data/scenario'
import { baseWeaponCarriers, unitActiveAbilities, weaponModelCount } from '../roster/rosterCalc'
import type { RosterUnitEntry } from '../types'

const idx = (id: string) => infestedMarine.upgrades.findIndex((u) => u.ability.id === id)
const WILD = idx('Wild Mutation')
const ACID = idx('Infested Missile Launcher - Acid Blast')
const SCOURGE = idx('Infested Missile Launcher - Scourgeshot')
const RIFLE = 'Infested C-14 Rifle'

const entry = (upgradeIndexes: number[], wild = 1): RosterUnitEntry => ({ id: 'e', unitId: infestedMarine.id, squadTierIndex: 1, upgradeIndexes, upgradeCounts: { [WILD]: wild } })

const game = (e: RosterUnitEntry) => {
  const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
  const upgrades: UnitSetup['upgrades'] = e.upgradeIndexes.map((i) => {
    const u = infestedMarine.upgrades[i]
    return { ability: u.ability, forId: u.forId, perModel: u.perModel, count: e.upgradeCounts?.[String(i)] ?? 1 }
  })
  const g = newGame(
    { board: { w: 54, h: 36 }, markers: [{ n: 5, x: 27, y: 18 }], mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'Z', race: 'Zerg' }, B: { name: 'Z', race: 'Zerg' } } },
    [{ side: 'A', card: infestedMarine, models: 6, upgrades }],
  )
  return getUnit(g, 'A-Infested Marine')
}
const armed = (u: ReturnType<typeof game>, id: string) => {
  const w = u.card.abilities.find((a) => a.id === id)
  return w && w.kind === 'weapon' ? armedModels(u, w, u.models).map((m) => m.id) : []
}

/** 사용자 2026-12-25: 야생 변이와 미사일 발사기는 겹치지 않고, 야생 변이 모형은 소총을 쏘지 않는다 */
describe('감염된 해병 야생 변이', () => {
  it('야생 변이 3기면 소총은 나머지 3기만 쏜다', () => {
    const e = entry([WILD], 3)
    expect(baseWeaponCarriers(infestedMarine, e, RIFLE)).toBe(3)
    expect(weaponModelCount(infestedMarine, e, RIFLE)).toBe(3)
    const u = game(e)
    expect(armed(u, RIFLE)).toHaveLength(3)
    expect(armed(u, 'Wild Mutation')).toHaveLength(3)
    expect(armed(u, RIFLE).some((id) => armed(u, 'Wild Mutation').includes(id))).toBe(false)
  })
  it('야생 변이 6기면 소총 사격 프로필이 없다', () => {
    const e = entry([WILD], 6)
    expect(baseWeaponCarriers(infestedMarine, e, RIFLE)).toBe(0)
    expect(unitActiveAbilities(infestedMarine, e).some((a) => a.id === RIFLE)).toBe(false)
    const u = game(e)
    expect(u.card.abilities.some((a) => a.id === RIFLE)).toBe(false)
    expect(armed(u, 'Wild Mutation')).toHaveLength(6)
  })
  it('미사일 발사기 2종 + 야생 변이 4기: 서로 다른 모형이 들고, 소총은 아무도 안 든다', () => {
    const e = entry([WILD, ACID, SCOURGE], 4)
    expect(baseWeaponCarriers(infestedMarine, e, RIFLE)).toBe(0)
    const u = game(e)
    const acid = armed(u, 'Infested Missile Launcher - Acid Blast')
    const scourge = armed(u, 'Infested Missile Launcher - Scourgeshot')
    const wild = armed(u, 'Wild Mutation')
    expect(wild).toHaveLength(4)
    expect(new Set([...acid, ...scourge, ...wild]).size).toBe(6)
    expect(u.card.abilities.some((a) => a.id === RIFLE)).toBe(false)
  })
  it('미사일 발사기 1종 + 야생 변이 2기: 소총은 3기', () => {
    const e = entry([ACID, WILD], 2)
    expect(baseWeaponCarriers(infestedMarine, e, RIFLE)).toBe(3)
    const u = game(e)
    const acid = armed(u, 'Infested Missile Launcher - Acid Blast')
    const wild = armed(u, 'Wild Mutation')
    expect(acid.some((id) => wild.includes(id))).toBe(false)
    expect(armed(u, RIFLE)).toHaveLength(3)
  })
  it('야생 변이 수는 미사일 발사기 수만큼 줄어든 상한을 넘지 않는다', () => {
    const e = entry([WILD, ACID, SCOURGE], 6)
    expect(weaponModelCount(infestedMarine, e, 'Wild Mutation')).toBe(4)
  })
})
