import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { MISSION_CARDS } from '../data/scenario'
import { FIRE_WALL, fireWallOutline, fireWallDist, getUnit, newGame, placeUnit, speedOf, triggerTokens, updateUnit, type Game, type GameConfig } from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 24, h: 24 },
  markers: [{ n: 5, x: 12, y: 22 }],
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'T', race: 'Terran' } },
}


describe('화염 벽 토큰 (40×100mm 타원)', () => {
  it('크기는 1.57″×3.94″ 타원', () => {
    const c = fireWallOutline({ x: 10, y: 10, rot: 0 })
    const xs = c.map((p) => p.x)
    const ys = c.map((p) => p.y)
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(FIRE_WALL.l, 3)
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(FIRE_WALL.w, 3)
  })
  it('거리는 타원 가장자리에서 잰다 (긴 축 끝과 옆, 모서리 쪽은 직사각형보다 멀다)', () => {
    const tk = { x: 10, y: 10, rot: 0 }
    const base = { a: 0.5, b: 0.5 }
    // 긴 축 끝에서 1″ 떨어진 모형 (가장자리까지 1″)
    expect(fireWallDist({ id: 1, x: 10 + FIRE_WALL.l / 2 + 1.5, y: 10 }, base, tk)).toBeCloseTo(1, 1)
    // 옆으로 같은 중심 거리면 더 멀다
    expect(fireWallDist({ id: 1, x: 10, y: 10 + FIRE_WALL.l / 2 + 1.5 }, base, tk)).toBeGreaterThan(1.5)
    expect(fireWallDist({ id: 1, x: 10, y: 10 }, base, tk)).toBeLessThan(0)
    // 직사각형이면 꼭짓점에 붙는 자리: 타원이라 떨어져 있다
    const corner = { id: 1, x: 10 + FIRE_WALL.l / 2 + 0.3, y: 10 + FIRE_WALL.w / 2 + 0.3 }
    expect(fireWallDist(corner, base, tk)).toBeGreaterThan(0.3)
  })
  // 실제 해병 (단일 모형 속도 = 이동 + 대형). 속도를 mods로 맞춘다
  const walker = (spd: number): Game => {
    let g = newGame(config, [{ side: 'B', card: marine, models: 1 }])
    const u = g.units[0]
    g = placeUnit(g, u.uid, [{ ...u.models[0], x: 10, y: 14 }])
    const base = speedOf(getUnit(g, u.uid))
    g = updateUnit(g, u.uid, { mods: [{ stat: 'spd', x: spd - base }] } as never)
    return { ...g, tokens: [{ kind: 'fireWall', side: 'A', x: 10, y: 10, rot: 0 }] }
  }
  it('대표 모형 경로가 토큰을 지나면 터진다 (돌아갈 거리가 없을 때)', () => {
    const g = walker(8)
    const r = triggerTokens(g, g.units[0].uid, [{ x: 10, y: 6 }])
    expect(r.game.log.filter((l) => l.ko.startsWith('화염 벽')).length).toBe(1)
    expect(r.game.tokens?.length ?? 0).toBe(0)
  })
  it('속도 안에서 돌아갈 수 있으면 돌아간 길로 본다', () => {
    const g = walker(14)
    const r = triggerTokens(g, g.units[0].uid, [{ x: 10, y: 6 }])
    expect(r.game.log.filter((l) => l.ko.startsWith('화염 벽')).length).toBe(0)
  })
})
