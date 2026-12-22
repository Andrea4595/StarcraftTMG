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

/** 대칭 짝은 꼴만이 아니라 종류·크기·접근 지점까지 같아야 양쪽 진영이 같은 판을 받는다 (2026-12-22 유불리 측정: 정유 기지 가운데 벽, 연구 시설 가운데 초소 계단) */
describe('지형 대칭: 종류·접근 지점까지', () => {
  const T: Record<string, (p: { x: number; y: number }, w: number, h: number) => { x: number; y: number }> = {
    rot: (p, w, h) => ({ x: w - p.x, y: h - p.y }),
    mirrorY: (p, _w, h) => ({ x: p.x, y: h - p.y }),
    mirrorX: (p, w) => ({ x: w - p.x, y: p.y }),
    transpose: (p) => ({ x: p.y, y: p.x }),
    anti: (p, w, h) => ({ x: w - p.y, y: h - p.x }),
  }
  for (const theme of ['refinery', 'lab'] as const)
    it(theme, () => {
      for (const dep of BATTLEFIELD_CARDS)
        for (const scale of ['skirmish', 'standard'] as const) {
          // 아크로폴리스 표준 연구 시설은 사용자 그림대로 왼쪽에만 문이 있다 (2026-12-21)
          if (theme === 'lab' && dep.id === 'acropolis' && scale === 'standard') continue
          const side = dep.sides[scale]
          const board = { w: side.width, h: side.height }
          const markers = side.markers.map(([n, x, y]) => ({ n, x, y }))
          const zones = side.zones.map((z) => ({ side: z.color === 'red' ? ('B' as const) : ('A' as const), poly: z.points }))
          const syms = symmetriesFor(board, zones)
          if (!syms.length) continue
          for (const seed of [7919, 15838, 23757, 31676, 39595]) {
            const ts = terrainLayout(board, markers, seed, theme, zones).terrain
            const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) < 0.05
            const ok = syms.some((k) => {
              const f = (p: { x: number; y: number }) => T[k](p, board.w, board.h)
              return ts.every((t) =>
                ts.some((u) => u.kind === t.kind && u.size === t.size && t.poly.every((p) => u.poly.some((q) => near(f(p), q))) && (t.access ?? []).every((p) => (u.access ?? []).some((q) => near(f(p), q)))),
              )
            })
            expect(ok, `${theme} ${dep.id} ${scale} ${seed}`).toBe(true)
          }
        }
    }, 60000)
})
