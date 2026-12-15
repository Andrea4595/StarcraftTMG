/**
 * 베이스 모양과 거리 (기본 규칙서 2.3, 4.1). 규칙은 베이스만 보고, 거리는 두 베이스의 가장 가까운 지점 사이를 잰다.
 * 원형 베이스는 a = b, 타원형 베이스는 a = 긴 쪽 절반(모형이 바라보는 방향 rot), b = 짧은 쪽 절반. 단위는 인치.
 */
import type { UnitCard } from '../types'

export interface Base {
  a: number
  b: number
}

/** 위치와 방향만 있으면 된다 (Model과 같은 모양) */
export interface Placed {
  x: number
  y: number
  rot?: number
}

const MM = 25.4

/** 카드의 베이스 크기를 인치 반지름으로. 십자 베이스는 아직 바깥 원으로 근사한다 */
export function baseOf(card: UnitCard): Base {
  const s = card.baseSize
  if (s.shape === 'circle') return { a: s.diameterMm / MM / 2, b: s.diameterMm / MM / 2 }
  if (s.shape === 'oval') return { a: Math.max(s.widthMm, s.lengthMm) / MM / 2, b: Math.min(s.widthMm, s.lengthMm) / MM / 2 }
  const d = Math.max(s.widthMm, s.lengthMm) / MM / 2
  return { a: d, b: d }
}

export const isRound = (s: Base) => Math.abs(s.a - s.b) < 1e-9

/** 베이스를 감싸는 원의 반지름 */
export const boundR = (s: Base) => Math.max(s.a, s.b)

/** 판의 x·y 방향으로 베이스가 중심에서 뻗는 길이 */
export function extent(m: Placed, s: Base): { ex: number; ey: number } {
  if (isRound(s)) return { ex: s.a, ey: s.a }
  const c = Math.cos(m.rot ?? 0)
  const n = Math.sin(m.rot ?? 0)
  return { ex: Math.hypot(s.a * c, s.b * n), ey: Math.hypot(s.a * n, s.b * c) }
}

/** 베이스 테두리 위의 점 (매개변수 t, 라디안) */
export function rimPoint(m: Placed, s: Base, t: number): { x: number; y: number } {
  const lx = s.a * Math.cos(t)
  const ly = s.b * Math.sin(t)
  const c = Math.cos(m.rot ?? 0)
  const n = Math.sin(m.rot ?? 0)
  return { x: m.x + lx * c - ly * n, y: m.y + lx * n + ly * c }
}

/** 점에서 베이스 테두리까지의 부호 있는 거리 (안쪽이면 음수) */
export function sdPoint(px: number, py: number, m: Placed, s: Base): number {
  const dx = px - m.x
  const dy = py - m.y
  if (isRound(s)) return Math.hypot(dx, dy) - s.a
  const c = Math.cos(m.rot ?? 0)
  const n = Math.sin(m.rot ?? 0)
  // 베이스 좌표계로 돌린다
  const lx = Math.abs(dx * c + dy * n)
  const ly = Math.abs(-dx * n + dy * c)
  const { a, b } = s
  // 타원 위 가장 가까운 점 (반복 근사, 몇 번이면 충분히 수렴한다)
  let tx = 0.70710678
  let ty = 0.70710678
  for (let i = 0; i < 6; i++) {
    const x = a * tx
    const y = b * ty
    const ex = ((a * a - b * b) * tx ** 3) / a
    const ey = ((b * b - a * a) * ty ** 3) / b
    const rx = x - ex
    const ry = y - ey
    const qx = lx - ex
    const qy = ly - ey
    const r = Math.hypot(rx, ry)
    const q = Math.hypot(qx, qy) || 1e-12
    tx = Math.min(1, Math.max(0, ((qx * r) / q + ex) / a))
    ty = Math.min(1, Math.max(0, ((qy * r) / q + ey) / b))
    const t = Math.hypot(tx, ty)
    tx /= t
    ty /= t
  }
  const d = Math.hypot(lx - a * tx, ly - b * ty)
  const inside = (lx / a) ** 2 + (ly / b) ** 2 < 1
  return inside ? -d : d
}

const SAMPLES = 48

/** 테두리를 돌며 f가 가장 작은(또는 큰) 곳을 찾고, 그 근처를 좁혀 다듬는다 */
function rimExtreme(m: Placed, s: Base, f: (p: { x: number; y: number }) => number, sign: 1 | -1): number {
  let bestT = 0
  let best = Infinity
  for (let k = 0; k < SAMPLES; k++) {
    const t = (k / SAMPLES) * Math.PI * 2
    const v = sign * f(rimPoint(m, s, t))
    if (v < best) {
      best = v
      bestT = t
    }
  }
  let lo = bestT - (Math.PI * 2) / SAMPLES
  let hi = bestT + (Math.PI * 2) / SAMPLES
  for (let i = 0; i < 24; i++) {
    const m1 = lo + (hi - lo) / 3
    const m2 = hi - (hi - lo) / 3
    if (sign * f(rimPoint(m, s, m1)) < sign * f(rimPoint(m, s, m2))) hi = m2
    else lo = m1
  }
  const t = (lo + hi) / 2
  return sign * Math.min(best, sign * f(rimPoint(m, s, t)))
}

/** 두 베이스 가장자리 사이 거리 (4.1). 겹치면 음수 */
export function baseDist(m: Placed, s: Base, n: Placed, t: Base): number {
  if (isRound(s) && isRound(t)) return Math.hypot(m.x - n.x, m.y - n.y) - s.a - t.a
  if (isRound(s)) return sdPoint(m.x, m.y, n, t) - s.a
  if (isRound(t)) return sdPoint(n.x, n.y, m, s) - t.a
  return rimExtreme(m, s, (p) => sdPoint(p.x, p.y, n, t), 1)
}

/** 베이스 m의 가장 먼 지점이 베이스 lead 가장자리에서 떨어진 거리 ('완전히 들어온' 판정, 4.2) */
export function farthestFrom(m: Placed, s: Base, lead: Placed, ls: Base): number {
  if (isRound(s) && isRound(ls)) return Math.hypot(m.x - lead.x, m.y - lead.y) + s.a - ls.a
  return rimExtreme(m, s, (p) => sdPoint(p.x, p.y, lead, ls), -1)
}

/** 베이스의 어느 부분이든 옮겨 간 가장 긴 거리 (8.5.3: 대표 모형 베이스의 어느 부분도 속도보다 멀리 가지 않는다) */
export function maxTravel(from: Placed, to: Placed, s: Base): number {
  const straight = Math.hypot(to.x - from.x, to.y - from.y)
  if (isRound(s) || (from.rot ?? 0) === (to.rot ?? 0)) return straight
  let best = straight
  for (let k = 0; k < SAMPLES; k++) {
    const t = (k / SAMPLES) * Math.PI * 2
    const p = rimPoint(from, s, t)
    const q = rimPoint(to, s, t)
    best = Math.max(best, Math.hypot(q.x - p.x, q.y - p.y))
  }
  return best
}
