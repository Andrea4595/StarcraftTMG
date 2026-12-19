import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { firebat } from '../data/terran/units/firebat'
import { zergling } from '../data/zerg/units/zergling'
import { novaCovertOps } from '../data/terran/tactical/novaCovertOps'
import { raynorsRaiders } from '../data/terran/tactical/raynorsRaiders'
import { MISSION_CARDS } from '../data/scenario'
import { activeOptions, engineRng, formation, getUnit, newGame, placeUnit, seeded, setEngineRng, type Game, type GameConfig, type UnitSetup } from '../engine'
import type { UnitCard } from '../types'
import { tipSpots, tipText } from './tip'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = { id: 'pay', resource: 5, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
function setup(units: UnitSetup[], cards: Parameters<typeof newGame>[2] = {}): Game {
  cards = { A: [...(cards.A ?? []), PAY], B: [...(cards.B ?? []), PAY] }
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
  }
  return { ...newGame(config, units, cards), phase: 'movement', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const up = (card: UnitCard, id: string) => ({ ability: card.upgrades.find((u) => u.ability.id === id)!.ability })
const opt = (g: Game, uid: string, id: string) => activeOptions(g, uid).filter((o) => o.ability.id === id)
const ko = (r: { ko: string }) => r.ko

describe('추천: 소환·설치 능력은 놓을 자리도', () => {
  it('그리핀 지원: 사보타주 드론이 놓일 자리 (적 옆)', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 6 }], { A: [novaCovertOps] })
    g = put(put(g, 'A-Marine', 15, 25), 'B-Zergling', 15, 13)
    const plan = { kind: 'ability' as const, option: opt(g, 'A-Marine', 'Griffin Support')[0] }
    const s = tipSpots(g, plan)!
    expect(s.units).toHaveLength(1)
    expect(s.units[0].unit.card.id).toBe('Sabotage Drone')
    const d = s.units[0].models[0]
    expect(Math.abs(d.y - 13)).toBeLessThan(6)
    expect(tipText(g, plan, ko, true).ko).toMatch(/판에 보이는 자리/)
    // 원래 판은 그대로
    expect(g.units.some((u) => u.card.id === 'Sabotage Drone' && u.onField)).toBe(false)
  })

  it('소각 건틀릿: 화염 벽 토큰 자리', () => {
    let g = setup([{ side: 'A', card: firebat, models: 2, upgrades: [up(firebat, 'Incinerator Gauntlets')] }, { side: 'B', card: zergling, models: 4 }])
    g = put(put(g, 'A-Firebat', 15, 22), 'B-Zergling', 15, 10)
    const s = tipSpots(g, { kind: 'ability', option: opt(g, 'A-Firebat', 'Incinerator Gauntlets')[0] })!
    expect(s.tokens.map((t) => t.kind)).toEqual(['fireWall'])
  })


  it('태우러 왔다고?: 배치(12)로 옮겨 갈 자리', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 1 }], { A: [raynorsRaiders] })
    g = put(put(g, 'A-Marine', 15, 25), 'B-Zergling', 15, 5)
    const s = tipSpots(g, { kind: 'ability', option: opt(g, 'A-Marine', 'Ready for Pickup?')[0] })!
    expect(s.units[0].unit.uid).toBe('A-Marine')
    expect(s.units[0].models[0].y).toBeLessThan(25)
  })

  it('주사위 순서를 건드리지 않는다', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 6 }], { A: [novaCovertOps] })
    g = put(put(g, 'A-Marine', 15, 25), 'B-Zergling', 15, 13)
    const plan = { kind: 'ability' as const, option: opt(g, 'A-Marine', 'Griffin Support')[0] }
    const prev = setEngineRng(seeded(7))
    try {
      const a = engineRng()
      setEngineRng(seeded(7))
      tipSpots(g, plan)
      expect(engineRng()).toBe(a)
    } finally {
      setEngineRng(prev)
    }
  })

  it('능력이 아니거나 놓는 것이 없으면 null', () => {
    const g = setup([{ side: 'A', card: marine, models: 3 }])
    expect(tipSpots(g, { kind: 'hold', unit: 'A-Marine' })).toBeNull()
  })
})
