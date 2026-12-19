import { describe, expect, it } from 'vitest'
import { BATTLEFIELD_CARDS } from '../data/scenario'
import { symmetriesFor, terrainLayout } from './terrain'

/** 배치 구역끼리 맞바꾸는 대칭이면, 지형도 그 대칭으로 자기 자신과 같다 (양쪽이 같은 지형을 받는다) */
describe('지형 대칭은 배치 구역에 맞춘다', () => {
  for (const dep of BATTLEFIELD_CARDS)
    for (const scale of ['skirmish', 'standard'] as const) {
      const side = (dep.sides as Record<string, (typeof dep.sides)['standard'] | undefined>)[scale]
      if (!side) continue
      it(`${dep.id} ${scale}`, () => {
        const board = { w: side.width, h: side.height }
        const markers = side.markers.map(([n, x, y]) => ({ n, x, y }))
        const zones = side.zones.map((z) => ({ side: z.color === 'red' ? ('B' as const) : ('A' as const), poly: z.points }))
        const syms = symmetriesFor(board, zones)
        // 구역 자체가 비대칭인 전장(시험장 standard: 적색 양옆, 청색 위)은 맞바꾸는 대칭이 없다
        if (!syms.length) return
        const T: Record<string, (p: { x: number; y: number }) => { x: number; y: number }> = {
          rot: (p) => ({ x: board.w - p.x, y: board.h - p.y }),
          mirrorY: (p) => ({ x: p.x, y: board.h - p.y }),
          mirrorX: (p) => ({ x: board.w - p.x, y: p.y }),
          transpose: (p) => ({ x: p.y, y: p.x }),
          anti: (p) => ({ x: board.w - p.y, y: board.h - p.x }),
        }
        for (const seed of [3, 11, 29]) {
          const pts = terrainLayout(board, markers, seed, 'lostTemple', zones).terrain.flatMap((t) => t.poly)
          const has = (p: { x: number; y: number }) => pts.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.05)
          expect(syms.some((k) => pts.every((p) => has(T[k](p))))).toBe(true)
        }
      })
    }
})
