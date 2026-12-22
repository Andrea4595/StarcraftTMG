/**
 * 긴 타원형 토큰 (화염 벽·역장 방벽, 둘 다 실측 40×100mm 타원)과 역장 토큰의 모양.
 * 지형 길 찾기(terrain.ts)도 쓰므로 베이스 모양(shape.ts) 말고는 다른 엔진 모듈에 기대지 않는다.
 */
import type { Token } from './types'
import { sdPoint, type Base } from './shape'

type Pt = { x: number; y: number }

/** 긴 토큰 크기 (인치): 짧은 변 w, 긴 변 l */
export const LONG_TOKEN = { w: 40 / 25.4, l: 100 / 25.4 }
/** 긴 토큰을 타원형 베이스로 본 모양 (a = 긴 쪽 절반, rot 방향) */
export const LONG_BASE: Base = { a: LONG_TOKEN.l / 2, b: LONG_TOKEN.w / 2 }
/** 둥근 토큰 반지름 (파수기 역장 등) */
export const ROUND_TOKEN_R = 0.6

/** 긴 타원으로 다루는 토큰: 화염 벽, 역장 방벽 */
export const isLongToken = (t: Pick<Token, 'kind' | 'wall'>) => t.kind === 'fireWall' || (t.kind === 'forceField' && !!t.wall)

/** 긴 토큰 테두리 위의 점 n개 (그리기, '완전히 안' 검사용). 0번은 긴 축 rot 방향 끝 */
export function longOutline(t: { x: number; y: number; rot?: number }, n = 24): Pt[] {
  const c = Math.cos(t.rot ?? 0)
  const s = Math.sin(t.rot ?? 0)
  return Array.from({ length: n }, (_, k) => {
    const q = (k * Math.PI * 2) / n
    const lx = LONG_BASE.a * Math.cos(q)
    const ly = LONG_BASE.b * Math.sin(q)
    return { x: t.x + lx * c - ly * s, y: t.y + lx * s + ly * c }
  })
}

/** 점에서 긴 토큰까지 거리 (안이면 0) */
export function longDist(t: { x: number; y: number; rot?: number }, p: Pt): number {
  return Math.max(0, sdPoint(p.x, p.y, t, LONG_BASE))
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
 * 긴 토큰은 긴 축을 따라 0.5″마다 원을 두고, 반지름은 그 점에서 타원 테두리까지 가장 가까운 거리로 잡는다
 */
export function tokenCircles(t: Token, own: number): { x: number; y: number; r: number }[] {
  if (!isLongToken(t)) return [{ x: t.x, y: t.y, r: ROUND_TOKEN_R + own }]
  const { a, b } = LONG_BASE
  const ux = Math.cos(t.rot ?? 0)
  const uy = Math.sin(t.rot ?? 0)
  // 원 중심은 타원의 가운데 뼈대 |s| ≤ (a² − b²)/a 위에 둔다. 양 끝 원(반지름 b²/a)이 타원 끝에 꼭 닿는다
  const e = a * a - b * b
  const m = e / a
  const n = Math.ceil((2 * m) / 0.4)
  return Array.from({ length: n + 1 }, (_, k) => {
    const s = -m + (2 * m * k) / n
    // 긴 축 위 점 (s, 0)에서 타원 테두리까지 가장 가까운 거리
    const d = b * Math.sqrt(Math.max(0, 1 - (s * s) / e))
    return { x: t.x + ux * s, y: t.y + uy * s, r: d + own }
  })
}
