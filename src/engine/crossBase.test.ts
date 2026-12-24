import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { raven } from '../data/terran/units/raven'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { baseDist, baseOf, checkMove, maxTravel, checkPlacement, extent, formation, getUnit, newGame, placeUnit, sdPoint, type Game, type GameConfig } from '.'
import { overlapsTerrain, trampledGrass, type Terrain } from './terrain'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function game(): Game {
  const config: GameConfig = {
    board: { w: 24, h: 24 },
    markers: [{ n: 5, x: 22, y: 2 }],
    terrain: [],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
  }
  let g = newGame(config, [
    { side: 'A', card: raven, models: 1 },
    { side: 'A', card: marine, models: 1 },
    { side: 'B', card: zergling, models: 1 },
  ])
  g = placeUnit(g, 'A-Raven', [{ ...getUnit(g, 'A-Raven').models[0], x: 12, y: 12, rot: 0 }])
  g = placeUnit(g, 'B-Zergling', formation(getUnit(g, 'B-Zergling'), 12, 3, g.config.board))
  return { ...g, phase: 'assault', turn: 'A' }
}

describe('십자(+) 베이스 (밤까마귀)', () => {
  const cross = baseOf(raven)
  const m = { x: 0, y: 0, rot: 0 }
  it('100mm 십자, 막대 너비 가운데 10mm → 끝 3mm', () => {
    expect(cross.a).toBeCloseTo(100 / 25.4 / 2)
    expect(cross.arm).toBeCloseTo(10 / 25.4 / 2)
    expect(cross.tip).toBeCloseTo(3 / 25.4 / 2)
    // 끝에서는 막대 바로 옆(1.5mm 밖)이 베이스 밖, 가운데 근처에서는 같은 자리가 안
    expect(sdPoint(cross.a - 0.01, 1.5 / 25.4 + 0.01, m, cross)).toBeGreaterThan(0)
    expect(sdPoint(0.3, 1.5 / 25.4 + 0.01, m, cross)).toBeLessThan(0)
  })
  it('귀퉁이 빈 곳은 베이스 밖, 막대 위는 안', () => {
    expect(sdPoint(1.2, 1.2, m, cross)).toBeGreaterThan(0)
    expect(sdPoint(1.5, 0.05, m, cross)).toBeLessThan(0)
    expect(sdPoint(3, 0, m, cross)).toBeCloseTo(3 - cross.a)
  })
  it('45° 돌리면 판 위로 뻗는 길이가 줄어든다', () => {
    expect(extent(m, cross).ex).toBeCloseTo(cross.a)
    expect(extent({ ...m, rot: Math.PI / 4 }, cross).ex).toBeLessThan(cross.a)
  })
  it('같은 자리·같은 방향으로 포갠 십자끼리는 겹침', () => {
    expect(baseDist(m, cross, m, cross)).toBeLessThan(-0.05)
    expect(baseDist({ x: 0.01, y: 0, rot: 0 }, cross, m, cross)).toBeLessThan(-0.05)
  })
  it('밤까마귀 둘을 같은 자리에 놓거나 옮길 수 없다', () => {
    const g0 = game()
    let g = newGame(g0.config, [
      { side: 'A', card: raven, models: 1 },
      { side: 'A', card: { ...raven, id: 'Raven2' }, models: 1 },
    ])
    g = placeUnit(g, 'A-Raven', [{ ...getUnit(g, 'A-Raven').models[0], x: 12, y: 12, rot: 0 }])
    const r2 = getUnit(g, 'A-Raven2')
    expect(checkPlacement(g, r2, [{ ...r2.models[0], x: 12, y: 12, rot: 0 }]).ok).toBe(false)
    expect(checkPlacement(g, r2, [{ ...r2.models[0], x: 12.02, y: 12, rot: 0 }]).ok).toBe(false)
    expect(checkPlacement(g, r2, [{ ...r2.models[0], x: 18, y: 12, rot: 0 }]).ok).toBe(true)
  })
  it('원형 베이스와의 거리는 막대 기준', () => {
    const r = baseOf(marine)
    expect(baseDist({ x: 1.2, y: 1.2 }, r, m, cross)).toBeGreaterThan(0)
    expect(baseDist({ x: 2.5, y: 0 }, r, m, cross)).toBeLessThan(0)
    expect(baseDist(m, cross, { x: 5, y: 0 }, r)).toBeCloseTo(5 - cross.a - r.a)
  })
  it('십자끼리: 45° 엇갈려 귀퉁이에 끼면 안 겹친다', () => {
    expect(baseDist(m, cross, { x: 3.2, y: 3.2, rot: 0 }, cross)).toBeGreaterThan(0)
    expect(baseDist(m, cross, { x: 3.5, y: 0, rot: 0 }, cross)).toBeLessThan(0)
  })
  it('아군 모형은 + 를 건드리지 않으면 밤까마귀 아래(귀퉁이)에 놓을 수 있다', () => {
    const g = game()
    const mar = getUnit(g, 'A-Marine')
    const r = baseOf(marine).a
    const off = cross.arm! + r + 0.05
    expect(checkPlacement(g, mar, [{ ...mar.models[0], x: 12 + off, y: 12 + off }]).ok).toBe(true)
    expect(checkPlacement(g, mar, [{ ...mar.models[0], x: 12 + 1.4, y: 12 }]).ok).toBe(false)
  })
})

