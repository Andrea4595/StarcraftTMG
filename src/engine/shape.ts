/**
 * 베이스 모양과 거리 (기본 규칙서 2.3, 4.1). 규칙은 베이스만 보고, 거리는 두 베이스의 가장 가까운 지점 사이를 잰다.
 * 원형 베이스는 a = b, 타원형 베이스는 a = 긴 쪽 절반(모형이 바라보는 방향 rot), b = 짧은 쪽 절반. 단위는 인치.
 */
import type { UnitCard } from '../types'

export interface Base {
  a: number
  b: number
  /**
   * 십자(+) 베이스(밤까마귀)의 막대 절반 너비 (가운데). 있으면 a = b = 막대 절반 길이이고,
   * 네 귀퉁이 빈 곳에는 다른 모형이 들어갈 수 있다
   */
  arm?: number
  /** 십자 막대 끝의 절반 너비 (가운데에서 끝으로 갈수록 좁아진다). 없으면 arm과 같다 */
  tip?: number
}

/** 위치와 방향만 있으면 된다 (Model과 같은 모양) */
export interface Placed {
  x: number
  y: number
  rot?: number
}

const MM = 25.4

/** 십자 베이스 막대 너비(mm): 가운데 10mm에서 끝 3mm까지 좁아진다 (사용자 실측 2026-12-18). 카드 데이터에는 바깥 크기만 있다 */
export const CROSS_CENTER_MM = 10
export const CROSS_TIP_MM = 3

/** 카드의 베이스 크기를 인치 반지름으로 */
export function baseOf(card: UnitCard): Base {
  const s = card.baseSize
  if (s.shape === 'circle') return { a: s.diameterMm / MM / 2, b: s.diameterMm / MM / 2 }
  if (s.shape === 'oval') return { a: Math.max(s.widthMm, s.lengthMm) / MM / 2, b: Math.min(s.widthMm, s.lengthMm) / MM / 2 }
  const d = Math.max(s.widthMm, s.lengthMm) / MM / 2
  return { a: d, b: d, arm: CROSS_CENTER_MM / MM / 2, tip: CROSS_TIP_MM / MM / 2 }
}

export const isCross = (s: Base): s is Base & { arm: number } => s.arm !== undefined
export const isRound = (s: Base) => !isCross(s) && Math.abs(s.a - s.b) < 1e-9

/** 베이스 안에 늘 들어가는 원의 반지름 (지나가는 길을 막는지 어림할 때) */
export const innerR = (s: Base) => (isCross(s) ? Math.min(s.arm, s.tip ?? s.arm) : Math.min(s.a, s.b))

/**
 * 십자 베이스 외곽선의 꼭짓점 12개 (베이스 좌표계, 반시계 방향, 오른쪽 막대 끝 아래 모서리부터).
 * 막대는 가운데 절반 너비 arm에서 끝 tip까지 곧게 좁아지고, 두 막대 테두리가 만나는 곳이 안쪽 모서리다
 */
const crossCache = new WeakMap<Base, [number, number][]>()
function crossLocal(s: Base & { arm: number }): [number, number][] {
  const hit = crossCache.get(s)
  if (hit) return hit
  const L = s.a
  const w = s.tip ?? s.arm
  const k = (s.arm - w) / L
  const c = s.arm / (1 + k)
  const v: [number, number][] = [
    [L, -w], [L, w], [c, c], [w, L], [-w, L], [-c, c],
    [-L, w], [-L, -w], [-c, -c], [-w, -L], [w, -L], [c, -c],
  ]
  crossCache.set(s, v)
  return v
}

/** 다각형(베이스 좌표계)까지 부호 있는 거리 (안쪽이면 음수) */
function sdPoly(x: number, y: number, v: [number, number][]): number {
  let d = Infinity
  let inside = false
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const [ax, ay] = v[j]
    const [bx, by] = v[i]
    const ex = bx - ax
    const ey = by - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)))
    d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t))
    if (ay > y !== by > y && x < ax + ((y - ay) * ex) / ey) inside = !inside
  }
  return inside ? -d : d
}

const toBoard = (m: Placed, lx: number, ly: number) => {
  const c = Math.cos(m.rot ?? 0)
  const n = Math.sin(m.rot ?? 0)
  return { x: m.x + lx * c - ly * n, y: m.y + lx * n + ly * c }
}

/** 십자 베이스 외곽선 위 점들 (꼭짓점 + 각 변을 per등분) */
function crossOutline(m: Placed, s: Base & { arm: number }, per = 4): { x: number; y: number }[] {
  const v = crossLocal(s)
  const out: { x: number; y: number }[] = []
  for (let i = 0; i < v.length; i++) {
    const [ax, ay] = v[i]
    const [bx, by] = v[(i + 1) % v.length]
    for (let k = 0; k < per; k++) out.push(toBoard(m, ax + ((bx - ax) * k) / per, ay + ((by - ay) * k) / per))
  }
  return out
}

