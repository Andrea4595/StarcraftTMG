import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { checkMove, checkPlacement, linkClear, defaultTerrain, formation, getUnit, newGame, placeUnit, rangedTargetProblem, travel, type Game, type GameConfig, type Terrain } from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const wall: Terrain = { id: 'w', kind: 'wall', size: 2, poly: [{ x: 6, y: 11.5 }, { x: 18, y: 11.5 }, { x: 18, y: 12.5 }, { x: 6, y: 12.5 }] }
const grass: Terrain = { id: 'g', kind: 'grass', size: 2, poly: [{ x: 1, y: 15 }, { x: 4, y: 15 }, { x: 4, y: 18 }, { x: 1, y: 18 }] }
function game(terrain: Terrain[]): Game {
  const config: GameConfig = {
    board: { w: 24, h: 24 },
    markers: [{ n: 5, x: 22, y: 2 }],
    terrain,
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
  }
  let g = newGame(config, [
    { side: 'A', card: marine, models: 1 },
    { side: 'B', card: zergling, models: 1 },
  ])
  g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 16, g.config.board))
  g = placeUnit(g, 'B-Zergling', formation(getUnit(g, 'B-Zergling'), 12, 8, g.config.board))
  return { ...g, phase: 'assault', turn: 'A' }
}
const rifle = marine.abilities.find((a) => a.kind === 'weapon' && a.stat.rng !== 'E')!

describe('지형', () => {
  it('크기 2 벽은 크기 1·2 모형 사이 시야를 막는다 (완전 엄폐)', () => {
    const g = game([wall])
    expect(rangedTargetProblem(g, getUnit(g, 'A-Marine'), getUnit(g, 'B-Zergling'), rifle as never)?.en).toMatch(/Line of Sight/)
    const open = game([])
    expect(rangedTargetProblem(open, getUnit(open, 'A-Marine'), getUnit(open, 'B-Zergling'), rifle as never)).toBeNull()
  })

  it('벽 위에는 못 서고, 벽을 돌아가면 거리가 늘어난다', () => {
    const g = game([wall])
    const m = getUnit(g, 'A-Marine')
    expect(checkMove(g, m, [{ ...m.models[0], x: 12, y: 12 }]).ok).toBe(false)
    const d = travel(g, m, m.models[0], { ...m.models[0], x: 12, y: 9.8 })
    expect(d).toBeGreaterThan(6.2)
  })

  it('풀숲은 지나가면 없어진다', () => {
    let g = game([grass])
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 2.5, 20, g.config.board))
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 2.5, 13, g.config.board))
    expect(g.config.terrain).toHaveLength(0)
  })

  it('기본 배치는 점대칭이고 진입 경계 6″을 비운다', () => {
    const t = defaultTerrain({ w: 54, h: 36 }, [{ x: 27, y: 18 }])
    expect(t.length).toBeGreaterThan(4)
    expect(t.every((p) => p.poly.every((q) => q.y >= 6 && q.y <= 30))).toBe(true)
  })
})

describe('부쉬 (로스트 템플)', () => {
  it('크기와 상관없이 시야를 가리고, 지형 사이는 3″ 넘게 비운다', async () => {
    const { defaultTerrain, polyDist } = await import('./terrain')
    const ts = defaultTerrain({ w: 54, h: 36 }, [{ x: 27, y: 18 }])
    for (const a of ts) for (const b of ts) if (a !== b) expect(Math.min(...a.poly.map((p) => polyDist(p, b.poly)))).toBeGreaterThan(3)
  })
})

describe('대형 연결선 (4.4)', () => {
  const thin: Terrain = { id: 't', kind: 'wall', size: 2, poly: [{ x: 6, y: 11.8 }, { x: 18, y: 11.8 }, { x: 18, y: 12.2 }, { x: 6, y: 12.2 }] }
  it('벽 건너편 모형은 3″ 안이라도 대형이 아니다', () => {
    const g = game([thin])
    const m = getUnit(g, 'A-Marine')
    const unit = { ...m, models: [m.models[0], { ...m.models[0], id: 999 }] }
    const lead = { ...m.models[0], x: 12, y: 13.2 }
    expect(checkPlacement(g, unit, [lead, { id: 999, x: 12, y: 10.8, rot: lead.rot }]).ok).toBe(false)
    expect(checkPlacement(g, unit, [lead, { id: 999, x: 13.4, y: 13.2, rot: lead.rot }]).ok).toBe(true)
    expect(linkClear(g, unit, lead, { id: 999, x: 12, y: 10.8, rot: lead.rot })).toBe(false)
  })
})
