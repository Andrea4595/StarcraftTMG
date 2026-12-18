import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { siegeTank } from '../data/terran/units/siegeTank'
import { MISSION_CARDS } from '../data/scenario'
import { formation, getUnit, modelSees, newGame, placeBlast, placeUnit, sizeOf, type Game, type GameConfig, type Terrain } from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function game(terrain: Terrain[], withTank = false): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    terrain,
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
  }
  let g = newGame(config, [{ side: 'A', card: withTank ? siegeTank : marine, models: 1 }, { side: 'B', card: zergling, models: 12 }])
  g = placeUnit(g, withTank ? 'A-Siege Tank' : 'A-Marine', formation(getUnit(g, withTank ? 'A-Siege Tank' : 'A-Marine'), 15, 4, g.config.board))
  g = placeUnit(g, 'B-Zergling', formation(getUnit(g, 'B-Zergling'), 15, 18, g.config.board))
  return { ...g, phase: 'assault', turn: 'A' }
}

describe('폭발 템플릿 (8.7.6 3단계)', () => {
  it('목표점에서 그은 선이 크기 2 이상 지형에 막힌 모형은 영향을 받지 않는다', () => {
    const open = game([])
    const all = placeBlast(open, getUnit(open, 'B-Zergling'), true).cover[0].n
    // 저글링 무리 한가운데를 세로로 가르는 얇은 크기 2 벽
    const z = getUnit(open, 'B-Zergling').models
    const cx = z.reduce((s, m) => s + m.x, 0) / z.length
    const wall: Terrain = { id: 'w', kind: 'wall', size: 2, poly: [{ x: cx + 0.55, y: 10 }, { x: cx + 0.65, y: 10 }, { x: cx + 0.65, y: 26 }, { x: cx + 0.55, y: 26 }] }
    const g = { ...open, config: { ...open.config, terrain: [wall] } }
    const blocked = placeBlast(g, getUnit(g, 'B-Zergling'), true).cover[0].n
    expect(blocked).toBeLessThan(all)
    // 크기 1 지형은 막지 않는다
    const low = { ...open, config: { ...open.config, terrain: [{ ...wall, kind: 'barricade' as const, size: 1 }] } }
    expect(placeBlast(low, getUnit(low, 'B-Zergling'), true).cover[0].n).toBe(all)
  })

  it('목표점과 다른 고도(지붕 위) 모형은 영향을 받지 않는다', () => {
    const open = game([])
    const z = getUnit(open, 'B-Zergling').models
    const m0 = z[0]
    // 한 모형만 올라선 낮은 지붕 (크기 2 이상이지만 그 모형이 서 있는 지형)
    const roof: Terrain = { id: 'r', kind: 'building', size: 3, top: true, poly: [{ x: m0.x - 0.4, y: m0.y - 0.4 }, { x: m0.x + 0.4, y: m0.y - 0.4 }, { x: m0.x + 0.4, y: m0.y + 0.4 }, { x: m0.x - 0.4, y: m0.y + 0.4 }] } as Terrain
    const g = { ...open, config: { ...open.config, terrain: [roof] } }
    const pl = placeBlast(g, getUnit(g, 'B-Zergling'), true)
    const all = placeBlast(open, getUnit(open, 'B-Zergling'), true).cover[0].n
    expect(pl.cover[0].n).toBeLessThan(all)
  })
})

describe('부쉬 시야', () => {
  it('부쉬(크기 2)는 크기 3인 시즈 모드 공성전차의 시야를 막지 않는다', () => {
    const bush: Terrain = { id: 'g', kind: 'grass', size: 2, poly: [{ x: 10, y: 9 }, { x: 20, y: 9 }, { x: 20, y: 9.2 }, { x: 10, y: 9.2 }] }
    const g = game([bush], true)
    const tank = getUnit(g, 'A-Siege Tank')
    const z = getUnit(g, 'B-Zergling')
    // 크기 1 모형끼리는 가린다
    const mg = game([bush])
    expect(getUnit(mg, 'B-Zergling').models.some((n) => modelSees(mg, getUnit(mg, 'A-Marine'), getUnit(mg, 'A-Marine').models[0], getUnit(mg, 'B-Zergling'), n, sizeOf))).toBe(false)
    // 시즈 모드(모드 전환) 크기 3
    const size = (u: typeof tank) => (u.uid === tank.uid ? 3 : sizeOf(u))
    expect(z.models.every((n) => modelSees(g, tank, tank.models[0], z, n, size))).toBe(true)
  })
})
