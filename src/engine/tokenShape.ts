/**
 * 긴 직사각형 토큰 (화염 벽·역장 방벽, 둘 다 실측 40×100mm)과 역장 토큰의 모양.
 * 지형 길 찾기(terrain.ts)도 쓰므로 다른 엔진 모듈에 기대지 않는다.
 */
import type { Token } from './types'

type Pt = { x: number; y: number }

/** 긴 토큰 크기 (인치): 짧은 변 w, 긴 변 l */
export const LONG_TOKEN = { w: 40 / 25.4, l: 100 / 25.4 }
/** 둥근 토큰 반지름 (파수기 역장 등) */
export const ROUND_TOKEN_R = 0.6

/** 직사각형으로 다루는 토큰: 화염 벽, 역장 방벽 */
export const isLongToken = (t: Pick<Token, 'kind' | 'wall'>) => t.kind === 'fireWall' || (t.kind === 'forceField' && !!t.wall)

/** 긴 토큰의 네 꼭짓점 (긴 축이 rot 방향) */
export function longCorners(t: { x: number; y: number; rot?: number }): Pt[] {
  const r = t.rot ?? 0
  const ux = Math.cos(r)
  const uy = Math.sin(r)
  const hl = LONG_TOKEN.l / 2
  const hw = LONG_TOKEN.w / 2
  return [
    [hl, hw],
    [-hl, hw],
    [-hl, -hw],
    [hl, -hw],
  ].map(([a, b]) => ({ x: t.x + ux * a - uy * b, y: t.y + uy * a + ux * b }))
}

/** 점에서 긴 토큰까지 거리 (안이면 0) */
export function longDist(t: { x: number; y: number; rot?: number }, p: Pt): number {
  const r = t.rot ?? 0
  const dx = p.x - t.x
  const dy = p.y - t.y
  const a = Math.abs(dx * Math.cos(r) + dy * Math.sin(r)) - LONG_TOKEN.l / 2
  const b = Math.abs(-dx * Math.sin(r) + dy * Math.cos(r)) - LONG_TOKEN.w / 2
  return Math.hypot(Math.max(0, a), Math.max(0, b))
}

/** 점에서 토큰 가장자리까지 거리 (둥근 토큰은 반지름을 뺀다, 안이면 0 이하) */
export function tokenEdgeDist(t: Token, p: Pt): number {
  return isLongToken(t) ? longDist(t, p) : Math.hypot(p.x - t.x, p.y - t.y) - ROUND_TOKEN_R
}

/** 선분 a→b가 토큰에서 가장 가까울 때 거리 (0.2″ 간격으로 잰다) */
export function segTokenDist(t: Token, a: Pt, b: Pt): number {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.2))
  let d = Infinity
  for (let k = 0; k <= n; k++) d = Math.min(d, tokenEdgeDist(t, { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }))
  return d
}

/**
 * 길 찾기용: 토큰을 원 여러 개로 바꾼다 (대표 모형 중심이 들어갈 수 없는 원). own = 움직이는 모형 반지름.
 * 긴 토큰은 긴 축을 따라 0.5″마다 원을 둔다
 */
export function tokenCircles(t: Token, own: number): { x: number; y: number; r: number }[] {
  if (!isLongToken(t)) return [{ x: t.x, y: t.y, r: ROUND_TOKEN_R + own }]
  const r = LONG_TOKEN.w / 2 + own
  const ux = Math.cos(t.rot ?? 0)
  const uy = Math.sin(t.rot ?? 0)
  const n = Math.ceil(LONG_TOKEN.l / 0.5)
  return Array.from({ length: n + 1 }, (_, k) => {
    const s = -LONG_TOKEN.l / 2 + (LONG_TOKEN.l * k) / n
    return { x: t.x + ux * s, y: t.y + uy * s, r }
  })
}
