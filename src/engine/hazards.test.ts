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
