/**
 * 구조물은 '별도 언급이 없는 한 능력의 대상이 될 수 없다' (구조물 능력, FAQ abilities-20).
 * 영역이나 '범위 안의 모든 유닛'에 미치는 효과는 구조물에도 미친다 (FAQ abilities-17).
 * 모든 유닛 카드(업그레이드 포함)와 그 종족의 전술·세력 카드를 구조물 7종(양쪽)에 둘러싸인 채로 돌려,
 * 능력 선택지가 구조물을 고르면 실패한다. 범위 효과(토큰·템플릿을 놓는 능력)와 공격 대상만 예외.
 */
import { describe, expect, it } from 'vitest'
import { terran } from '../data/terran'
import { zerg } from '../data/zerg'
import { protoss } from '../data/protoss'
import { MISSION_CARDS } from '../data/scenario'
import { healingPathogen } from '../data/zerg/tactical/healingPathogen'
import { infestedMissileTurret } from '../data/zerg/units/infestedMissileTurret'
import { zergling } from '../data/zerg/units/zergling'
import { marine } from '../data/terran/units/marine'
import { activeOptions, formation, getUnit, newGame, placeUnit, updateUnit, withStatus, type Game, type GameConfig, type UnitSetup } from '.'
import { universalCarrier } from './cards'
import type { RaceData, UnitCard } from '../types'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = { id: 'pay', resource: 9, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
const RACES: RaceData[] = [terran, zerg, protoss]
const isStruct = (c: UnitCard) => c.abilities.some((a) => a.kind === 'rule' && a.id === 'Structure')
const STRUCTS = RACES.flatMap((r) => r.units).filter(isStruct)
/** 구조물에 닿아도 되는 능력: 자리(토큰·템플릿)를 고르는 범위 효과, 또는 공격 대상(담즙 폭탄) */
const AREA = new Set(['Plague', 'Corrosive Bile', 'Psionic Storm', 'Psionic Gale', 'Void Prison', 'Bombard'])

function config(race: RaceData['race']): GameConfig {
  return {
    board: { w: 40, h: 40 },
    markers: [{ n: 5, x: 38, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race }, B: { name: 'B', race: 'Terran' } },
  }
}

/** 유닛 하나를 가운데, 양쪽 구조물을 4.5″ 둘레에 둔다. variant마다 활성화·감염·피해를 바꿔 조건부 능력도 열리게 한다 */
function ring(race: RaceData, card: UnitCard, variant: number): Game {
  const units: UnitSetup[] = [
    { side: 'A', card, models: card.squad[0]?.modelMin ?? 1, upgrades: card.upgrades.map((u) => ({ ability: u.ability })) },
    ...STRUCTS.map((s) => ({ side: 'A' as const, card: s, models: 1 })),
    ...STRUCTS.map((s) => ({ side: 'B' as const, card: s, models: 1 })),
  ]
  let g: Game = { ...newGame(config(race.race), units, { A: [...race.tacticalCards, ...race.factionCards, PAY], B: [PAY] }), phase: 'movement', turn: 'A' }
  const me = g.units[0].uid
  g = placeUnit(g, me, formation(getUnit(g, me), 20, 20, g.config.board))
  g.units.slice(1).forEach((u, i, all) => {
    const a = (i / all.length) * Math.PI * 2
    g = placeUnit(g, u.uid, formation(getUnit(g, u.uid), 20 + Math.cos(a) * 4.5, 20 + Math.sin(a) * 4.5, g.config.board))
    g = updateUnit(g, u.uid, { statuses: withStatus(getUnit(g, u.uid), 'INFESTATION', variant === 0), activated: variant === 0, damage: variant === 0 ? 0 : 1 })
  })
  return g
}

describe('구조물은 능력으로 고를 수 없다', () => {
  for (const race of RACES)
    it(`${race.race}: 모든 유닛·카드 능력 선택지에 구조물이 없다 (범위 효과 제외)`, () => {
      const bad: string[] = []
      for (const card of race.units) {
        if (isStruct(card)) continue
        for (const variant of [0, 1]) {
          const g = ring(race, card, variant)
          for (const phase of ['movement', 'assault', 'combat'] as const)
            for (const o of activeOptions({ ...g, phase }, g.units[0].uid)) {
              const t = o.target ? g.units.find((x) => x.uid === o.target) : undefined
              if (t && isStruct(t.card) && !AREA.has(o.ability.id)) bad.push(`${card.name.en}: ${o.ability.id} → ${t.card.name.en}`)
            }
        }
      }
      expect([...new Set(bad)]).toEqual([])
    })

  it('돌림병: 감염된 미사일 포탑(생체 구조물)은 치유(2) 대상이 아니다', () => {
    const units: UnitSetup[] = [
      { side: 'A', card: infestedMissileTurret, models: 1 },
      { side: 'A', card: zergling, models: 2 },
      { side: 'B', card: marine, models: 2 },
    ]
    let g: Game = { ...newGame(config('Zerg'), units, { A: [healingPathogen, PAY], B: [PAY] }), phase: 'assault', turn: 'A' }
    g = placeUnit(g, 'A-Infested Missile Turret', formation(getUnit(g, 'A-Infested Missile Turret'), 20, 20, g.config.board))
    g = placeUnit(g, 'A-Zergling', formation(getUnit(g, 'A-Zergling'), 24, 20, g.config.board))
    g = placeUnit(g, 'B-Marine', formation(getUnit(g, 'B-Marine'), 20, 26, g.config.board))
    g = updateUnit(g, 'A-Infested Missile Turret', { damage: 3 })
    g = updateUnit(g, 'A-Zergling', { damage: 1 })
    g = updateUnit(g, 'B-Marine', { statuses: withStatus(getUnit(g, 'B-Marine'), 'INFESTATION', true) })
    const after = universalCarrier(g, 'B-Marine')
    expect(getUnit(after, 'A-Infested Missile Turret').damage).toBe(3)
    expect(getUnit(after, 'A-Zergling').damage).toBe(0)
  })
})
