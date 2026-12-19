import { afterEach, describe, expect, it } from 'vitest'
import { raven } from '../data/terran/units/raven'
import { marine } from '../data/terran/units/marine'
import { marauder } from '../data/terran/units/marauder'
import { zealot } from '../data/protoss/units/zealot'
import { immortal } from '../data/protoss/units/immortal'
import { MISSION_CARDS } from '../data/scenario'
import { newGame, type Game, type GameConfig, type UnitSetup } from '.'
import { setAiParams, aiParam } from './aiParams'
import { gamePlan, planParam } from './gamePlan'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 1, x: 5, y: 15 }, { n: 5, x: 15, y: 15 }, { n: 2, x: 25, y: 15 }],
    terrain: [],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'P', race: 'Protoss' } },
  }
  return { ...newGame(config, units), phase: 'movement', turn: 'A' }
}
afterEach(() => setAiParams({}))

describe('게임 플랜 (사용자 2026-12-20)', () => {
  it('상대에 대공이 없고 공중 화력이 크면 하늘 장악, 공중 유닛은 노출을 덜 본다', () => {
    const g = setup([
      { side: 'A', card: raven, models: 1 },
      { side: 'B', card: zealot, models: 2 },
    ])
    const p = gamePlan(g, 'A')
    expect(p.kind).toBe('air')
    expect(p.unit.get('A-Raven')?.exposure).toBeLessThan(1)
  })

  it('화력이 크게 앞서면 섬멸', () => {
    const g = setup([
      { side: 'A', card: marine, models: 6 },
      { side: 'A', card: marauder, models: 3 },
      { side: 'B', card: zealot, models: 2 },
    ])
    expect(gamePlan(g, 'A').kind).toBe('kill')
  })

  it('마커 지킴은 단단하고 인구수 많은 유닛', () => {
    const g = setup([
      { side: 'B', card: immortal, models: 1 },
      { side: 'B', card: zealot, models: 2 },
      { side: 'A', card: marine, models: 4 },
    ])
    const p = gamePlan(g, 'B')
    const anchors = [...p.unit.entries()].filter(([, m]) => (m.marker ?? 1) > 1).map(([uid]) => uid)
    expect(anchors.length).toBe(2)
  })

  it('플랜을 끄면 손잡이 그대로, 켜면 플랜 배율', () => {
    const g = setup([
      { side: 'A', card: marine, models: 6 },
      { side: 'A', card: marauder, models: 3 },
      { side: 'B', card: zealot, models: 2 },
    ])
    const u = g.units.find((x) => x.uid === 'A-Marine')!
    expect(planParam(g, u, 'marker')).toBe(aiParam('A', 'marker'))
    setAiParams({ A: { plan: 1 } })
    expect(planParam(g, u, 'marker')).not.toBe(1)
  })
})
