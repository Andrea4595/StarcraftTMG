import { describe, expect, it } from 'vitest'
import { defiler } from '../data/zerg/units/defiler'
import { corpserRoach } from '../data/zerg/units/corpserRoach'
import { novaStealthMode } from '../data/terran/units/novaStealthMode'
import { zealot } from '../data/protoss/units/zealot'
import { MISSION_CARDS } from '../data/scenario'
import { newGame, type Game, type GameConfig, type UnitSetup } from '.'
import { counterPlan } from './counterPlan'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[], raceA: 'Terran' | 'Zerg'): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 15, y: 15 }],
    terrain: [],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: raceA }, B: { name: 'P', race: 'Protoss' } },
  }
  return newGame(config, units)
}

describe('견제 계획', () => {
  it('파멸충이 있으면 송장바퀴를 먹이로 본다 (사용자 2026-12-20)', () => {
    const g = setup([
      { side: 'A', card: defiler, models: 1 },
      { side: 'A', card: corpserRoach, models: 1 },
      { side: 'B', card: zealot, models: 2 },
    ], 'Zerg')
    const p = counterPlan(g, 'A')
    expect(p.roles.some((r) => r.role === '먹이' && r.unit.card.id === corpserRoach.id)).toBe(true)
  })

  it('홀로 디코이 노바는 막이가 아니라 미끼다', () => {
    const g = setup([
      { side: 'A', card: novaStealthMode, models: 1 },
      { side: 'B', card: zealot, models: 2 },
    ], 'Terran')
    const p = counterPlan(g, 'A')
    expect(p.roles.some((r) => r.role === '막이')).toBe(false)
    expect(p.pairs.some((x) => x.kind === 'guard')).toBe(false)
  })
})
