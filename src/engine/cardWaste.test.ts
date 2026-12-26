/**
 * 사용자 2026-12-26: AI가 아무 이득도 없는 상황에서 전술 카드를 자주 낭비한다.
 * 무기 강화 카드는 그 강화로 이번 단계에 실제로 늘어나는 공격 가치가 있을 때만, 쓸 이유가 없는 카드는 가중치 0
 */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zealot } from '../data/protoss/units/zealot'
import { engineeringBay } from '../data/terran/tactical/engineeringBay'
import { gateChronoboosted } from '../data/protoss/tactical/gateChronoboosted'
import { highTemplar } from '../data/protoss/units/highTemplar'
import { MISSION_CARDS } from '../data/scenario'
import { activeOptions, formation, getUnit, newGame, placeUnit, protossWeapon, type Game, type GameConfig } from '.'
import type { UnitCard, WeaponProfile } from '../types'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 24, h: 24 },
  markers: [{ n: 5, x: 12, y: 12 }],
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'P', race: 'Protoss' } },
}

function game(foe: UnitCard, foeY: number): Game {
  let g = newGame(config, [{ side: 'A', card: marine, models: 5 }, { side: 'B', card: foe, models: 2 }], { A: [engineeringBay] })
  g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 20, g.config.board))
  g = placeUnit(g, 'B-Zealot', formation(getUnit(g, 'B-Zealot'), 12, foeY, g.config.board))
  return { ...g, phase: 'assault', turn: 'A' }
}
const infantry = (g: Game) => activeOptions(g, 'A-Marine').filter((o) => o.ability.id === 'Infantry Weapons')

describe('전술 카드 낭비 줄이기', () => {
  it('치명타(1) 카드: 방어 굴림을 하는 적을 쏠 수 있으면 쓴다', () => {
    const o = infantry(game(zealot, 14))
    expect(o).toHaveLength(1)
    expect(o[0].weight).toBeGreaterThan(0)
  })

  it('치명타(1) 카드: 방어 굴림이 없는 적에게는 늘어나는 피해가 없어 쓰지 않는다', () => {
    const bare: UnitCard = { ...zealot, stat: { ...zealot.stat, arm: '-' } }
    expect(infantry(game(bare, 14))[0].weight).toBeLessThanOrEqual(0)
  })

  it('원거리 강화 카드: 공세 단계에 지금 쏠 수 있는 적이 없으면 쓰지 않는다', () => {
    // 해병 소총 사거리 밖 (20″ 넘게)
    const g = game(zealot, 14)
    const far = placeUnit(g, 'B-Zealot', formation(getUnit(g, 'B-Zealot'), 12, -6 + 0.5 + 6, g.config.board))
    const tooFar = placeUnit(far, 'A-Marine', formation(getUnit(far, 'A-Marine'), 12, 23, far.config.board))
    expect(infantry(tooFar)[0]?.weight ?? 0).toBeLessThanOrEqual(0)
  })

  it('지속 능력 키워드가 카드로 받은 더 높은 키워드를 덮어쓰지 않는다 (같은 이름은 큰 쪽만)', () => {
    const w = { kind: 'weapon', id: 'Glaive Cannon', stat: { rng: 12, keyword: [{ name: 'ANTI-EVADE', suffix: '(3)' }] } } as unknown as WeaponProfile
    const att = { card: { abilities: [{ kind: 'rule', id: 'Guidance' }] } } as never
    const s = protossWeapon({ tokens: [], config: { markers: [] }, units: [] } as never, att, null, w, w.stat, () => {})
    expect(s.keyword.find((k) => k.name === 'ANTI-EVADE')?.suffix).toBe('(3)')
  })

  it("'열성의 돌진' 속도(2): 돌격할 근접 유닛에는 쓰고, 지원형(고위 기사)에는 쓰지 않는다", () => {
    let g = newGame(config, [{ side: 'B', card: zealot, models: 2 }, { side: 'B', card: highTemplar, models: 1 }, { side: 'A', card: marine, models: 5 }], { B: [gateChronoboosted] })
    g = placeUnit(g, 'B-Zealot', formation(getUnit(g, 'B-Zealot'), 8, 6, g.config.board))
    g = placeUnit(g, 'B-High Templar', formation(getUnit(g, 'B-High Templar'), 1.5, 1.5, g.config.board))
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 20, g.config.board))
    g = { ...g, phase: 'movement', turn: 'B' }
    const zc = (uid: string) => activeOptions(g, uid).filter((o) => o.ability.id === 'Zealous Charge')
    expect(zc('B-Zealot')[0].weight).toBeGreaterThan(0)
    expect(zc('B-High Templar')[0]?.weight ?? 0).toBeLessThanOrEqual(0)
  })
})