/**
 * 베이스 테두리 위 점들 (간격 step″ 안팎). 원형이 아닌 베이스(타원·십자)가 지형과 겹치는지 실제 모양으로 잴 때 쓴다
 */
export function outlinePoints(m: Placed, s: Base, step = 0.1): { x: number; y: number }[] {
  if (isCross(s)) {
    const v = crossLocal(s)
    const out: { x: number; y: number }[] = []
    for (let i = 0; i < v.length; i++) {
      const [ax, ay] = v[i]
      const [bx, by] = v[(i + 1) % v.length]
      const per = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step))
      for (let k = 0; k < per; k++) out.push(toBoard(m, ax + ((bx - ax) * k) / per, ay + ((by - ay) * k) / per))
    }
    return out
  }
  const n = Math.max(SAMPLES, Math.ceil((Math.PI * 2 * boundR(s)) / step))
  return Array.from({ length: n }, (_, k) => rimPoint(m, s, (k / n) * Math.PI * 2))
}

/**
 * 그림용: 십자 외곽선을 pad만큼 키운 SVG path (베이스 좌표계, 중심 0,0).
 * 키운 모양도 중심에서 보이는 모양(별 모양)이라, 각도마다 거리가 pad인 곳을 찾아 잇는다
 */
export function crossPath(s: Base & { arm: number }, pad = 0): string {
  const f = (x: number) => +x.toFixed(3)
  if (!pad) return crossLocal(s).map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join('') + 'Z'
  const o = { x: 0, y: 0, rot: 0 }
  const N = 240
  const parts: string[] = []
  for (let k = 0; k < N; k++) {
    const t = (k / N) * Math.PI * 2
    const c = Math.cos(t)
    const n = Math.sin(t)
    let lo = 0
    let hi = Math.hypot(s.a, s.arm) + pad
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2
      if (sdPoint(mid * c, mid * n, o, s) < pad) lo = mid
      else hi = mid
    }
    parts.push(`${k ? 'L' : 'M'}${f(lo * c)} ${f(lo * n)}`)
  }
  return parts.join('') + 'Z'
}

/** 베이스를 감싸는 원의 반지름 */
export const boundR = (s: Base) => Math.max(s.a, s.b)

/** 판의 x·y 방향으로 베이스가 중심에서 뻗는 길이 */
export function extent(m: Placed, s: Base): { ex: number; ey: number } {
  if (isRound(s)) return { ex: s.a, ey: s.a }
  const c = Math.cos(m.rot ?? 0)
  const n = Math.sin(m.rot ?? 0)
  if (isCross(s)) {
    let ex = 0
    let ey = 0
    for (const [x, y] of crossLocal(s)) {
      ex = Math.max(ex, Math.abs(x * c - y * n))
      ey = Math.max(ey, Math.abs(x * n + y * c))
    }
    return { ex, ey }
  }
  return { ex: Math.hypot(s.a * c, s.b * n), ey: Math.hypot(s.a * n, s.b * c) }
}

/** 베이스 테두리 위의 점 (매개변수 t, 라디안) */
export function rimPoint(m: Placed, s: Base, t: number): { x: number; y: number } {
  if (isCross(s)) {
    // 외곽선 둘레를 t에 비례해 걷는다 (t = 0은 오른쪽 막대 끝 가운데)
    const v = crossLocal(s)
    const lens = v.map(([ax, ay], i) => Math.hypot(v[(i + 1) % v.length][0] - ax, v[(i + 1) % v.length][1] - ay))
    const P = lens.reduce((x, y) => x + y, 0)
    let d = ((((t / (Math.PI * 2)) % 1) + 1) % 1) * P + (s.tip ?? s.arm)
    for (let i = 0; ; i = (i + 1) % v.length) {
      if (d <= lens[i]) {
        const [ax, ay] = v[i]
        const [bx, by] = v[(i + 1) % v.length]
        return toBoard(m, ax + ((bx - ax) * d) / lens[i], ay + ((by - ay) * d) / lens[i])
      }
      d -= lens[i]
    }
  }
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
  if (isCross(s)) {
    const x = dx * c + dy * n
    const y = -dx * n + dy * c
    return sdPoly(x, y, crossLocal(s))
  }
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
  if (isCross(s) || isCross(t)) return crossDist(m, s, n, t)
  if (isRound(s) && isRound(t)) return Math.hypot(m.x - n.x, m.y - n.y) - s.a - t.a
  if (isRound(s)) return sdPoint(m.x, m.y, n, t) - s.a
  if (isRound(t)) return sdPoint(n.x, n.y, m, s) - t.a
  const g = twinGap(m, s, n, t)
  if (g !== null && g >= 0) return g
  return rimExtreme(m, s, (p) => sdPoint(p.x, p.y, n, t), 1)
}

/**
 * 같은 모양·같은 방향 타원 둘(한 유닛의 모형끼리 등) 사이 거리: 한 타원을 다른 쪽으로 옮긴 차이가
 * 두 배 크기 타원(민코프스키 차)이므로, 중심끼리 벡터가 그 타원에서 떨어진 거리가 곧 베이스 거리다.
 * 겹치면 음수(겹친 정도는 테두리 기준과 다를 수 있다). 해당하지 않으면 null
 */
