import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { autoTurret } from '../data/terran/units/autoTurret'
import { MISSION_CARDS } from '../data/scenario'
import { hazardHit, hazardsFor, newGame, placeUnit, type Game, type GameConfig } from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 30, h: 30 },
  markers: [{ n: 5, x: 15, y: 28 }],
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'T', race: 'Terran' } },
}

function setup(phase: Game['phase']): Game {
  let g = newGame(config, [
    { side: 'B', card: marine, models: 1 },
    { side: 'A', card: autoTurret, models: 1 },
  ])
  g = placeUnit(g, g.units[0].uid, [{ ...g.units[0].models[0], x: 5, y: 5 }])
  g = placeUnit(g, g.units[1].uid, [{ ...g.units[1].models[0], x: 20, y: 20 }])
  return { ...g, phase, tokens: [{ kind: 'fireWall', side: 'A', x: 10, y: 5, rot: Math.PI / 2 }] }
}

describe('위험 범위 미리 보기', () => {
  it('공세 단계: 화염 벽과 자동 포탑 경계 사격 8″', () => {
    const g = setup('assault')
    const hs = hazardsFor(g, g.units[0])
    expect(hs.map((h) => h.kind).sort()).toEqual(['fireWall', 'reaction'])
    expect(hs.find((h) => h.kind === 'reaction')!.range).toBe(8)
  })
  it('이동 단계에는 경계 사격이 없다 (공세 단계 반응)', () => {
    const g = setup('movement')
    expect(hazardsFor(g, g.units[0]).map((h) => h.kind)).toEqual(['fireWall'])
  })
  it('고스트 자리가 걸리는지: 포탑 8″ 안, 화염 벽 1″ 안·지나감', () => {
    const g = setup('assault')
    const u = g.units[0]
    const [fw, ow] = [hazardsFor(g, u).find((h) => h.kind === 'fireWall')!, hazardsFor(g, u).find((h) => h.kind === 'reaction')!]
    const at = (x: number, y: number) => [{ ...u.models[0], x, y }]
    expect(hazardHit(g, u, ow, at(14, 14))).toBe(true)
    expect(hazardHit(g, u, ow, at(5, 9))).toBe(false)
    expect(hazardHit(g, u, fw, at(10, 8.5))).toBe(true)
    expect(hazardHit(g, u, fw, at(5, 12))).toBe(false)
  })
})

describe('놓기 전 범위 (사보타주 드론·화염 벽)', () => {
  it('드론: 놓일 자리 3″ 안 유닛이 걸린다, 화염 벽은 1″ 범위만', async () => {
    const { sabotageDrone } = await import('../data/terran/units/sabotageDrone')
    const { pickBlast } = await import('.')
    const g = setup('movement')
    const ghost = { ...g.units[1], card: sabotageDrone, base: { a: 0.5, b: 0.5 }, r: 0.5, models: [] }
    const near = pickBlast(g, ghost, { x: 5, y: 8 }, false)!
    expect(near.h.range).toBe(3)
    expect(near.caught.map((u) => u.uid)).toEqual([g.units[0].uid])
    expect(pickBlast(g, ghost, { x: 15, y: 12 }, false)!.caught).toEqual([])
    expect(pickBlast(g, g.units[1], { x: 5, y: 8 }, false)).toBeNull()
    const fw = pickBlast(g, g.units[1], { x: 5, y: 8, rot: 1 }, true)!
    expect(fw.h.token?.rot).toBe(1)
    expect(fw.h.range).toBe(1)
  })
})