// 커뮤니티 제보 2026-12-24: '여전히 지형 못 넘어다니는 밤까 베이스'. 지형 겹침을 감싸는 원(지름 100mm)으로 재서
// 십자 막대 사이 빈 귀퉁이까지 베이스로 쳤다. 이제 실제 십자 모양으로 잰다 (4.6: 베이스가 지형과 겹치지 않게 끝나면 된다)
describe('밤까마귀가 지형을 넘어 끝나는 자리 (4.6, 11장 FLYING)', () => {
  const X = Math.PI / 4
  const sq = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]
  function withTerrain(terrain: Terrain[]): Game {
    const g = game()
    return { ...g, phase: 'movement', config: { ...g.config, terrain } }
  }
  const at = (g: Game, x: number, y: number, rot = 0) => [{ ...getUnit(g, 'A-Raven').models[0], x, y, rot }]

  it('크기 2 벽을 넘어 바로 뒤에 끝낸다: X자로 돌리면 막대 사이 빈 곳으로 벽에 바짝 붙는다', () => {
    // 밤까마귀(12,12)에서 오른쪽 벽(x 14~15) 너머로
    const g = withTerrain([{ id: 'w', kind: 'wall', size: 2, poly: sq(14, 6, 15, 12.6) }])
    const r = getUnit(g, 'A-Raven')
    // 벽에서 1.5″: 감싸는 원(반지름 1.97″)으로 재면 막히던 자리
    expect(checkMove(g, r, at(g, 16.5, 9, X))).toEqual({ ok: true })
    // + 자로 두면 왼쪽 막대가 벽에 걸린다
    expect(checkMove(g, r, at(g, 16.5, 9, 0)).ok).toBe(false)
    // 벽 한가운데는 공중이어도 끝낼 수 없다
    expect(checkMove(g, r, at(g, 14.5, 9, X)).ok).toBe(false)
  })

  it('폭 4″ 고지대 지붕 가장자리 가까이에도 X자로 올라선다', () => {
    const roof: Terrain = { id: 'h', kind: 'building', size: 3, top: true, poly: sq(15, 6, 19, 16), access: [{ x: 15, y: 11 }] }
    const g = withTerrain([roof])
    const r = getUnit(g, 'A-Raven')
    expect(checkMove(g, r, at(g, 16.6, 11, X))).toEqual({ ok: true })
    // + 자는 왼쪽 막대가 지붕 밖으로 나간다
    expect(checkMove(g, r, at(g, 16.6, 11, 0)).ok).toBe(false)
  })

  it('크기 0·1 지형 옆도 실제 모양으로: 막대가 안 닿으면 끝낼 수 있다', () => {
    const g = withTerrain([{ id: 'c', kind: 'crates', size: 1, poly: sq(15, 9, 16, 10) }])
    const r = getUnit(g, 'A-Raven')
    // 상자 모서리(15,10)가 + 의 오른쪽 아래 귀퉁이 빈 곳에 들어간다
    expect(overlapsTerrain(g, r, at(g, 14, 11, 0)[0])).toBeNull()
    expect(overlapsTerrain(g, r, at(g, 14, 9.5, 0)[0])).not.toBeNull()
  })

  it('원형 베이스는 그대로 중심 거리로 잰다', () => {
    const g = withTerrain([{ id: 'w', kind: 'wall', size: 2, poly: sq(14, 6, 15, 18) }])
    const mar = getUnit(g, 'A-Marine')
    const r = baseOf(marine).a
    expect(overlapsTerrain(g, mar, { ...mar.models[0], x: 15 + r + 0.05, y: 10 })).toBeNull()
    expect(overlapsTerrain(g, mar, { ...mar.models[0], x: 15 + r - 0.1, y: 10 })).not.toBeNull()
  })

  it('풀숲은 실제로 덮은 것만 밟는다 (귀퉁이 빈 곳은 안 밟음)', () => {
    const g = withTerrain([{ id: 'b', kind: 'grass', size: 2, poly: sq(15, 9, 16, 10) }])
    const r = getUnit(g, 'A-Raven')
    expect(trampledGrass(g, r, r.models[0], at(g, 14, 11, 0))).toEqual([])
    expect(trampledGrass(g, r, r.models[0], at(g, 14, 9.5, 0))).toEqual(['b'])
  })
})

describe('십자 베이스를 돌리며 옮긴 거리 (8.5.3)', () => {
  it('90°마다 같은 모양이라 덜 돌리는 쪽으로 잰다: 60° 돌린 것은 −30° 돌린 것과 같다', () => {
    const s = baseOf(raven)
    const from = { x: 13, y: 15, rot: 0 }
    const a = maxTravel(from, { x: 18.6, y: 15, rot: Math.PI / 3 }, s)
    expect(a).toBeCloseTo(maxTravel(from, { x: 18.6, y: 15, rot: -Math.PI / 6 }, s))
    expect(a).toBeCloseTo(maxTravel(from, { x: 18.6, y: 15, rot: Math.PI / 6 }, s))
    // 90° 돌린 + 는 안 돌린 것과 같다
    expect(maxTravel(from, { x: 18, y: 15, rot: Math.PI / 2 }, s)).toBeCloseTo(5)
  })
})