function twinGap(m: Placed, s: Base, n: Placed, t: Base): number | null {
  if (isCross(s) || isCross(t) || s.a !== t.a || s.b !== t.b || (m.rot ?? 0) !== (n.rot ?? 0)) return null
  return sdPoint(n.x, n.y, m, { a: 2 * s.a, b: 2 * s.b })
}

/**
 * baseDist(m, s, n, t) >= gap 인지. 감싸는 원·안쪽 원으로 먼저 가르고 애매할 때만 정확히 잰다
 * (타원끼리 거리는 비싸서, 대형 짜기처럼 후보 자리를 수백 번 재는 곳에서 쓴다)
 */
export function baseApart(m: Placed, s: Base, n: Placed, t: Base, gap: number): boolean {
  if (!isCross(s) && !isCross(t) && !(isRound(s) && isRound(t))) {
    const c = Math.hypot(m.x - n.x, m.y - n.y)
    if (c - boundR(s) - boundR(t) >= gap) return true
    if (c - innerR(s) - innerR(t) < gap) return false
    const g = twinGap(m, s, n, t)
    if (g !== null && gap >= 0) return g >= gap
  }
  return baseDist(m, s, n, t) >= gap
}

/** 십자 베이스가 낀 거리: 원과는 정확히, 그 밖에는 외곽선 점과 상대 베이스의 거리로 */
function crossDist(m: Placed, s: Base, n: Placed, t: Base): number {
  if (isRound(t)) return sdPoint(n.x, n.y, m, s) - t.a
  if (isRound(s)) return sdPoint(m.x, m.y, n, t) - s.a
  // 타원 쪽 테두리는 매끄러우니 그쪽을 돌며 십자까지 잰다
  if (!isCross(t)) return rimExtreme(n, t, (p) => sdPoint(p.x, p.y, m, s), 1)
  if (!isCross(s)) return rimExtreme(m, s, (p) => sdPoint(p.x, p.y, n, t), 1)
  // 십자끼리: 서로의 외곽선 점에서 상대까지 (다각형 사이 가장 가까운 곳은 한쪽 꼭짓점에 있다)
  let best = Infinity
  for (const p of crossOutline(m, s, 6)) best = Math.min(best, sdPoint(p.x, p.y, n, t))
  for (const p of crossOutline(n, t, 6)) best = Math.min(best, sdPoint(p.x, p.y, m, s))
  // 외곽선이 서로 딱 포개지면(같은 자리·같은 방향) 점들이 모두 상대 테두리 위라 0이 나온다: 중심도 잰다
  best = Math.min(best, sdPoint(m.x, m.y, n, t), sdPoint(n.x, n.y, m, s))
  return best
}

/** 베이스 m의 가장 먼 지점이 베이스 lead 가장자리에서 떨어진 거리 ('완전히 들어온' 판정, 4.2) */
export function farthestFrom(m: Placed, s: Base, lead: Placed, ls: Base): number {
  if (isRound(s) && isRound(ls)) return Math.hypot(m.x - lead.x, m.y - lead.y) + s.a - ls.a
  if (isCross(s)) return Math.max(...crossOutline(m, s).map((p) => sdPoint(p.x, p.y, lead, ls)))
  return rimExtreme(m, s, (p) => sdPoint(p.x, p.y, lead, ls), -1)
}

/** 베이스의 어느 부분이든 옮겨 간 가장 긴 거리 (8.5.3: 대표 모형 베이스의 어느 부분도 속도보다 멀리 가지 않는다) */
export function maxTravel(from: Placed, to: Placed, s: Base): number {
  const straight = Math.hypot(to.x - from.x, to.y - from.y)
  if (isRound(s) || (from.rot ?? 0) === (to.rot ?? 0)) return straight
  let best = straight
  if (isCross(s)) {
    // 십자는 90°마다 같은 모양이라 끝 방향이 rot이든 rot ± 90°든 같은 자리다: 덜 돌리는 쪽으로 잰다 (+45°와 −45°는 같은 X자)
    const a = crossOutline(from, s, 1)
    let low = Infinity
    for (let q = 0; q < 4; q++) {
      const b = crossOutline({ ...to, rot: (to.rot ?? 0) + (q * Math.PI) / 2 }, s, 1)
      let far = straight
      for (let k = 0; k < a.length; k++) far = Math.max(far, Math.hypot(b[k].x - a[k].x, b[k].y - a[k].y))
      low = Math.min(low, far)
    }
    return low
  }
  for (let k = 0; k < SAMPLES; k++) {
    const t = (k / SAMPLES) * Math.PI * 2
    const p = rimPoint(from, s, t)
    const q = rimPoint(to, s, t)
    best = Math.max(best, Math.hypot(q.x - p.x, q.y - p.y))
  }
  return best
}
