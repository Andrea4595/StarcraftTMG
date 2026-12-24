/**
 * AI 파괴자·갑충탄 (사용자 2026-12-24: "AI가 파괴자를 너무 못 써서 한 대도 맞은 적이 없다"는 피드백)
 */
import { describe, expect, it } from 'vitest'
import { reaver } from '../data/protoss/units/reaver'
import { scarab } from '../data/protoss/units/scarabs'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import type { WeaponProfile } from '../types'
import { activeOptions, addFlag, applyActive, formation, getUnit, newGame, placeUnit, rollAttack, seeded, updateUnit, type Game, type GameConfig, type UnitSetup } from '.'
import { aiOptions } from './ai'
import { isEngaged, unitDist } from './geometry'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = { id: 'pay', resource: 1, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
function setup(units: UnitSetup[]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'P', race: 'Protoss' }, B: { name: 'T', race: 'Terran' } },
  }
  return { ...newGame(config, units, { A: [PAY, PAY, PAY], B: [PAY, PAY, PAY] }), phase: 'movement', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const opt = (g: Game, uid: string, id: string) => activeOptions(g, uid).filter((o) => o.ability.id === id)
const newPhase = (g: Game, phase: Game['phase']): Game => ({ ...g, phase, turn: 'A', passed: [], units: g.units.map((u) => ({ ...u, activated: false })) })

describe('AI 갑충탄', () => {
  it('다음 공세에 돌격으로 닿을 만한 적이 있을 때 소환한다 (멀면 아낀다: 게임당 1회)', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = updateUnit(put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 13), 'B-Marine', { activated: true })
    expect(opt(g, 'A-Reaver', 'Scarab')[0].weight).toBeGreaterThan(1)
    const far = put(g, 'B-Marine', 3, 2)
    expect(opt(far, 'A-Reaver', 'Scarab')[0].weight).toBeLessThan(0.1)
  })

  it('교전 중인 파괴자도 공세 단계에 기다리기로 활성화해 갑충탄 차례를 연다 (예전엔 패스해서 갑충탄이 그냥 사라짐)', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: zergling, models: 4 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(put(g, 'A-Reaver', 15, 20), 'B-Zergling', 4, 4), 'B-Marine', 24, 12)
    g = applyActive(g, opt(g, 'A-Reaver', 'Scarab')[0])
    expect(g.units.some((u) => u.card.id === scarab.id && u.onField)).toBe(true)
    // 소환한 뒤 저글링이 파괴자에 붙었다
    g = newPhase(put(g, 'B-Zergling', 15, 15.3), 'assault')
    expect(isEngaged(g, getUnit(g, 'A-Reaver'))).toBe(true)
    const hold = aiOptions(g, 'A').find((o) => o.plan.kind === 'hold' && o.plan.unit === 'A-Reaver')
    expect(hold?.weight).toBeGreaterThan(0)
  })

  it('근접 폭발: 붙일 자리가 없어 교전 범위 밖이어도 그 자리에서 근접 공격한다', () => {
    let g = setup([{ side: 'A', card: scarab, models: 1 }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Scarab', 15, 15), 'B-Marine', 15, 11.6)
    const sc = getUnit(g, 'A-Scarab')
    expect(unitDist(sc, getUnit(g, 'B-Marine'))).toBeGreaterThan(1)
    expect(unitDist(sc, getUnit(g, 'B-Marine'))).toBeLessThanOrEqual(2)
    const w = scarab.abilities.find((a): a is WeaponProfile => a.kind === 'weapon')!
    expect(rollAttack(g, sc.uid, 'B-Marine', w, 'melee', seeded(1)).models).toBe(0)
    const boom = addFlag(g, sc.uid, 'explode')
    expect(rollAttack(boom, sc.uid, 'B-Marine', w, 'melee', seeded(1)).models).toBe(1)
  })
})
