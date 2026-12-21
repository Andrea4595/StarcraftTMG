import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { raven } from '../data/terran/units/raven'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { baseDist, baseOf, checkPlacement, extent, formation, getUnit, newGame, placeUnit, sdPoint, type Game, type GameConfig } from '.'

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
