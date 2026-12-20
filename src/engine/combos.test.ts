import { afterEach, describe, expect, it } from 'vitest'
import { raven } from '../data/terran/units/raven'
import { marauder } from '../data/terran/units/marauder'
import { stalker } from '../data/protoss/units/stalker'
import { zealot } from '../data/protoss/units/zealot'
import { MISSION_CARDS } from '../data/scenario'
import { activeOptions, aiOptions, expectedDamage, formation, getUnit, newGame, placeUnit, type Game, type GameConfig, type UnitSetup } from '.'
import { setAiParams } from './aiParams'
import { comboPosScore, setupGain, waitScale } from './combos'
import { firepower } from './ai'
import { jimRaynor } from '../data/terran/units/jimRaynor'
import { marine } from '../data/terran/units/marine'
import { weaponsFor } from './game'

// 사용자 2026-12-20: 플레이어는 유닛 사이의 콤보를 보고 운용한다 (노바와 밤까마귀를 함께).
// 밤까마귀 대장갑 미사일(이동 단계, 방어 약화) → 공세 단계에 불곰이 그 적을 쏜다
const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    terrain: [],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'P', race: 'Protoss' } },
  }
  const cards = { A: Array.from({ length: 4 }, (_, i) => ({ key: 'pay' + i, card: { resource: 3, isUnique: false, cardAbilities: [], name: { ko: 'x', en: 'x' } } as never, ready: true })), B: [] }
  return { ...newGame(config, units), phase: 'movement', turn: 'A', cards }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const base = () => {
  const g = setup([
    { side: 'A', card: raven, models: 1 },
    { side: 'A', card: marauder, models: 2 },
    { side: 'B', card: stalker, models: 2 },
    { side: 'B', card: zealot, models: 2 },
  ])
  return put(put(put(put(g, 'A-Raven', 15, 22), 'A-Marauder', 12, 22), 'B-Stalker', 12, 12), 'B-Zealot', 22, 8)
}
const anti = (g: Game, uid: string) => activeOptions(g, 'A-Raven').find((x) => x.ability.id === 'Anti-Armour Missile' && x.target === uid)!

afterEach(() => setAiParams({}))

describe('콤보 (사용자 2026-12-20)', () => {
  it('기대 피해가 방어 약화를 반영한다', () => {
    const g = base()
    const w = weaponsFor(getUnit(g, 'A-Marauder'), 'Assault').find((x) => x.stat.rng !== 'E')!
    const before = expectedDamage(g, getUnit(g, 'A-Marauder'), getUnit(g, 'B-Stalker'), w, 'ranged')
    const g1 = anti(g, 'B-Stalker').apply(g)
    const after = expectedDamage(g1, getUnit(g1, 'A-Marauder'), getUnit(g1, 'B-Stalker'), w, 'ranged')
    expect(after).toBeGreaterThan(before)
  })

  it('불곰이 쏠 수 있는 적에게 건 대장갑 미사일이 이득을 본다 (받는 쪽 = 불곰)', () => {
    const g = base()
    const gain = setupGain(g, anti(g, 'B-Stalker'))
    expect(gain.total).toBeGreaterThan(0)
    expect(gain.per.get('A-Marauder')).toBeGreaterThan(0)
    // 불곰이 못 닿는 광전사에게는 이득이 없다 (밤까마귀 사거리 12″ 안, 불곰 사거리+이동 밖)
    const g2 = put(g, 'B-Zealot', 25, 17)
    expect(setupGain(g2, anti(g2, 'B-Zealot')).total).toBe(0)
  })

  it('콤보를 켜면 대장갑 미사일 가중치가 오른다 (끄면 예전 그대로)', () => {
    const g = base()
    setAiParams({ A: { combo: 0 } })
    const off = aiOptions(g, 'A')
    setAiParams({ A: { combo: 1 } })
    const on = aiOptions(g, 'A')
    const abil = (os: typeof on) => os.find((o) => o.plan.kind === 'ability' && o.plan.option.ability.id === 'Anti-Armour Missile' && o.plan.option.target === 'B-Stalker')!
    expect(abil(on).weight).toBeGreaterThan(abil(off).weight)
    expect(abil(on).combo).toBeGreaterThan(0)
    expect(abil(off).combo).toBeUndefined()
  })

  it('기다리기 배율', () => {
    expect(waitScale(3, 0)).toBe(1)
    expect(waitScale(3, 0.3)).toBe(1)
    expect(waitScale(3, 1)).toBeCloseTo(0.6)
    expect(waitScale(1, 5)).toBe(0.35)
  })

  it('명령(8″ 생체)이 있는 레이너는 화력 센 생체 아군 곁 자리를 더 쳐준다', () => {
    let g = setup([
      { side: 'A', card: jimRaynor, models: 1 },
      { side: 'A', card: marine, models: 4 },
      { side: 'B', card: zealot, models: 2 },
    ])
    g = put(put(put(g, 'A-Jim Raynor', 5, 25), 'A-Marine', 20, 25), 'B-Zealot', 20, 5)
    const ray = getUnit(g, 'A-Jim Raynor')
    const at = (x: number, y: number) => ({ ...ray, models: ray.models.map((m) => ({ ...m, x, y })) })
    const fp = (u: Parameters<typeof firepower>[0]) => firepower(u, 'Assault')
    expect(comboPosScore(g, ray, at(16, 25), fp)).toBeGreaterThan(comboPosScore(g, ray, at(5, 25), fp))
  })

  it('대장갑 미사일 밤까마귀는 아군 사격이 닿는 적을 사거리 안에 두는 자리를 쳐준다', () => {
    const g = base()
    const rv = getUnit(g, 'A-Raven')
    const at = (x: number, y: number) => ({ ...rv, models: rv.models.map((m) => ({ ...m, x, y })) })
    const fp = (u: Parameters<typeof firepower>[0]) => firepower(u, 'Assault')
    expect(comboPosScore(g, rv, at(13, 20), fp)).toBeGreaterThan(comboPosScore(g, rv, at(28, 28), fp))
  })
})
