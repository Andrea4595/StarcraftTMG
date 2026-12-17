import { describe, expect, it } from 'vitest'
import { FIRE_WALL, fireWallCorners, fireWallDist, triggerTokens, type Game } from '.'

const g0 = { units: [], tokens: [] } as unknown as Game

describe('화염 벽 토큰 (40×100mm)', () => {
  it('크기는 1.57″×3.94″ 직사각형', () => {
    const c = fireWallCorners({ x: 10, y: 10, rot: 0 })
    const xs = c.map((p) => p.x)
    const ys = c.map((p) => p.y)
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(FIRE_WALL.l, 3)
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(FIRE_WALL.w, 3)
  })
  it('거리는 직사각형 가장자리에서 잰다 (긴 축 끝과 옆)', () => {
    const tk = { x: 10, y: 10, rot: 0 }
    const base = { a: 0.5, b: 0.5 }
    // 긴 축 끝에서 1″ 떨어진 모형 (가장자리까지 1″)
    expect(fireWallDist({ id: 1, x: 10 + FIRE_WALL.l / 2 + 1.5, y: 10 }, base, tk)).toBeCloseTo(1, 1)
    // 옆으로 같은 중심 거리면 더 멀다
    expect(fireWallDist({ id: 1, x: 10, y: 10 + FIRE_WALL.l / 2 + 1.5 }, base, tk)).toBeGreaterThan(1.5)
    expect(fireWallDist({ id: 1, x: 10, y: 10 }, base, tk)).toBeLessThan(0)
  })
  it('대표 모형 경로가 토큰을 지나면 터진다', () => {
    const unit = { uid: 'u', side: 'B', base: { a: 0.5, b: 0.5 }, models: [{ id: 1, x: 10, y: 14 }] }
    const g = { ...g0, units: [unit], tokens: [{ kind: 'fireWall', side: 'A', x: 10, y: 10, rot: 0 }] } as unknown as Game
    const r = triggerTokens(g, 'u', [{ x: 10, y: 6 }])
    expect(r.lines.length).toBe(1)
    expect(r.game.tokens?.length ?? 0).toBe(0)
  })
})
