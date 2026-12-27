/**
 * 지형 (기본 규칙서 7장, 4.6, 11장 용어). 위에서 내려다본 다각형으로 다룬다.
 * - 크기 0·1: 자유롭게 지나가고 올라설 수 있다 (시야는 크기 1이면 막을 수 있음)
 * - 크기 2 이상: 지나갈 수 없다 (접근 지점이 없는 지형은 통과 불가). 부쉬(풀숲)는 지나갈 수 있고 크기 2 지형처럼 시야를 가리며, 지나가면 없어진다
 * - 시야 (7.1): 위에서 본 2D 선. 지형을 지나면 완전 엄폐·직접 엄폐로 막히는지 본다 (7.1.1). 공중 유닛은 완전 엄폐 무시 (7.1.4)
 * 고지대: 지붕(top)이 있는 크기 3 이상 지형 위. 높이를 바꾸려면 접근 지점(access)을 지난다. 유효 크기 = 모형 + 지형, 고지대 엄폐, 높이가 다르면 교전 불가, 사각지대.
 */
import { LAB_PRESETS } from './labPresets'
import type { Game, Model, Unit } from './types'
import { boundR as baseR, innerR, isRound, outlinePoints, sdPoint, type Base } from './shape'
import { tokenCircles } from './tokenShape'
const boundR = (_m: Model, b: { a: number; b: number }) => baseR(b)

export interface Pt {
  x: number
  y: number
}

/** rock = 바위, barricade = 낮은 방벽 (크기 1), ruin = 무너진 건물 (크기 2, 지붕 없음) */
export type TerrainKind = 'wall' | 'building' | 'crates' | 'grass' | 'rock' | 'barricade' | 'ruin'

export interface Terrain {
  id: string
  kind: TerrainKind
  /** 지형 크기 (7.1.2) */
  size: number
  /** 위에서 본 테두리 (시계·반시계 상관없음) */
  poly: Pt[]
  /** 지붕 위에 올라설 수 있다 (크기 3 이상이면 고지대, 11장 ELEVATION LEVEL) */
  top?: boolean
  /** 접근 지점 (사다리·경사로): 테두리 위의 점. 높이를 바꾸려면 이곳을 지나야 한다 (8.5.3) */
  access?: Pt[]
  /** 겉모양만 다른 부쉬: rubble = 잔해 (코프룰루 폐허), cracked = 금 간 벽 (연구 시설). 규칙은 부쉬와 같다 (사용자 2026-12-18, 2026-12-20).
   *  debris = 잔해 더미 (연구 시설, 크기 1 바위: 지나갈 수 있지만 위에 멈출 수 없다).
   *  trees = 나무가 빽빽한 숲 (아이어, 크기 2 벽 규칙 그대로, 사용자 2026-12-20).
   *  obelisk / crater = 로스트 템플 크기 1 소품 (오벨리스크, 수정 분화구, 사용자 2026-12-21).
   *  sector / grate / fans / pylon = 3″ 칸 조립식 테란 구조물 세트 (코프룰루, 사용자 2026-12-21): 건물 지붕, 그레이팅 패드, 환풍기, 안테나 */
  look?: 'rubble' | 'cracked' | 'debris' | 'trees' | 'sector' | 'grate' | 'fans' | 'pylon' | 'obelisk' | 'crater'
  /** 긴 경사로 (공식 로스트 템플 고지대, 사용자 2026-12-21): 사각형 [위쪽 두 점(고지대 접근 지점 쪽), 아래쪽 두 점(땅 쪽)].
   *  규칙상으로는 그냥 땅이다. 그림과 다른 지형을 놓을 자리 계산에만 쓴다 */
  ramps?: Pt[][]
}

const EPS = 1e-6

/* ───────── 다각형 기하 ───────── */

export function pointInPoly(p: Pt, poly: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

function segPointDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const L = dx * dx + dy * dy
  const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y)
}

function cross(o: Pt, a: Pt, b: Pt) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
}
function segsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = cross(c, d, a)
  const d2 = cross(c, d, b)
  const d3 = cross(a, b, c)
  const d4 = cross(a, b, d)
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))
}
function segSegDist(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (segsCross(a, b, c, d)) return 0
  return Math.min(segPointDist(a, c, d), segPointDist(b, c, d), segPointDist(c, a, b), segPointDist(d, a, b))
}

/** 점에서 다각형까지 거리 (안이면 0) */
export function polyDist(p: Pt, poly: Pt[]): number {
  if (pointInPoly(p, poly)) return 0
  let d = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segPointDist(p, poly[j], poly[i]))
  return d
}

/** 다각형을 감싸는 상자 (다각형 배열마다 한 번): 멀리 있는 지형은 거리 계산 없이 건너뛴다 */
const boxes = new WeakMap<Pt[], { x0: number; y0: number; x1: number; y1: number }>()
function polyBox(poly: Pt[]) {
  let b = boxes.get(poly)
  if (!b) {
    b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
    for (const v of poly) {
      if (v.x < b.x0) b.x0 = v.x
      if (v.x > b.x1) b.x1 = v.x
      if (v.y < b.y0) b.y0 = v.y
      if (v.y > b.y1) b.y1 = v.y
    }
    boxes.set(poly, b)
  }
  return b
}

/** polyDist(p, poly) >= r 인지 (상자까지 거리가 이미 r 이상이면 그대로 참: 상자 거리 ≤ 실제 거리) */
export function polyDistAtLeast(p: Pt, poly: Pt[], r: number): boolean {
  const b = polyBox(poly)
  const dx = Math.max(0, b.x0 - p.x, p.x - b.x1)
  const dy = Math.max(0, b.y0 - p.y, p.y - b.y1)
  if (dx * dx + dy * dy >= r * r && (dx > 0 || dy > 0)) return true
  return polyDist(p, poly) >= r
}

/** segPolyDist(a, b, poly) < r 인지 (선분 상자와 다각형 상자 사이가 r 이상이면 거짓) */
export function segPolyDistBelow(a: Pt, c: Pt, poly: Pt[], r: number): boolean {
  if (r <= 0) return false
  const b = polyBox(poly)
  const dx = Math.max(0, b.x0 - Math.max(a.x, c.x), Math.min(a.x, c.x) - b.x1)
  const dy = Math.max(0, b.y0 - Math.max(a.y, c.y), Math.min(a.y, c.y) - b.y1)
  if (dx * dx + dy * dy >= r * r) return false
  return segPolyDist(a, c, poly) < r
}

/** 선분에서 다각형까지 거리 (지나가면 0) */
export function segPolyDist(a: Pt, b: Pt, poly: Pt[]): number {
  if (pointInPoly(a, poly) || pointInPoly(b, poly)) return 0
  let d = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segSegDist(a, b, poly[j], poly[i]))
  return d
}

/** 점에서 다각형 테두리까지 거리 (안에 있어도 테두리까지) */
export function edgeDist(p: Pt, poly: Pt[]): number {
  let d = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segPointDist(p, poly[j], poly[i]))
  return d
}

/* ───────── 높이 (11장 ELEVATION LEVEL) ───────── */

/** 이 자리(모형 중심)가 올라서 있는 지붕. 없으면 지면 (GROUND LEVEL) */
export function standOn(g: Game, p: Pt): Terrain | null {
  for (const t of g.config.terrain ?? []) if (t.top && pointInPoly(p, t.poly)) return t
  return null
}
/** 고지대: 크기 3 이상 지붕 위 */
export const HIGH_GROUND = 3
export const onHighGround = (g: Game, p: Pt) => (standOn(g, p)?.size ?? 0) >= HIGH_GROUND

/** 고지대 엄폐 (7.1.3): 대상 모형이 모두 고지대이고 공격하는 쪽 모형 하나라도 고지대가 아니면 원거리 공격에 회피 굴림. 공중은 해당 없음 */
export function highGroundCover(g: Game, att: Unit, tgt: Unit): boolean {
  if (flying(tgt) || flying(att) || !tgt.models.length) return false
  return tgt.models.every((m) => onHighGround(g, m)) && att.models.some((m) => !onHighGround(g, m))
}

/** 두 모형이 교전할 수 있는 자리인지 (7.2.1): 높이가 같고, 사이에 크기 2 이상 지형이 없다 */
export function engageable(g: Game, am: Pt, bm: Pt): boolean {
  const ts = g.config.terrain ?? []
  if (!ts.length) return true
  const ta = standOn(g, am)
  if (ta !== standOn(g, bm)) return false
  return ts.every((t) => t === ta || !blocksMove(t) || segPolyDist(am, bm, t.poly) > EPS)
}

/** 접근 지점 너비: 사다리·문이 놓인 변을 따라 3″ (크기 3 이상도 지나는 틈 폭, 4.6) */
export const ACCESS_WIDTH = 3

/**
 * 접근 지점이 차지하는 테두리 구간: 접근 지점이 놓인 변을 따라 가운데에서 양쪽으로 ACCESS_WIDTH/2 (변 끝을 넘지 않는다).
 * n은 지붕 바깥 방향 단위 벡터
 */
export function accessSpan(t: Terrain, ap: Pt): { a: Pt; b: Pt; n: Pt } {
  let best = { d: Infinity, a: ap, b: ap }
  for (let i = 0, j = t.poly.length - 1; i < t.poly.length; j = i++) {
    const d = segPointDist(ap, t.poly[j], t.poly[i])
    if (d < best.d) best = { d, a: t.poly[j], b: t.poly[i] }
  }
  const L = Math.hypot(best.b.x - best.a.x, best.b.y - best.a.y) || 1
  const ux = (best.b.x - best.a.x) / L
  const uy = (best.b.y - best.a.y) / L
  // 변 위 접근 지점 자리 (변 시작점에서의 거리)
  const k = (ap.x - best.a.x) * ux + (ap.y - best.a.y) * uy
  const lo = Math.max(0, k - ACCESS_WIDTH / 2)
  const hi = Math.min(L, k + ACCESS_WIDTH / 2)
  let n = { x: -uy, y: ux }
  const mid = { x: best.a.x + ux * k, y: best.a.y + uy * k }
  if (pointInPoly({ x: mid.x + n.x * 0.05, y: mid.y + n.y * 0.05 }, t.poly)) n = { x: -n.x, y: -n.y }
  return { a: { x: best.a.x + ux * lo, y: best.a.y + uy * lo }, b: { x: best.a.x + ux * hi, y: best.a.y + uy * hi }, n }
}

/** 접근 지점 계단이 지붕 바깥으로 내려오는 길이 (그림, 사용자 2026-12-21). 통로 3″ 계산에도 넣는다 */
export const STAIR_DEPTH = 1.9
/** 접근 지점마다 계단 자리 (접근 지점 폭 × STAIR_DEPTH, 지붕 바깥쪽) */
export function stairPolys(t: Terrain): Pt[][] {
  return (t.access ?? []).map((ap) => {
    const { a, b, n } = accessSpan(t, ap)
    return [a, b, { x: b.x + n.x * STAIR_DEPTH, y: b.y + n.y * STAIR_DEPTH }, { x: a.x + n.x * STAIR_DEPTH, y: a.y + n.y * STAIR_DEPTH }]
  })
}

/** 그릴 접근 지점 모양: 구간을 따라 두께 thick인 띠 (테두리 위에 걸친다) */
export function accessOutline(t: Terrain, ap: Pt, thick = 0.4): Pt[] {
  const { a, b, n } = accessSpan(t, ap)
  const h = thick / 2
  return [
    { x: a.x + n.x * h, y: a.y + n.y * h },
    { x: b.x + n.x * h, y: b.y + n.y * h },
    { x: b.x - n.x * h, y: b.y - n.y * h },
    { x: a.x - n.x * h, y: a.y - n.y * h },
  ]
}

/** 접근 지점을 지나는 자리들 (모형 중심): 구간 안에서 베이스가 들어가는 가운데·양 끝, 테두리 바깥·안쪽으로 r만큼 */
function accessLegs(t: Terrain, r: number): { out: Pt; in: Pt }[] {
  const out: { out: Pt; in: Pt }[] = []
  for (const ap of t.access ?? []) {
    const { a, b, n } = accessSpan(t, ap)
    const L = Math.hypot(b.x - a.x, b.y - a.y)
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    const half = L / 2 - r
    const offs = half > 0.05 ? [0, -half, half] : [0]
    for (const o of offs) {
      const p = L ? { x: c.x + ((b.x - a.x) / L) * o, y: c.y + ((b.y - a.y) / L) * o } : c
      const d = r + 0.05
      out.push({ out: { x: p.x + n.x * d, y: p.y + n.y * d }, in: { x: p.x - n.x * d, y: p.y - n.y * d } })
    }
  }
  return out
}

/**
 * 높이가 다른 두 자리 사이 대표 모형 이동 거리 (8.5.3: 접근 지점을 지나야 높이를 바꾼다).
 * 지면 길은 groundPath로 잰다. 길이 없으면 Infinity
 */
export function elevationPath(g: Game, unit: Unit, from: Pt, to: Pt, groundPath: (a: Pt, b: Pt) => number): number {
  const r = innerR(unit.base)
  const tf = standOn(g, from)
  const tt = standOn(g, to)
  if (tf === tt) return groundPath(from, to)
  const legs = (t: Terrain) => accessLegs(t, r)
  // 지붕에서 내려와 지면 길로
  const down = (p: Pt, t: Terrain) => legs(t).map((s) => ({ at: s.out, len: Math.hypot(p.x - s.out.x, p.y - s.out.y) }))
  const starts = tf ? down(from, tf) : [{ at: from, len: 0 }]
  const ends = tt ? down(to, tt) : [{ at: to, len: 0 }]
  let best = Infinity
  for (const a of starts) for (const b of ends) best = Math.min(best, a.len + groundPath(a.at, b.at) + b.len)
  return best
}

/* ───────── 이동 ───────── */

export const terrainOf = (g: Game): Terrain[] => g.config.terrain ?? []
/** 지나갈 수 없는 지형: 크기 2 이상 (풀숲 제외) */
export const blocksMove = (t: Terrain) => t.size >= 2 && t.kind !== 'grass'
const flying = (u: Unit) => u.card.tags.some((t) => t.name === 'Flying')
const hasRule = (u: Unit, id: string) => u.card.abilities.some((a) => a.kind === 'rule' && a.id === id)
/** 랩터 변종: 크기 4 이하의 지나갈 수 없는 지형을 지나가고 올라설 수 있다 */
const raptor = (u: Unit) => hasRule(u, 'Raptor Strain')
/** 이 유닛에게 지나갈 수 없는 지형인지 */
export const blocksUnit = (t: Terrain, u: Unit) => blocksMove(t) && !(raptor(u) && t.size <= 4)
/** 거대 (LARGE): 대표 모형은 폭 3″보다 좁은 틈을 지나갈 수 없다 */
export const LARGE_GAP = 3

/** 불안정한 배치에서 지붕 가장 깊은 곳으로부터 벗어나도 되는 거리 */
const ROOF_SLACK = 0.3
const depthCache = new WeakMap<Terrain, number>()
/** 지붕 안에 들어가는 가장 큰 원의 반지름 (가장자리에서 가장 먼 점까지의 거리, 0.1″ 격자) */
export function roofDepth(t: Terrain): number {
  const hit = depthCache.get(t)
  if (hit !== undefined) return hit
  const xs = t.poly.map((p) => p.x)
  const ys = t.poly.map((p) => p.y)
  let best = 0
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.1)
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += 0.1) if (pointInPoly({ x, y }, t.poly)) best = Math.max(best, edgeDist({ x, y }, t.poly))
  depthCache.set(t, best)
  return best
}

/** 모형 베이스가 지나갈 수 없는 지형과 겹치는지 (공중 유닛도 겹쳐서 끝날 수는 없다) */
export function overlapsTerrain(g: Game, unit: Unit, m: Model): Terrain | null {
  const r = boundR(m, unit.base)
  const on = standOn(g, m)
  return (
    terrainOf(g).find((t) => {
      // 지붕 위: 베이스가 지붕 안에 다 들어와야 한다. 지붕이 베이스보다 좁으면 불안정한 배치 (FAQ movement-8):
      // 중심은 지붕 위, 가장자리 밖으로는 꼭 필요한 만큼만 (지붕 가운데 가장 깊은 곳 근처)
      if (t === on) {
        const d = edgeDist(m, t.poly)
        if (d >= r - 0.02 || !leavesPoly(m, unit.base, t.poly)) return false
        const deep = roofDepth(t)
        return !(deep < r - 0.02 && d >= deep - ROOF_SLACK)
      }
      // 크기 0·1 지형 위에서는 멈출 수 없다 (8.5.3). 풀숲은 위에 끝나도 된다 (밟으면 없어진다).
      // 거대(LARGE): 크기 0·1 지형 위에 끝나면 그 지형이 없어지므로 끝나도 된다
      if (t.kind !== 'grass' && t.size < 2) return !hasRule(unit, 'Large') && hitsPoly(m, unit.base, t.poly)
      // 랩터 변종도 지나갈 수만 있고 그 위에 끝날 수는 없다
      return blocksMove(t) && hitsPoly(m, unit.base, t.poly)
    }) ?? null
  )
}

/**
 * 베이스가 다각형과 tol″ 넘게 겹치는지. 원형은 중심 거리로, 타원·십자(밤까마귀)는 실제 테두리로 잰다:
 * 감싸는 원으로 재면 십자 막대 사이 빈 귀퉁이까지 베이스로 쳐서, 지형 옆이나 좁은 지붕에 놓을 수 있는 자리를 막았다 (커뮤니티 제보 2026-12-24)
 */
export function hitsPoly(m: Model, base: Base, poly: Pt[], tol = 0.02): boolean {
  // 상자까지도 베이스 반지름보다 멀면 겹치지 않는다 (아래 계산과 같은 답, 거리 계산만 건너뜀)
  const reach = (isRound(base) ? base.a : baseR(base)) - tol
  if (reach > 0 && polyDistAtLeast(m, poly, reach)) return false
  const d = polyDist(m, poly)
  if (isRound(base) || d === 0) return d < base.a - tol
  if (d >= baseR(base) - tol) return false
  if (d < innerR(base) - tol) return true
  if (outlinePoints(m, base).some((p) => pointInPoly(p, poly) && edgeDist(p, poly) > tol)) return true
  return poly.some((v) => sdPoint(v.x, v.y, m, base) < -tol)
}

/** 베이스 일부가 다각형(지붕) 밖으로 tol″ 넘게 나가는지 (중심은 안) */
function leavesPoly(m: Model, base: Base, poly: Pt[], tol = 0.02): boolean {
  if (isRound(base)) return edgeDist(m, poly) < base.a - tol
  if (outlinePoints(m, base).some((p) => !pointInPoly(p, poly) && edgeDist(p, poly) > tol)) return true
  // 오목한 지붕: 지붕 모서리가 베이스 안으로 파고들면 그 옆은 지붕 밖이다
  return poly.some((v) => sdPoint(v.x, v.y, m, base) < -tol)
}

/**
 * 지형마다 대표 모형 중심이 떨어져야 하는 거리. 보통은 베이스 반지름.
 * 거대는 틈 폭 3″의 절반(1.5″)까지 떨어져야 한다. 다만 이미 그보다 가까이 있던(또는 그만큼 가까이 끝나는) 지형은 그 거리까지만
 */
function clearances(g: Game, unit: Unit, from: Pt, to: Pt): Map<Terrain, number> {
  const r = innerR(unit.base)
  // 틈 통과 (4.6): 크기 3 이상(또는 거대)은 3″, 나머지는 1″ 넘는 틈만
  const gap = hasRule(unit, 'Large') || (unit.card.stat.siz ?? 1) >= 3 ? LARGE_GAP : 1
  const out = new Map<Terrain, number>()
  const on = standOn(g, from)
  for (const t of terrainOf(g)) {
    if (!blocksUnit(t, unit)) continue
    // 같은 지붕 위에서 움직이면 그 지형은 막지 않는다
    if (t === on && standOn(g, to) === t) continue
    out.set(t, Math.max(r, Math.min(gap / 2, polyDist(from, t.poly), polyDist(to, t.poly))))
  }
  return out
}

/** 대표 모형 중심이 들어갈 수 없는 원: 다른 유닛 모형의 베이스 (중심, 두 베이스 반지름의 합) */
export interface Blocker {
  x: number
  y: number
  r: number
}

/**
 * 이동 중 대표 모형이 통과할 수 없는 모형 (8.5.3 1단계): 적 모형과 다른 유닛의 아군 모형. 같은 유닛 모형은 통과할 수 있고,
 * 지상과 공중은 서로 베이스가 없는 것처럼 지나가고, 공중 유닛은 아무 모형에도 막히지 않는다. 출발할 때 이미 붙어 있던 모형은 떨어져 나가는 길을 막지 않도록 뺀다.
 */
export function modelBlockers(g: Game, unit: Unit, from?: Pt): Blocker[] {
  // 공중 유닛은 시작과 끝 사이의 지형과 모형을 모두 무시하고 지점에서 지점으로 움직인다 (11장 FLYING)
  if (flying(unit)) return []
  const own = innerR(unit.base)
  const out: Blocker[] = []
  const burrowed = (u: Unit) => (u.statuses ?? []).includes('BURROWED')
  // 땅굴 발톱: 잠복한 채 다른 유닛의 베이스를 지나간다
  const tunnel = burrowed(unit) && hasRule(unit, 'Tunneling Claws')
  for (const o of g.units) {
    if (o.uid === unit.uid || !o.onField || o.models.length === 0 || flying(o)) continue
    // 잠복한 유닛의 모형은 다른 모형이 지나갈 수 있다 (11장 BURROWED)
    if (tunnel || burrowed(o)) continue
    const r = own + innerR(o.base) - 0.05
    for (const n of o.models) if (!from || Math.hypot(from.x - n.x, from.y - n.y) >= r) out.push({ x: n.x, y: n.y, r })
  }
  // 역장·역장 방벽: 크기 2 이하 지상 유닛은 지나갈 수 없어 돌아간다
  if ((unit.card.stat.siz ?? 1) <= 2)
    for (const t of g.tokens ?? []) {
      if (t.kind !== 'forceField') continue
      for (const c of tokenCircles(t, own)) if (!from || Math.hypot(from.x - c.x, from.y - c.y) >= c.r) out.push(c)
    }
  return out
}

/** 점이 막는 원 밖(경계 포함)인지: 가로나 세로로 반지름보다 멀면 거리를 재지 않는다 (같은 답) */
const clearOf = (p: Pt, b: Blocker) => {
  const dx = Math.abs(p.x - b.x)
  const dy = Math.abs(p.y - b.y)
  const r = b.r + 1e-9
  return dx > r || dy > r || Math.hypot(p.x - b.x, p.y - b.y) >= b.r
}

const segPtDist = (a: Pt, b: Pt, p: Pt) => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const L = dx * dx + dy * dy
  const k = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0
  return Math.hypot(a.x + dx * k - p.x, a.y + dy * k - p.y)
}

/** 대표 모형이 곧장 지나갈 수 있는지 (공중은 지형을 무시, 4.6). bl을 주면 그 모형들도 통과하지 못한다 */
export function pathClear(g: Game, unit: Unit, from: Pt, to: Pt, cl: Map<Terrain, number> = clearances(g, unit, from, to), bl: Blocker[] = []): boolean {
  if (bl.length) {
    const x0 = Math.min(from.x, to.x)
    const x1 = Math.max(from.x, to.x)
    const y0 = Math.min(from.y, to.y)
    const y1 = Math.max(from.y, to.y)
    // 선분을 감싸는 상자에서 반지름보다 (조금 더) 먼 모형은 거리를 재지 않아도 안 막는다
    for (const b of bl) {
      const r = b.r + 1e-9
      if (b.x + r < x0 || b.x - r > x1 || b.y + r < y0 || b.y - r > y1) continue
      if (segPtDist(from, to, b) < b.r) return false
    }
  }
  if (flying(unit)) return true
  for (const [t, r] of cl) if (segPolyDistBelow(from, to, t.poly, r - 0.02)) return false
  return true
}

/**
 * 대형 연결선이 지형을 지나지 않는지 (4.4). 높이가 다른 두 모형 사이 연결선은 접근 지점을 지날 수 있다 (8.5.3 ELEVATION):
 * 선이 지붕 테두리를 넘는 곳이 그 지붕의 접근 지점(베이스가 지날 너비)이면 그 지붕은 막지 않는다
 */
export function linkTerrainClear(g: Game, unit: Unit, a: Pt, b: Pt): boolean {
  if (flying(unit)) return true
  const ta = standOn(g, a)
  const tb = standOn(g, b)
  const cl = clearances(g, unit, a, b)
  if (ta !== tb) {
    for (const t of [ta, tb]) {
      if (!t) continue
      // 연결선이 접근 지점 구간을 지나야 한다
      if (!(t.access ?? []).some((ap) => {
        const sp = accessSpan(t, ap)
        return segSegDist(a, b, sp.a, sp.b) <= 0.02
      })) return false
      cl.delete(t)
    }
  }
  return pathClear(g, unit, a, b, cl)
}

/** 지형을 돌아가는 가장 짧은 경로 길이 (대표 모형 중심). max보다 길면 Infinity */
export function pathLength(g: Game, unit: Unit, from: Pt, to: Pt, max: number, bl: Blocker[] = modelBlockers(g, unit, from)): number {
  bl = bl.filter((b) => Math.hypot(to.x - b.x, to.y - b.y) >= b.r)
  const straight = Math.hypot(to.x - from.x, to.y - from.y)
  const cl = flying(unit) ? new Map<Terrain, number>() : clearances(g, unit, from, to)
  if (pathClear(g, unit, from, to, cl, bl)) return straight
  if (straight > max + EPS) return Infinity
  const STEP = 0.25
  const R = Math.ceil(max / STEP) + 1
  const size = 2 * R + 1
  const idx = (i: number, j: number) => (i + R) * size + (j + R)
  const dist = new Float64Array(size * size).fill(Infinity)
  const free = new Int8Array(size * size)
  const at = (i: number, j: number) => ({ x: from.x + i * STEP, y: from.y + j * STEP })
  const isFree = (i: number, j: number) => {
    const k = idx(i, j)
    if (!free[k]) {
      const p = at(i, j)
      free[k] = [...cl].every(([t, c]) => polyDistAtLeast(p, t.poly, c - 0.02)) && bl.every((b) => clearOf(p, b)) ? 1 : -1
    }
    return free[k] === 1
  }
  // A*: 남은 직선 거리를 더한 값 순서로 꺼낸다. 꺼낸 칸에서 목적지가 곧장 보이면 그 길이 가장 짧다
  const h = (i: number, j: number) => Math.hypot(to.x - (from.x + i * STEP), to.y - (from.y + j * STEP))
  const heap: [number, number, number, number][] = []
  const push = (e: [number, number, number, number]) => {
    heap.push(e)
    let k = heap.length - 1
    while (k > 0) {
      const p = (k - 1) >> 1
      if (heap[p][0] <= heap[k][0]) break
      ;[heap[p], heap[k]] = [heap[k], heap[p]]
      k = p
    }
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      let k = 0
      for (;;) {
        const l = 2 * k + 1
        const r2 = l + 1
        let m = k
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l
        if (r2 < heap.length && heap[r2][0] < heap[m][0]) m = r2
        if (m === k) break
        ;[heap[m], heap[k]] = [heap[k], heap[m]]
        k = m
      }
    }
    return top
  }
  dist[idx(0, 0)] = 0
  push([h(0, 0), 0, 0, 0])
  const nb: [number, number, number][] = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
  ]
  while (heap.length) {
    const [f, d, i, j] = pop()
    if (f > max + EPS) return Infinity
    if (d > dist[idx(i, j)] + EPS) continue
    const p = at(i, j)
    if ((i || j) && pathClear(g, unit, p, to, cl, bl)) return d + Math.hypot(to.x - p.x, to.y - p.y)
    for (const [di, dj, c] of nb) {
      const ni = i + di
      const nj = j + dj
      if (Math.abs(ni) > R || Math.abs(nj) > R) continue
      const nd = d + c * STEP
      if (nd + h(ni, nj) > max + EPS || nd >= dist[idx(ni, nj)] || !isFree(ni, nj)) continue
      dist[idx(ni, nj)] = nd
      push([nd + h(ni, nj), nd, ni, nj])
    }
  }
  return Infinity
}

/**
 * 판 전체에서 목적지까지 지형을 돌아가는 길 (대표 모형 중심의 꺾은선, 처음은 from).
 * 목적지가 지형 안이라 닿을 수 없으면 가장 가까이 갈 수 있는 곳까지. 공중이거나 곧장 갈 수 있으면 [from, to]
 */
/**
 * 한 수 앞 보기는 비슷한 판을 수십 번 만들어 같은 길을 몇 번이고 찾는다: 지형·막는 모형·출발·도착·유닛 크기가 같으면
 * 전에 찾은 길을 다시 쓴다 (AI 생각 시간, 2026-12-20)
 */
const routeCache = new WeakMap<object, Map<string, Pt[]>>()
export function routeToward(g: Game, unit: Unit, from: Pt, to: Pt, bl: Blocker[] = modelBlockers(g, unit, from)): Pt[] {
  // 길에 영향을 주는 유닛 성질: 크기(베이스), 공중, 랩터 변종, 틈 통과 기준(거대·크기 3 이상). 좌표는 반올림 없이 그대로 (같은 판이면 같은 길)
  const kind = `${unit.card.id}|${JSON.stringify(unit.base)}|${flying(unit) ? 'F' : ''}${raptor(unit) ? 'R' : ''}${hasRule(unit, 'Large') || (unit.card.stat.siz ?? 1) >= 3 ? 'L' : ''}`
  const key = `${kind}|${from.x},${from.y}>${to.x},${to.y}|${bl.map((b) => `${b.x},${b.y},${b.r}`).join(';')}`
  const terr = g.config.terrain ?? g.config
  let m = routeCache.get(terr)
  if (!m) routeCache.set(terr, (m = new Map()))
  const hit = m.get(key)
  if (hit) return hit.slice()
  const r = routeTowardRaw(g, unit, from, to, bl)
  if (m.size > 3000) m.clear()
  m.set(key, r.slice())
  return r
}

/** 길 찾기 격자의 지형·가장자리 칸 (0 = 아직 안 봄, 1 = 빈칸, -1 = 막힘). 지형 묶음 + 지형마다 떨어질 거리 + 반지름이 같으면 같은 칸 */
const terrainGrids = new WeakMap<object, Map<string, Int8Array>>()
function terrainFreeGrid(g: Game, cl: Map<Terrain, number>, r: number, size: number): Int8Array {
  const terr = g.config.terrain ?? g.config
  let m = terrainGrids.get(terr)
  if (!m) terrainGrids.set(terr, (m = new Map()))
  const all = terrainOf(g)
  let key = `${r}|${size}|${g.config.board.w}x${g.config.board.h}`
  for (const [t, c] of cl) key += `|${all.indexOf(t)}:${c}`
  let grid = m.get(key)
  if (!grid) {
    if (m.size > 64) m.clear()
    m.set(key, (grid = new Int8Array(size)))
  }
  return grid
}

function routeTowardRaw(g: Game, unit: Unit, from: Pt, to: Pt, bl: Blocker[]): Pt[] {
  // 목적지에 이미 있는 모형(돌격·추격 목표 등)은 길을 막지 않는다: 끝자리 검사는 놓기 단계에서 한다
  bl = bl.filter((b) => Math.hypot(to.x - b.x, to.y - b.y) >= b.r)
  // 높이가 다르면 접근 지점(사다리)을 지난다 (8.5.3). 랩터 변종은 지형을 그냥 넘는다
  const tf = standOn(g, from)
  const tt = standOn(g, to)
  if (!flying(unit) && !raptor(unit) && tf !== tt) {
    const r = innerR(unit.base)
    const outs = (t: Terrain | null): (Pt | null)[] => (t ? accessLegs(t, r).map((s) => s.out) : [null])
    let best: Pt[] = [from]
    let bestLen = Infinity
    for (const a of outs(tf))
      for (const b of outs(tt)) {
        const mid = routeToward(g, unit, a ?? from, b ?? to, bl)
        const last = mid[mid.length - 1]
        const reached = !!b && Math.hypot(last.x - b.x, last.y - b.y) < 0.01
        const full = [...(a ? [from] : []), ...mid, ...(reached ? [to] : [])]
        // 목적지까지 닿는 길을 먼저, 그다음 짧은 길
        const len = routeLength(full) + (reached || !b ? 0 : 1000) + Math.hypot(to.x - full[full.length - 1].x, to.y - full[full.length - 1].y)
        if (len < bestLen) {
          bestLen = len
          best = full
        }
      }
    return best
  }
  const cl = flying(unit) ? new Map<Terrain, number>() : clearances(g, unit, from, to)
  if (pathClear(g, unit, from, to, cl, bl)) return [from, to]
  const STEP = 0.5
  const { w, h: H } = g.config.board
  const W = Math.floor(w / STEP) + 1
  const Hn = Math.floor(H / STEP) + 1
  const idx = (i: number, j: number) => j * W + i
  const at = (i: number, j: number) => ({ x: i * STEP, y: j * STEP })
  const free = new Int8Array(W * Hn)
  const r = innerR(unit.base)
  // 판 가장자리·지형 검사는 같은 지형·같은 떨어질 거리면 칸마다 같다: 길 찾기끼리 나눠 쓴다 (모형 검사만 길마다)
  const tfree = terrainFreeGrid(g, cl, r, W * Hn)
  const cls = [...cl]
  const isFree = (i: number, j: number) => {
    const k = idx(i, j)
    if (!free[k]) {
      const p = at(i, j)
      if (!tfree[k]) tfree[k] = p.x >= r && p.y >= r && p.x <= w - r && p.y <= H - r && cls.every(([t, c]) => polyDistAtLeast(p, t.poly, c - 0.02)) ? 1 : -1
      free[k] = tfree[k] === 1 && bl.every((b) => clearOf(p, b)) ? 1 : -1
    }
    return free[k] === 1
  }
  const dist = new Float64Array(W * Hn).fill(Infinity)
  const prev = new Int32Array(W * Hn).fill(-1)
  const hd = (i: number, j: number) => Math.hypot(to.x - i * STEP, to.y - j * STEP)
  const heap: [number, number][] = []
  const push = (e: [number, number]) => {
    heap.push(e)
    let k = heap.length - 1
    while (k > 0) {
      const q = (k - 1) >> 1
      if (heap[q][0] <= heap[k][0]) break
      ;[heap[q], heap[k]] = [heap[k], heap[q]]
      k = q
    }
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      let k = 0
      for (;;) {
        const l = 2 * k + 1
        let m = k
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l
        if (l + 1 < heap.length && heap[l + 1][0] < heap[m][0]) m = l + 1
        if (m === k) break
        ;[heap[m], heap[k]] = [heap[k], heap[m]]
        k = m
      }
    }
    return top
  }
  // 출발점에서 곧장 갈 수 있는 가까운 칸들에서 시작
  const si = Math.round(from.x / STEP)
  const sj = Math.round(from.y / STEP)
  for (let di = -2; di <= 2; di++)
    for (let dj = -2; dj <= 2; dj++) {
      const i = si + di
      const j = sj + dj
      if (i < 0 || j < 0 || i >= W || j >= Hn || !isFree(i, j)) continue
      const p = at(i, j)
      if (!pathClear(g, unit, from, p, cl, bl)) continue
      const d = Math.hypot(p.x - from.x, p.y - from.y)
      if (d < dist[idx(i, j)]) {
        dist[idx(i, j)] = d
        push([d + hd(i, j), idx(i, j)])
      }
    }
  let goal = -1
  let closest = -1
  let closestH = Infinity
  let n = 0
  while (heap.length && n++ < 20000) {
    const [f, k] = pop()
    const i = k % W
    const j = (k - i) / W
    const d = dist[k]
    if (f - hd(i, j) > d + EPS) continue
    const p = at(i, j)
    const hh = hd(i, j)
    if (hh < closestH) {
      closestH = hh
      closest = k
    }
    if (pathClear(g, unit, p, to, cl, bl)) {
      goal = k
      break
    }
    for (const [di, dj, c] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]] as const) {
      const ni = i + di
      const nj = j + dj
      if (ni < 0 || nj < 0 || ni >= W || nj >= Hn || !isFree(ni, nj)) continue
      const nk = idx(ni, nj)
      const nd = d + c * STEP
      if (nd >= dist[nk] - EPS) continue
      dist[nk] = nd
      prev[nk] = k
      push([nd + hd(ni, nj), nk])
    }
  }
  const end = goal >= 0 ? goal : closest
  if (end < 0) return [from]
  const cells: Pt[] = []
  for (let k = end; k >= 0; k = prev[k]) cells.push(at(k % W, Math.floor(k / W)))
  cells.reverse()
  const raw = [from, ...cells, ...(goal >= 0 ? [to] : [])]
  // 줄 당기기: 곧장 보이는 가장 먼 점으로 건너뛴다
  const out: Pt[] = [from]
  let a = 0
  while (a < raw.length - 1) {
    let b = raw.length - 1
    while (b > a + 1 && !pathClear(g, unit, raw[a], raw[b], cl, bl)) b--
    out.push(raw[b])
    a = b
  }
  return out
}

/** 꺾은선을 따라 s만큼 간 점과 그 자리의 진행 방향 */
export function alongRoute(route: Pt[], s: number): { p: Pt; dir: Pt } {
  let left = s
  for (let k = 1; k < route.length; k++) {
    const a = route[k - 1]
    const b = route[k]
    const L = Math.hypot(b.x - a.x, b.y - a.y)
    const dir = L > 0 ? { x: (b.x - a.x) / L, y: (b.y - a.y) / L } : { x: 0, y: 0 }
    if (left <= L || k === route.length - 1) {
      const t = Math.min(left, L)
      return { p: { x: a.x + dir.x * t, y: a.y + dir.y * t }, dir }
    }
    left -= L
  }
  return { p: route[0], dir: { x: 0, y: -1 } }
}

export const routeLength = (route: Pt[]) => route.slice(1).reduce((n, b, k) => n + Math.hypot(b.x - route[k].x, b.y - route[k].y), 0)

/**
 * 이동으로 없어지는 지형.
 * - 풀숲: 대표 모형 경로가 지나가거나 모형이 위에 끝나면 없어진다 (공중은 위에 끝날 때만)
 * - 거대(LARGE): 대표 모형 경로가 지나가거나 모형이 위에 끝난 크기 0·1 지형도 없어진다 (토큰 제외)
 */
export function trampledGrass(g: Game, unit: Unit, from: Pt | null, models: Model[]): string[] {
  const out: string[] = []
  const large = hasRule(unit, 'Large')
  for (const t of terrainOf(g)) {
    if (t.kind !== 'grass' && !(large && t.size <= 1 && !t.top)) continue
    const on = models.some((m) => hitsPoly(m, unit.base, t.poly, 0))
    const through = !!from && !flying(unit) && segPolyDist(from, models[0], t.poly) < innerR(unit.base)
    if (on || through) out.push(t.id)
  }
  return out
}
export function removeTerrain(g: Game, ids: string[]): Game {
  if (!ids.length) return g
  return { ...g, config: { ...g.config, terrain: terrainOf(g).filter((t) => !ids.includes(t.id)) } }
}

/* ───────── 시야 (7.1) ───────── */

/** 엄폐 판정에 쓰는 유효 크기. 공중은 어떤 지형보다 크다 (7.1.4) */
const effSize = (u: Unit, size: (u: Unit) => number) => (flying(u) ? Infinity : size(u))

/** 두 모형 사이 선 하나가 이 지형에 막히는지 (7.1.1) */
function blocksLine(t: Terrain, a: Unit, am: Model, b: Unit, bm: Model, size: (u: Unit) => number, ta: Terrain | null, tb: Terrain | null): boolean {
  // 부쉬·잔해도 다른 지형처럼 크기로 가린다 (규칙서 튜토리얼: 수풀 = 크기 2 지형). 크기 3인 시즈 모드 공성전차는 수풀 너머를 본다
  if (t.size < 1) return false
  // 올라서 있는 지붕은 가리지 않는다 (7.1.2). 다만 고지대 사각지대: 그 지형 1″ 안 지면 모형과는 서로 못 본다 (7.1.1)
  if (t === ta || t === tb) {
    if (t === ta && t === tb) return false
    const low = t === ta ? { u: b, m: bm, on: tb } : { u: a, m: am, on: ta }
    const high = t === ta ? { u: a, m: am } : { u: b, m: bm }
    if (t.size < HIGH_GROUND || low.on) return false
    const lowNear = polyDist(low.m, t.poly) - boundR(low.m, low.u.base) <= 1 + EPS
    // 근접전: 서로 3″ 안이면 사각지대 없음
    const close = Math.hypot(am.x - bm.x, am.y - bm.y) - boundR(low.m, low.u.base) - boundR(high.m, high.u.base) <= 3 + EPS
    return lowNear && !close
  }
  // 유효 크기 (7.1.2): 지붕 위 모형은 모형 크기 + 지형 크기
  const sa = effSize(a, size) + (ta?.size ?? 0)
  const sb = effSize(b, size) + (tb?.size ?? 0)
  // 완전 엄폐: 지형 크기가 둘 다 이상 (공중이 끼면 무시)
  if (t.size >= sa && t.size >= sb) return true
  const nearA = polyDist(am, t.poly) - boundR(am, a.base) <= 1 + EPS
  const nearB = polyDist(bm, t.poly) - boundR(bm, b.base) <= 1 + EPS
  // 근접전: 둘 다 같은 지형 1″ 안이고 서로 3″ 안이면 직접 엄폐 없음
  if (nearA && nearB && Math.hypot(am.x - bm.x, am.y - bm.y) - boundR(am, a.base) - boundR(bm, b.base) <= 3 + EPS) return false
  // 직접 엄폐: 1″ 안의 모형보다 지형이 크거나 같으면 막힌다
  return (nearA && t.size >= sa) || (nearB && t.size >= sb)
}

/** 모형 a가 모형 b를 볼 수 있는지: 베이스의 어느 부분에서 어느 부분으로든 막히지 않은 선이 하나라도 있으면 */
export function modelSees(g: Game, a: Unit, am: Model, b: Unit, bm: Model, size: (u: Unit) => number): boolean {
  const ts = terrainOf(g).filter((t) => t.size >= 1)
  if (!ts.length) return true
  const dx = bm.x - am.x
  const dy = bm.y - am.y
  const L = Math.hypot(dx, dy) || 1
  const nx = -dy / L
  const ny = dx / L
  const ra = boundR(am, a.base) * 0.95
  const rb = boundR(bm, b.base) * 0.95
  const ta = standOn(g, am)
  const tb = standOn(g, bm)
  for (const [ka, kb] of [[0, 0], [1, 1], [-1, -1], [1, -1], [-1, 1], [0.5, 0.5], [-0.5, -0.5]]) {
    const p = { x: am.x + nx * ra * ka, y: am.y + ny * ra * ka }
    const q = { x: bm.x + nx * rb * kb, y: bm.y + ny * rb * kb }
    if (ts.every((t) => segPolyDist(p, q, t.poly) > EPS || !blocksLine(t, a, am, b, bm, size, ta, tb))) return true
  }
  return false
}

/** 공격 유닛의 모형 중 대상 유닛의 모형 하나라도 볼 수 있는 모형 */
export function seeingModels(g: Game, a: Unit, b: Unit, size: (u: Unit) => number, models: Model[] = a.models): Model[] {
  if (!terrainOf(g).some((t) => t.size >= 1)) return models
  return models.filter((m) => b.models.some((n) => modelSees(g, a, m, b, n, size)))
}

/* ───────── 지형 배치 ───────── */

const rect = (x: number, y: number, w: number, h: number): Pt[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
]
/** ㄱ자 벽: 꺾이는 점 (x,y)에서 가로 lx, 세로 ly로 뻗는다 (부호가 방향), 두께 1″ */
function lWall(x: number, y: number, lx: number, ly: number): Pt[] {
  const sx = Math.sign(lx)
  const sy = Math.sign(ly)
  return [
    { x, y },
    { x: x + lx, y },
    { x: x + lx, y: y + sy },
    { x: x + sx, y: y + sy },
    { x: x + sx, y: y + ly },
    { x, y: y + ly },
  ]
}
/** 부쉬: 3″×1″ 직사각형 안에 들어가는 X자. 두께 약 3mm(0.12″)인 풀 두 가닥이 대각선으로 겹친다 (테두리 12점) */
function bushX(cx: number, cy: number, len = 3, wid = 1, thick = 0.12): Pt[] {
  const h = len / 2
  // 가닥 중심선 기울기. 끝이 상자 안에 들어오게 두께만큼 줄인다
  let c = thick / 2
  let k = (wid / 2 - c) / h
  c = (thick / 2) * Math.sqrt(1 + k * k)
  k = (wid / 2 - c) / h
  const pts: [number, number][] = [
    [h, h * k + c], [0, c], [-h, h * k + c], [-h, h * k - c], [-c / k, 0], [-h, -h * k + c],
    [-h, -h * k - c], [0, -c], [h, -h * k - c], [h, -h * k + c], [c / k, 0], [h, h * k - c],
  ]
  return pts.map(([x, y]) => ({ x: cx + x, y: cy + y }))
}

type Piece = Omit<Terrain, 'id'>
/** 지형 틀: 원점 가운데 기준. 여러 조각(복도 벽 등)이 한 틀일 수 있다 */
interface Template {
  /** high = 크기 3 이상 고지대, block = 크기 2 (벽·바위·폐허), low = 크기 1 (상자·낮은 방벽) */
  tier: 'high' | 'block' | 'low'
  /** 판이 작으면 큰 틀부터 빠진다 */
  big?: boolean
  /** 탁 트인 곳(다른 지형에서 먼 자리)에 놓는다 */
  open?: boolean
  /** 실제 크기 고지대 (BIG_HIGH): 고지대 자리 절반쯤은 이것부터 놓아 본다 */
  real?: boolean
  /** 판 가운데 하나만 놓는 큰 신전 (대칭이 자기 자신과 같은 꼴, 접근 지점 양쪽 2개) */
  center?: boolean
  /** 실제 지형 조각처럼 좌우가 다른 꼴: 회전만 하고 뒤집지 않는다 (사용자 2026-12-21: 현실에서 반전될 리 없다).
   *  선대칭 판에서는 짝이 뒤집혀 버리므로 점대칭 판에서만 놓는다 */
  chiral?: boolean
  /** 판 옆 가장자리에 붙여 놓는 고지대 (sideHigh). 원점에서 왼쪽 끝(x = -W/2)이 기둥 뒷면이어야 한다 */
  side?: boolean
  make: (rnd: () => number) => Piece[]
}
const box = (w: number, h: number) => rect(-w / 2, -h / 2, w, h)
const centered = (pts: [number, number][], cx: number, cy: number): Pt[] => pts.map(([x, y]) => ({ x: x - cx, y: y - cy }))
/** 고지대. 공식 지형은 고지대 조각마다 접근 지점이 하나뿐이라 (사용자 2026-12-20) 앞의 n개(기본 1)만 쓴다. 두 조각을 붙인 고지대는 n = 2 */
const high = (poly: Pt[], access: Pt[], size = 3, n = 1): Piece => ({ kind: 'building', size, top: true, poly, access: access.slice(0, n) })
const deg = Math.PI / 180
/** 원점 가운데 정다각형 (반지름 r, n각, 첫 꼭짓점 각도 a0°) */
const ngon = (r: number, n: number, a0 = 0): Pt[] => Array.from({ length: n }, (_, i) => ({ x: r * Math.cos((a0 + (360 * i) / n) * deg), y: r * Math.sin((a0 + (360 * i) / n) * deg) }))
/** 다각형 i번째 변의 가운데 (접근 지점 자리) */
const edgeMid = (poly: Pt[], i: number): Pt => {
  const a = poly[i % poly.length]
  const b = poly[(i + 1) % poly.length]
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}
/** 꺾은선을 두께 t인 벽으로 (꺾이는 곳은 모서리를 맞춘다) */
function thick(line: Pt[], t = 1): Pt[] {
  const h = t / 2
  const n = line.length
  const norm = (a: Pt, b: Pt) => {
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1
    return { x: -(b.y - a.y) / L, y: (b.x - a.x) / L }
  }
  const side = (sgn: number): Pt[] =>
    line.map((p, i) => {
      const n1 = i > 0 ? norm(line[i - 1], p) : norm(p, line[i + 1])
      const n2 = i < n - 1 ? norm(p, line[i + 1]) : n1
      const mx = n1.x + n2.x
      const my = n1.y + n2.y
      const ml = Math.hypot(mx, my) || 1
      const k = h / Math.max(0.3, (mx / ml) * n1.x + (my / ml) * n1.y)
      return { x: p.x + (sgn * k * mx) / ml, y: p.y + (sgn * k * my) / ml }
    })
  const pts = [...side(1), ...side(-1).reverse()]
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length
  const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length
  return pts.map((p) => ({ x: p.x - cx, y: p.y - cy }))
}
/** 반지름 r, a0°~a1° 원호 위 점들 */
const arcLine = (r: number, a0: number, a1: number, steps: number): Pt[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = (a0 + ((a1 - a0) * i) / steps) * deg
    return { x: r * Math.cos(a), y: r * Math.sin(a) }
  })
/** 울퉁불퉁한 바위: 꼭짓점마다 반지름을 조금씩 흔든다 */
const rock = (rnd: () => number, r: number, n = 8): Pt[] => ngon(r, n, rnd() * 45).map((p) => {
  const k = 0.78 + rnd() * 0.3
  return { x: p.x * k, y: p.y * k }
})

/** 잔해 (마 사라 폐허): 무너져 내린 건물 조각. 약 2.6″×1.3″의 들쭉날쭉한 덩어리 */
function rubbleShape(rnd: () => number, len = 2.6, wid = 1.3): Pt[] {
  const hx = len / 2
  const hy = wid / 2
  const pts: [number, number][] = [
    [-hx, -hy * 0.5], [-hx * 0.55, -hy], [hx * 0.1, -hy * 0.8], [hx * 0.7, -hy], [hx, -hy * 0.2],
    [hx * 0.85, hy * 0.7], [hx * 0.25, hy], [-hx * 0.35, hy * 0.75], [-hx * 0.9, hy],
  ]
  return pts.map(([x, y]) => ({ x: x * (0.92 + rnd() * 0.16), y: y * (0.85 + rnd() * 0.3) }))
}

/** 부서진 벽 토막 (연구 시설 잔해 더미): 벽과 같은 두께, 긴 변은 곧고 양 끝만 들쭉날쭉하게 부러졌다 */
function wallShard(rnd: () => number, len: number, wid: number): Pt[] {
  const hx = len / 2
  const hy = wid / 2
  const j = () => (rnd() - 0.5) * 0.35
  return [
    [-hx + 0.1 + j(), -hy], [hx - 0.15 + j(), -hy], [hx + 0.05, -hy * 0.2 + j() * 0.3], [hx - 0.05 + j(), hy * 0.4], [hx - 0.1 + j(), hy],
    [-hx + 0.15 + j(), hy], [-hx, hy * 0.3 + j() * 0.3], [-hx + 0.08 + j(), -hy * 0.4],
  ].map(([x, y]) => ({ x, y }))
}
const wall = (poly: Pt[]): Piece => ({ kind: 'wall', size: 2, poly })
const ruin = (poly: Pt[]): Piece => ({ kind: 'ruin', size: 2, poly })
/** 나무 숲: 규칙은 크기 2 벽, 그림만 숲 */
const trees = (poly: Pt[]): Piece => ({ kind: 'wall', size: 2, poly, look: 'trees' })

/**
 * 로스트 템플 지형 틀. 고지대는 미니어처 대회 판에서 흔한 꼴을 따른다: 사다리 1개짜리 건물, 접근 지점 2개짜리 큰 고지대(마주 보는 변·이웃한 변·같은 변 양 끝),
 * ㄱ자 고지대, 긴 능선, 감시탑, 팔각·육각 고지대. 벽은 6″ 안팎 조각 (FAQ: 긴 벽은 여러 지형으로 본다): 곧은 벽, ㄱ자, 120° 꺾인 벽, 반 육각형, 둥근 벽.
 * 부쉬는 틀이 아니라 다른 지형을 다 놓은 뒤 자리를 골라 깐다 (placeScreens)
 */
/** 로스트 템플 벽 두께 */
const LT_WALL = 0.7
/** 무너진 벽 줄: 꺾인 줄을 2~3″마다 나눠 옆으로 조금씩 흔든다 (양 끝은 그대로) */
function jagged(rnd: () => number, line: Pt[]): Pt[] {
  const out: Pt[] = [line[0]]
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    const L = Math.hypot(b.x - a.x, b.y - a.y)
    const n = Math.max(1, Math.round(L / 2.6))
    const nx = -(b.y - a.y) / L
    const ny = (b.x - a.x) / L
    for (let k = 1; k < n; k++) {
      const j = (rnd() - 0.5) * 0.7
      out.push({ x: a.x + ((b.x - a.x) * k) / n + nx * j, y: a.y + ((b.y - a.y) * k) / n + ny * j })
    }
    out.push(b)
  }
  return out
}
const LOST_TEMPLE: Template[] = [
  // ── 고지대 (크기 3 이상)
  { tier: 'high', make: () => [high(box(5, 4), [{ x: 0, y: 2 }])] },
  { tier: 'high', make: () => [high(box(6, 5), [{ x: 0, y: 2.5 }, { x: 0, y: -2.5 }])] },
  { tier: 'high', big: true, make: () => [high(box(9, 6), [{ x: -4.5, y: 0 }, { x: 4.5, y: 0 }])] },
  { tier: 'high', big: true, make: () => [high(box(8, 7), [{ x: -4, y: 1.5 }, { x: 1.5, y: 3.5 }])] },
  { tier: 'high', big: true, make: () => [high(box(10, 5), [{ x: -3.5, y: 2.5 }, { x: 3.5, y: 2.5 }])] },
  {
    tier: 'high',
    big: true,
    make: () => [high(centered([[0, 0], [9, 0], [9, 4], [4, 4], [4, 8], [0, 8]], 4.5, 4), [{ x: 4.5, y: -2 }, { x: -2.5, y: 4 }])],
  },
  { tier: 'high', big: true, make: () => [high(box(12, 3), [{ x: -6, y: 0 }, { x: 6, y: 0 }])] },
  { tier: 'high', make: () => [high(box(3, 3), [{ x: 0, y: 1.5 }], 4)] },
  // 팔각 고지대: 마주 보는 두 변에 경사로
  { tier: 'high', big: true, make: () => { const p = ngon(4.3, 8, 22.5); return [high(p, [edgeMid(p, 1), edgeMid(p, 5)])] } },
  // 육각 고지대: 한 변 건너 두 변에 경사로
  { tier: 'high', big: true, make: () => { const p = ngon(4.6, 6, 0); return [high(p, [edgeMid(p, 0), edgeMid(p, 3)])] } },
  // 모서리를 깎은 긴 고지대 (양 끝 경사로)
  { tier: 'high', big: true, make: () => { const p = centered([[2, 0], [9, 0], [11, 2.5], [9, 5], [2, 5], [0, 2.5]], 5.5, 2.5); return [high(p, [edgeMid(p, 1), edgeMid(p, 4)])] } },
  // ── 크기 2: 얇고 긴 무너진 신전 벽 (배치 작례 실측 2026-12-21: 공성전차 150mm 베이스 기준 두께 약 0.7″, 길이 8~16″, 들쭉날쭉)
  { tier: 'block', make: (rnd) => [wall(thick(jagged(rnd, [{ x: -7.5, y: 0 }, { x: 7.5, y: 0 }]), LT_WALL))] },
  { tier: 'block', make: (rnd) => [wall(thick(jagged(rnd, [{ x: -6, y: -1 }, { x: 1, y: -1 }, { x: 5.5, y: 1.6 }]), LT_WALL))] },
  { tier: 'block', make: (rnd) => [wall(thick(jagged(rnd, [{ x: -4, y: -3 }, { x: -4, y: 2 }, { x: 4, y: 2 }]), LT_WALL))] },
  { tier: 'block', make: (rnd) => [wall(thick(jagged(rnd, [{ x: -5, y: 0 }, { x: 5, y: 0 }]), LT_WALL))] },
  { tier: 'block', make: (rnd) => [wall(thick(jagged(rnd, [{ x: -6, y: 1.5 }, { x: -2, y: -1 }, { x: 2.5, y: -1 }, { x: 6, y: 1.5 }]), LT_WALL))] },
  { tier: 'block', make: () => [wall(thick(arcLine(5.5, 30, 150, 8), LT_WALL))] },
  // 바위 (작은 편)
  { tier: 'block', make: (rnd) => [{ kind: 'rock', size: 2, poly: rock(rnd, 1.5 + rnd() * 0.5) }] },
  // ── 크기 1: 오벨리스크, 수정 분화구, 작은 돌무더기
  { tier: 'low', make: () => [{ kind: 'crates', size: 1, poly: [{ x: -1.1, y: 0 }, { x: 0, y: -0.45 }, { x: 1.1, y: 0 }, { x: 0, y: 0.45 }], look: 'obelisk' }] },
  { tier: 'low', make: () => [{ kind: 'crates', size: 1, poly: ngon(1.25, 10), look: 'crater' }] },
  { tier: 'low', make: (rnd) => [{ kind: 'rock', size: 1, poly: rock(rnd, 1.1 + rnd() * 0.3, 7) }] },
  { tier: 'low', make: () => [{ kind: 'barricade', size: 1, poly: box(4, 0.6) }] },
]

/**
 * 코프룰루 폐허: 도로 밖을 폐허 건물·고지대로 채운다 (사용자 그림 2026-12-18).
 * 건물은 3.2″ 골목을 사이에 두고 모여 있고(한 틀에 여러 채), 벽은 탁 트인 곳에 놓는다(open). 부쉬 대신 잔해
 */
const ALLEY = 3.2
/**
 * 3″ 칸 조립식 구조물 세트 (사용자 2026-12-21: 서드파티 출력용 지형, 지붕 사각형 한 칸 = 3″).
 * 칸을 붙여 만든 고지대 + 경사로·계단(접근 지점), 작은 소품(그레이팅 패드·환풍기·안테나)
 */
const CELL = 3
const cells = (pts: [number, number][], cx: number, cy: number): Pt[] => centered(pts.map(([x, y]) => [x * CELL, y * CELL]), cx * CELL, cy * CELL)
const sector = (poly: Pt[], access: Pt[], n = 1): Piece => ({ ...high(poly, access, 3, n), look: 'sector' })
const SECTOR: Template[] = [
  // 3×2칸 건물 한 채, 긴 옆면에 계단
  { tier: 'high', chiral: true, make: () => [sector(cells([[0, 0], [3, 0], [3, 2], [0, 2]], 1.5, 1), [{ x: -1.5, y: 3 }])] },
  // 2×2칸 + 모서리를 깎은 2×2칸 별채 (사진 앞쪽), 긴 옆면에 경사로
  { tier: 'high', chiral: true, big: true, make: () => { const p = cells([[0, 0], [4, 0], [4, 4 / 3], [10 / 3, 2], [0, 2]], 2, 1); return [sector(p, [{ x: -3, y: 3 }])] } },
  // 3×2칸 + 한 칸 밀려 붙은 2×3칸 (사진 뒤쪽): 붙인 고지대라 접근 지점 2개
  { tier: 'high', chiral: true, big: true, make: () => { const p = cells([[0, 0], [3, 0], [3, -0.5], [5, -0.5], [5, 2.5], [3, 2.5], [3, 2], [0, 2]], 2.5, 1); return [sector(p, [{ x: -3, y: 3 }, { x: 7.5, y: 0 }], 2)] } },
  // 2×2칸 탑, 한쪽에 계단
  { tier: 'high', chiral: true, make: () => [sector(cells([[0, 0], [2, 0], [2, 2], [0, 2]], 1, 1), [{ x: 0, y: 3 }])] },
  // 소품: 그레이팅 패드 (1칸×½칸), 환풍기 셋, 안테나
  { tier: 'low', make: () => [{ kind: 'crates', size: 1, poly: box(CELL, CELL / 2), look: 'grate' }] },
  { tier: 'low', make: () => [{ kind: 'crates', size: 1, poly: ngon(CELL * 0.45, 12), look: 'fans' }] },
  { tier: 'low', open: true, make: () => [{ kind: 'crates', size: 1, poly: ngon(0.8, 8, 22.5), look: 'pylon' }] },
]

const KOPRULU: Template[] = [
  // 고지대는 3″ 칸 조립식 건물 (SECTOR, 사용자 2026-12-21). 고지대에 붙은 폐허 (갈색 상자 + 사다리 달린 흰 상자)
  { tier: 'high', chiral: true, big: true, make: () => [sector(rect(-6, -3, 9, 6), [{ x: -3, y: 3 }]), ruin(rect(0.5, -8, 4.5, 4.5))] },
  { tier: 'high', chiral: true, make: () => [sector(rect(-4.5, -3, 9, 6), [{ x: 1.5, y: 3 }]), ruin(rect(-4.5, -7, 4, 3.5))] },
  // 건물 한 채
  { tier: 'block', make: () => [ruin(box(8, 5.5))] },
  { tier: 'block', make: () => [ruin(box(7, 7))] },
  { tier: 'block', make: () => [ruin(thick([{ x: -4, y: 3.5 }, { x: -4, y: -2.5 }, { x: 4.5, y: -2.5 }], 3))] },
  // 골목: 건물 두 채 나란히 (자주 나오게 두 번씩 넣는다)
  ...Array.from({ length: 2 }, (): Template => ({ tier: 'block', make: () => [ruin(rect(-5 - ALLEY / 2, -3, 5, 6)), ruin(rect(ALLEY / 2, -3.5, 4.5, 7))] })),
  ...Array.from({ length: 2 }, (): Template => ({ tier: 'block', big: true, make: () => [ruin(rect(-5.5 - ALLEY / 2, -2.5, 5.5, 5)), ruin(rect(ALLEY / 2, -2.5, 4.5, 5)), ruin(rect(-5.5 - ALLEY / 2, 2.5 + ALLEY, 5.5, 3.5))] })),
  // 골목: 건물 세 채 ㄱ자로
  { tier: 'block', big: true, make: () => [ruin(rect(-6.5, -6.5, 5, 5)), ruin(rect(-1.5 + ALLEY, -6.5, 5, 5)), ruin(rect(-6.5, -1.5 + ALLEY, 5, 5))] },
  // 개활지 벽
  { tier: 'block', open: true, make: () => [wall(box(6, 1))] },
  { tier: 'block', open: true, make: () => [wall(lWall(-3, -2.5, 6, 5))] },
  { tier: 'block', open: true, make: () => [wall(thick([{ x: -4, y: 0 }, { x: 0, y: 0 }, { x: 2, y: 3.46 }]))] },
  { tier: 'block', open: true, make: () => [wall(thick(ngon(3.5, 6, 0).slice(0, 4)))] },
  { tier: 'low', make: () => [{ kind: 'crates', size: 1, poly: box(3, 2) }] },
  { tier: 'low', open: true, make: () => [{ kind: 'barricade', size: 1, poly: thick([{ x: -2.5, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 2.5 }], 0.6) }] },
]

/** 아이어 밀림: 신전 고지대와 둥근 유적, 바위가 흩어져 있고 부쉬가 많다. 시야는 잘 막히고 길은 열려 있다 */
const AIUR: Template[] = [
  { tier: 'high', make: () => { const p = ngon(3.6, 8, 22.5); return [high(p, [edgeMid(p, 1), edgeMid(p, 5)])] } },
  { tier: 'high', big: true, make: () => { const p = ngon(4.6, 6, 0); return [high(p, [edgeMid(p, 0), edgeMid(p, 3)])] } },
  { tier: 'high', big: true, make: () => { const p = ngon(4.3, 8, 22.5); return [high(p, [edgeMid(p, 1), edgeMid(p, 5)])] } },
  // 무너진 신전 벽 (둥근 벽) 하나
  { tier: 'block', make: () => [wall(thick(arcLine(4.5, 40, 140, 6)))] },
  // 나무가 빽빽한 숲 (크기 2 벽, 사용자 2026-12-20): 휘어진 숲띠, S자 숲띠, 짧은 숲 덩이
  { tier: 'block', make: () => [trees(thick(arcLine(5, 30, 150, 8), 1.8))] },
  { tier: 'block', make: () => [trees(thick([{ x: -4, y: -1.5 }, { x: -2, y: -1.8 }, { x: 0, y: -0.6 }, { x: 2, y: 0.8 }, { x: 4, y: 0.6 }], 1.8))] },
  { tier: 'block', make: () => [trees(thick(arcLine(3.2, 0, 150, 7), 2))] },
  { tier: 'block', make: (rnd) => [trees(rock(rnd, 2 + rnd() * 0.5, 9))] },
  { tier: 'block', make: (rnd) => [{ kind: 'rock', size: 2, poly: rock(rnd, 2.2 + rnd() * 0.8) }] },
  { tier: 'low', make: (rnd) => [{ kind: 'rock', size: 1, poly: rock(rnd, 1.2 + rnd() * 0.4, 7) }] },
  { tier: 'low', make: (rnd) => [{ kind: 'rock', size: 1, poly: rock(rnd, 1.5, 7) }] },
]

/** 정유 기지: 컨테이너·상자·복도가 빽빽한 테란 시설. 엄폐물이 많고 감시탑이 있다 */
const REFINERY: Template[] = [
  { tier: 'high', make: () => [high(box(3, 3), [{ x: 0, y: 1.5 }], 4)] },
  { tier: 'high', make: () => [high(box(6, 5), [{ x: 0, y: 2.5 }, { x: 0, y: -2.5 }])] },
  { tier: 'high', big: true, make: () => [high(box(9, 6), [{ x: -4.5, y: 0 }, { x: 4.5, y: 0 }])] },
  { tier: 'block', make: () => [{ kind: 'crates', size: 2, poly: box(6, 2.5) }] },
  { tier: 'block', make: () => [{ kind: 'crates', size: 2, poly: box(4, 2) }] },
  { tier: 'block', make: () => [{ kind: 'crates', size: 2, poly: rect(-3, -2.75, 6, 2) }, { kind: 'crates', size: 2, poly: rect(-3, 1.75, 6, 1) }] },
  { tier: 'block', make: () => [wall(lWall(-3, -2.5, 6, 5))] },
  { tier: 'block', make: () => [wall(rect(-3, -2.75, 6, 1)), wall(rect(-3, 1.75, 6, 1))] },
  { tier: 'block', make: () => [wall(box(6, 1))] },
  { tier: 'low', make: () => [{ kind: 'crates', size: 1, poly: box(2, 2) }] },
  { tier: 'low', make: () => [{ kind: 'crates', size: 1, poly: box(3, 2) }] },
  { tier: 'low', make: () => [{ kind: 'crates', size: 1, poly: ngon(1.2, 10) }] },
  { tier: 'low', make: () => [{ kind: 'barricade', size: 1, poly: box(4, 0.6) }] },
]


/* ───────── 프로토스 곡선형 고지대 (사용자 2026-12-20: 각지기보다 유선형으로 뻗는 형태) ─────────
 * 접근 지점은 3″ 폭(ACCESS_WIDTH)이 필요해 늘 3.2″ 넘는 곧은 변(끝을 자른 면, 긴 옆면)에 둔다 */
/** 초승달 띠: 반지름 r, a0°~a1°, 폭 t. 양 끝은 곧게 잘린 면 */
const crescent = (r: number, a0: number, a1: number, t: number, steps = 10): Pt[] => thick(arcLine(r, a0, a1, steps), t)
/** 렌즈 (두 원호가 만나는 잎꼴): 길이 L, 폭 W, 양 끝은 폭 cut으로 자른다 */
function lens(L: number, W: number, cut: number, steps = 9): Pt[] {
  // 끝을 자른 자리의 x (반폭이 cut/2가 되는 곳)
  const R = (L * L) / (4 * W) + W / 4
  const yAt = (x: number) => Math.sqrt(Math.max(0, R * R - x * x)) - (R - W / 2)
  let xe = L / 2
  while (xe > 0 && yAt(xe) < cut / 2) xe -= 0.02
  const top = Array.from({ length: steps + 1 }, (_, i) => { const x = -xe + (2 * xe * i) / steps; return { x, y: -yAt(x) } })
  const bot = top.map((p) => ({ x: p.x, y: -p.y })).reverse()
  return [...top, ...bot]
}
/** 캡슐 (양 끝 반원): 길이 L, 폭 W */
function capsule(L: number, W: number, steps = 7): Pt[] {
  const r = W / 2
  const c = L / 2 - r
  const arc = (cx: number, a0: number) => Array.from({ length: steps + 1 }, (_, i) => { const a = (a0 + (180 * i) / steps) * deg; return { x: cx + r * Math.cos(a), y: r * Math.sin(a) } })
  return [...arc(c, -90), ...arc(-c, 90)]
}
/** 물방울: 지름 2r 머리에서 꼬리로 가늘어져 폭 tail의 곧은 끝 (길이 L) */
function drop(r: number, L: number, tail: number, steps = 12): Pt[] {
  const head = { x: -L / 2 + r, y: 0 }
  // 머리 원호 (꼬리 쪽을 향한 접선 각 ±a)
  const a = Math.acos(Math.min(1, (r - tail / 2) / (L - r)))
  const pts: Pt[] = []
  for (let i = 0; i <= steps; i++) {
    const t = a + ((2 * Math.PI - 2 * a) * i) / steps
    pts.push({ x: head.x + r * Math.cos(t), y: head.y + r * Math.sin(t) })
  }
  pts.push({ x: L / 2, y: -tail / 2 }, { x: L / 2, y: tail / 2 })
  return centered(pts.map((p) => [p.x, p.y] as [number, number]), 0, 0)
}
const PROTOSS_HIGH: Template[] = [
  // 초승달 단: 안쪽이 오목한 띠, 한쪽 끝에 접근 지점
  { tier: 'high', big: true, make: () => { const p = crescent(6, 205, 335, 3.6); return [high(p, [edgeMid(p, 10)])] } },
  // 길게 휜 날개 (부메랑)
  { tier: 'high', big: true, make: () => { const p = crescent(7.5, 200, 340, 3.4, 12); return [high(p, [edgeMid(p, 12)])] } },
  // 렌즈 (카이다린 수정 꼴), 한쪽 끝에 접근 지점
  { tier: 'high', big: true, make: () => { const p = lens(12, 6, 3.4); return [high(p, [edgeMid(p, 9)])] } },
  // 캡슐 단: 긴 옆면에 접근 지점
  { tier: 'high', big: true, make: () => { const p = capsule(11, 5); return [high(p, [{ x: 0, y: 2.5 }])] } },
  // 물방울: 둥근 머리, 꼬리 끝에 접근 지점
  { tier: 'high', make: () => { const p = drop(3.4, 10, 3.4); return [high(p, [edgeMid(p, 13)])] } },
]
/** 판 가운데 큰 신전 (로스트 템플): 양 끝 접근 지점 2개, 상하좌우 대칭이라 어느 대칭에서도 자기 자신과 같다 */
/**
 * 공식 로스트 템플 고지대 (사용자 그림 2026-12-21, 약 15.6″×8″): 왼쪽 기둥 C×8″ + 아래쪽으로 뻗은 단(끝 모서리 둥금),
 * 위쪽 빈자리에 땅에서 기둥으로 올라가는 긴 경사로. 접근 지점은 경사로가 닿는 기둥 옆면 하나.
 * 둘을 180° 돌려 붙인 조합 셋 (등 맞대기, 엇갈려 쌓기, 기둥 잇기)은 점대칭이라 판 가운데에 하나로 놓는다
 */
const LT = { W: 15.6, H: 8, C: 5.35, E: 11.3, h: 4, r: 1, y0: 0.2, y1: 3.85 }
/** 둥근 모서리: 중심 (cx, cy), a0°→a1° */
const corner = (cx: number, cy: number, a0: number, a1: number): Pt[] =>
  Array.from({ length: 5 }, (_, i) => { const a = (a0 + ((a1 - a0) * i) / 4) * deg; return { x: cx + LT.r * Math.cos(a), y: cy + LT.r * Math.sin(a) } })
/** 기둥 오른쪽 위 꺾임부터 단 끝 둥근 두 모서리까지 (조각 하나의 오른쪽 둘레) */
const ltRight = (): Pt[] => [{ x: LT.C, y: LT.h }, ...corner(LT.E - LT.r, LT.h + LT.r, -90, 0), ...corner(LT.E - LT.r, LT.H - LT.r, 0, 90)]
const ltRamp = (): Pt[] => [{ x: LT.C, y: LT.y0 }, { x: LT.C, y: LT.y1 }, { x: LT.W, y: LT.y1 }, { x: LT.W, y: LT.y0 }]
const ltAccess = (): Pt => ({ x: LT.C, y: (LT.y0 + LT.y1) / 2 })
/** 점 (cx, cy) 둘레 180° 회전 */
const rot180 = (cx: number, cy: number) => (p: Pt): Pt => ({ x: 2 * cx - p.x, y: 2 * cy - p.y })
const shift = (dx: number, dy: number) => (p: Pt): Pt => ({ x: p.x + dx, y: p.y + dy })
/** 고지대 조각 (경사로 포함)을 가운데로 옮긴다 */
function ltPiece(poly: Pt[], access: Pt[], ramps: Pt[][], cx: number, cy: number): Piece {
  const m = shift(-cx, -cy)
  return { kind: 'building', size: 3, top: true, poly: poly.map(m), access: access.map(m), ramps: ramps.map((r) => r.map(m)) }
}
const ltSingle = (): Piece => {
  const { W, H, C } = LT
  const poly = [{ x: 0, y: 0 }, { x: C, y: 0 }, ...ltRight(), { x: 0, y: H }]
  // 경사로까지 친 가운데
  return ltPiece(poly, [ltAccess()], [ltRamp()], W / 2, H / 2)
}
/** 두 조각 합치기: 둘레 절반 H와 그 180° 회전 (점대칭 꼴) */
function ltPair(half: Pt[], cx: number, cy: number): Piece {
  const R = rot180(cx, cy)
  const ramp = ltRamp()
  return ltPiece([...half, ...half.map(R)], [ltAccess(), R(ltAccess())], [ramp, ramp.map(R)], cx, cy)
}
const LT_OFFICIAL: Template[] = [
  { tier: 'high', big: true, real: true, chiral: true, make: () => [ltSingle()] },
  // 옆 가장자리에 붙이는 데만 쓴다 (덱에서는 빠진다)
  { tier: 'high', big: true, side: true, chiral: true, make: () => [ltSingle()] },
]
const LT_COMBOS: Template[] = [
  // 등 맞대기: 기둥 둘이 붙어 양 끝으로 경사로 (31″×8″)
  { tier: 'high', big: true, center: true, chiral: true, make: () => [ltPair([{ x: LT.C, y: 0 }, ...ltRight()], 0, LT.H / 2)] },
  // 엇갈려 쌓기: 위 조각의 단 위에 아래 조각의 단이 붙는다 (약 20″×16″)
  { tier: 'high', big: true, center: true, chiral: true, make: () => [ltPair([{ x: 0, y: 0 }, { x: LT.C, y: 0 }, { x: LT.C, y: LT.h }, ...corner(LT.E - LT.r, LT.h + LT.r, -90, 0)], LT.E / 2, LT.H)] },
  // 기둥 잇기: 기둥 둘이 위아래로 이어지고 단은 양쪽으로 (약 26″×16″)
  { tier: 'high', big: true, center: true, chiral: true, make: () => [ltPair([{ x: LT.C, y: -LT.H }, ...ltRight()], LT.C / 2, 0)] },
]

const CENTER_TEMPLE: Template[] = [
  { tier: 'high', big: true, center: true, make: () => { const p = lens(16, 7.8, 3.4, 11); return [high(p, [edgeMid(p, 11), edgeMid(p, 23)], 3, 2)] } },
  { tier: 'high', big: true, center: true, make: () => { const p = capsule(15.6, 7.8, 9); return [high(p, [{ x: 0, y: 3.9 }, { x: 0, y: -3.9 }], 3, 2)] } },
]

/**
 * 실제 크기 고지대 (사용자 2026-12-20: 출시된 로스트 템플 고지대는 아주 크고, 둘을 붙여 더 큰 고지대도 만든다).
 * 공개 치수는 경사로 확장(약 393×197mm ≈ 15.6″×7.8″)뿐이라 그 판 크기를 기준으로 테마마다 한 덩이 + 붙인 덩이
 */
const BIG_L = 15.6
const BIG_W = 7.8
/** ㄱ자: 긴 팔 a, 짧은 팔 b, 폭 w (원점 가운데) */
const ell = (a: number, b: number, w: number): Pt[] => centered([[0, 0], [a, 0], [a, w], [w, w], [w, b], [0, b]], a / 2, b / 2)
/** ㅗ자: 가로 a×w 위에 가운데 기둥 s×h */
const tee = (a: number, w: number, s: number, h: number): Pt[] =>
  centered([[0, 0], [a, 0], [a, w], [(a + s) / 2, w], [(a + s) / 2, w + h], [(a - s) / 2, w + h], [(a - s) / 2, w], [0, w]], a / 2, (w + h) / 2)
/** 양 끝을 깎은 긴 육각형 (신전 단) */
const longHex = (L: number, W: number, cut: number): Pt[] => [
  { x: -L / 2, y: 0 }, { x: -L / 2 + cut, y: -W / 2 }, { x: L / 2 - cut, y: -W / 2 }, { x: L / 2, y: 0 }, { x: L / 2 - cut, y: W / 2 }, { x: -L / 2 + cut, y: W / 2 },
]
/** 모서리를 깎은 긴 팔각형 */
const longOct = (L: number, W: number, cut: number): Pt[] => [
  { x: -L / 2 + cut, y: -W / 2 }, { x: L / 2 - cut, y: -W / 2 }, { x: L / 2, y: -W / 2 + cut }, { x: L / 2, y: W / 2 - cut },
  { x: L / 2 - cut, y: W / 2 }, { x: -L / 2 + cut, y: W / 2 }, { x: -L / 2, y: W / 2 - cut }, { x: -L / 2, y: -W / 2 + cut },
]
const BIG_HIGH: Record<'lostTemple' | 'aiur' | 'koprulu' | 'refinery', Template[]> = {
  lostTemple: [
    { tier: 'high', big: true, real: true, make: () => { const p = longHex(BIG_L, BIG_W, 2); return [high(p, [edgeMid(p, 0), edgeMid(p, 3)])] } },
    { tier: 'high', big: true, real: true, make: () => { const p = ell(BIG_L, BIG_L * 0.75, BIG_W); return [high(p, [edgeMid(p, 1), edgeMid(p, 4)], 3, 2)] } },
  ],
  aiur: [
    { tier: 'high', big: true, real: true, make: () => { const p = longOct(BIG_L, BIG_W, 2.2); return [high(p, [edgeMid(p, 2), edgeMid(p, 6)])] } },
    { tier: 'high', big: true, real: true, make: () => { const p = ngon(6.6, 8, 22.5); return [high(p, [edgeMid(p, 1), edgeMid(p, 3), edgeMid(p, 5), edgeMid(p, 7)])] } },
  ],
  koprulu: [
    // 3″ 칸 조립식 (사용자 2026-12-21): 5×3칸 한 덩이, 5×2칸 + 2×2칸을 붙인 ㅗ자
    { tier: 'high', chiral: true, big: true, real: true, make: () => { const p = box(15, 9); return [sector(p, [{ x: -15 / 2, y: 0 }])] } },
    { tier: 'high', chiral: true, big: true, real: true, make: () => { const p = tee(15, 6, 6, 6); return [sector(p, [{ x: -15 / 2, y: 0 }, edgeMid(p, 4)], 2)] } },
  ],
  refinery: [
    { tier: 'high', big: true, real: true, make: () => { const p = box(BIG_L, BIG_W); return [high(p, [{ x: -BIG_L / 2, y: 0 }, { x: BIG_L / 2, y: 0 }, { x: 0, y: BIG_W / 2 }])] } },
    { tier: 'high', big: true, real: true, make: () => { const p = ell(BIG_L, BIG_L * 0.75, BIG_W); return [high(p, [edgeMid(p, 1), edgeMid(p, 4)], 3, 2)] } },
  ],
}

export type TerrainThemeId = 'lostTemple' | 'koprulu' | 'aiur' | 'refinery' | 'lab'

/** 지형 테마: 쓰는 틀, 종류별 쌍 수(정규전 54″×36″ 기준, 판 넓이에 비례), 시야 가림막(부쉬·잔해), 도로, 고지대 위 점령지 확률 */
export interface TerrainTheme {
  id: TerrainThemeId
  name: { ko: string; en: string }
  blurb: { ko: string; en: string }
  templates: Template[]
  high: [number, number]
  block: [number, number]
  low: [number, number]
  screen: { look?: 'rubble'; pairs: [number, number] } | null
  roads?: boolean
  /** 판을 반으로 가르는 벽 (가운데 마커 자리만 통로, 사용자 요청 2026-12-18) */
  divide?: boolean
  /** 바깥은 비우고 가운데에 외벽·방으로 된 시설 하나 (연구 시설, 사용자 2026-12-19) */
  lab?: boolean
  markerHigh: number
  /** 실제 크기 고지대부터 놓아 볼 확률 (기본 0.55) */
  realP?: number
  /** 판 가운데 큰 신전을 놓아 볼 확률 (CENTER_TEMPLE) */
  centerHigh?: number
  /** 옆 가장자리에 붙인 고지대를 놓아 볼 확률 (side 틀) */
  sideHigh?: number
  /** 고지대를 45° 단위로 돌린다 (로스트 템플 배치 작례: 큰 경사로가 비스듬히 놓인다) */
  diagHigh?: boolean
  /** 크기 3 거대 바위: 가운데 하나 또는 대칭 한 쌍 (아이어, 사용자 2026-12-20) */
  hugeRocks?: boolean
  /** 시작 화면 목록과 무작위 고르기에서 뺀다 (코드·저장된 판은 그대로). 되살리려면 이 줄만 지운다 */
  hidden?: boolean
}

export const TERRAIN_THEMES: TerrainTheme[] = [
  {
    id: 'lostTemple',
    name: { ko: '로스트 템플', en: 'Lost Temple' },
    blurb: { ko: '고르게 섞인 벽·바위·고지대, 길목을 가리는 부쉬', en: 'Balanced walls, rocks and high ground; bushes screen the chokes' },
    // 프로토스 곡선형 고지대는 두 번 넣어 자주 나오게 (사용자 2026-12-20: '큰 고지대 둘' 느낌이 너무 강하다)
    // 공식 고지대 한 조각과 그 조합 (사용자 2026-12-21) 위주, 프로토스 곡선형·작은 고지대는 가끔
    templates: [...LOST_TEMPLE, ...LT_OFFICIAL, ...PROTOSS_HIGH, ...LT_COMBOS, ...LT_COMBOS, ...CENTER_TEMPLE],
    high: [1, 1],
    // 배치 작례 (사용자 2026-12-21): 긴 벽 여럿 + 작은 소품, 큰 고지대는 비스듬히
    block: [3, 4],
    low: [2, 3],
    screen: { pairs: [1, 2] },
    diagHigh: true,
    sideHigh: 0.5,
    markerHigh: 0.3,
    realP: 0.8,
    centerHigh: 0.6,
  },
  {
    id: 'koprulu',
    name: { ko: '코프룰루 폐허', en: 'Koprulu Ruins' },
    blurb: { ko: '갈래진 넓은 도로, 골목진 큰 폐허 건물과 고지대. 잔해는 부쉬처럼 시야만 가린다', en: 'Branching wide roads, big ruined blocks with alleys and high ground. Rubble blocks sight like bushes' },
    templates: [...KOPRULU, ...BIG_HIGH.koprulu, ...SECTOR],
    high: [1, 1.5],
    block: [5, 6],
    low: [1, 1.5],
    screen: { look: 'rubble', pairs: [2, 3] },
    roads: true,
    markerHigh: 0.5,
  },
  {
    id: 'aiur',
    name: { ko: '아이어 밀림', en: 'Aiur Jungle' },
    blurb: { ko: '거대한 바위, 나무가 빽빽한 숲, 곳곳의 부쉬로 시야가 짧다. 근접·은폐 유닛에게 유리', en: 'Huge boulders, dense tree lines and bushes everywhere: short sight lines favour melee and stealth' },
    templates: [...AIUR, ...BIG_HIGH.aiur, ...PROTOSS_HIGH],
    high: [1, 1],
    block: [2, 3],
    low: [1, 2],
    screen: { pairs: [5, 7] },
    markerHigh: 0.4,
    hugeRocks: true,
  },
  {
    id: 'refinery',
    name: { ko: '정유 기지', en: 'Refinery' },
    blurb: { ko: '가운데 벽이 판을 반으로 가르고, 5번 마커 자리와 양옆 샛길 둘로만 오갈 수 있다. 컨테이너·상자가 빽빽하다', en: 'A wall splits the board in half; cross at Marker 5 or two side gaps. Packed with containers and crates' },
    templates: [...REFINERY, ...BIG_HIGH.refinery],
    high: [1, 1],
    block: [3, 4],
    low: [2, 3],
    screen: null,
    divide: true,
    markerHigh: 0.2,
  },
  {
    id: 'lab',
    name: { ko: '연구 시설', en: 'Research Facility' },
    blurb: {
      ko: '바깥은 탁 트였고, 가운데에 외벽으로 둘러싼 시설이 있다. 안에는 문 달린 방·건물이 여럿, 일부 문은 금 간 벽(부쉬)으로 막혀 있다. 안팎에 크기 1 잔해 더미. 통로는 3″ 이상',
      en: 'Open outskirts around a walled facility: rooms and buildings with doors inside, some doors blocked by cracked walls (bushes). Size-1 debris inside and out. Lanes are at least 3"',
    },
    templates: [],
    high: [0, 0],
    block: [0, 0],
    low: [0, 0],
    screen: null,
    lab: true,
    markerHigh: 0,
    // 너무 실험적이라 임시로 뺀다 (사용자 2026-12-22). 저장된 판·다시 보기·방은 계속 열린다
    hidden: true,
  },
]
/** 시작 화면에서 고를 수 있는 테마 (무작위도 이 중에서) */
export const PICKABLE_THEMES = TERRAIN_THEMES.filter((t) => !t.hidden)
/** 예전 이름 marSara(마 사라 폐허)는 코프룰루 폐허 */
export const themeOf = (id?: string): TerrainTheme => TERRAIN_THEMES.find((t) => t.id === (id === 'marSara' ? 'koprulu' : id)) ?? TERRAIN_THEMES[0]

/** 사각형 판 안으로 다각형을 자른다 (Sutherland–Hodgman) */
function clipToBoard(poly: Pt[], w: number, h: number): Pt[] {
  const edges: [(p: Pt) => boolean, (a: Pt, b: Pt) => Pt][] = [
    [(p) => p.x >= 0, (a, b) => ({ x: 0, y: a.y + ((b.y - a.y) * (0 - a.x)) / (b.x - a.x) })],
    [(p) => p.x <= w, (a, b) => ({ x: w, y: a.y + ((b.y - a.y) * (w - a.x)) / (b.x - a.x) })],
    [(p) => p.y >= 0, (a, b) => ({ x: a.x + ((b.x - a.x) * (0 - a.y)) / (b.y - a.y), y: 0 })],
    [(p) => p.y <= h, (a, b) => ({ x: a.x + ((b.x - a.x) * (h - a.y)) / (b.y - a.y), y: h })],
  ]
  let out = poly
  for (const [inside, cut] of edges) {
    const src = out
    out = []
    for (let i = 0; i < src.length; i++) {
      const a = src[(i + src.length - 1) % src.length]
      const b = src[i]
      if (inside(b)) {
        if (!inside(a)) out.push(cut(a, b))
        out.push(b)
      } else if (inside(a)) out.push(cut(a, b))
    }
  }
  return out
}

export interface Road {
  /** 가운데 선 (판 밖까지 뻗는다) */
  a: Pt
  b: Pt
  width: number
}
/** 도로 다각형 (판 안으로 자른 것) */
export function roadPoly(r: Road, board: { w: number; h: number }): Pt[] {
  const L = Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y) || 1
  const nx = (-(r.b.y - r.a.y) / L) * (r.width / 2)
  const ny = ((r.b.x - r.a.x) / L) * (r.width / 2)
  return clipToBoard([{ x: r.a.x + nx, y: r.a.y + ny }, { x: r.b.x + nx, y: r.b.y + ny }, { x: r.b.x - nx, y: r.b.y - ny }, { x: r.a.x - nx, y: r.a.y - ny }], board.w, board.h)
}

/**
 * 도로 배치 (코프룰루 폐허). 판 가운데 점대칭으로 여러 꼴 중 하나:
 * 가로·세로 네거리, 큰길 + 가로지르는 길 두 줄, 큰길 + 엇갈린 T자 골목, 큰길 + ㄱ자로 꺾여 나가는 길. 가끔 비스듬히 돌린 네거리
 */
function layRoads(board: { w: number; h: number }, rnd: () => number): Road[] {
  const { w, h } = board
  const c = { x: w / 2, y: h / 2 }
  const far = w + h
  const W = 5.5 + rnd() * 1.5
  const line = (p: Pt, deg0: number, both = true): Road => {
    const d = { x: Math.cos(deg0 * deg), y: Math.sin(deg0 * deg) }
    return { a: both ? { x: p.x - d.x * far, y: p.y - d.y * far } : p, b: { x: p.x + d.x * far, y: p.y + d.y * far }, width: W }
  }
  const twin = (r: Road): Road => ({ a: { x: w - r.a.x, y: h - r.a.y }, b: { x: w - r.b.x, y: h - r.b.y }, width: r.width })
  const sgn = rnd() < 0.5 ? 1 : -1
  // 도로는 가급적 가로·세로 (사용자 요청 2026-12-18). 가끔만 비스듬히 돌린 네거리
  if (rnd() < 0.15) {
    const th = sgn * (15 + rnd() * 20)
    return [line(c, th), line(c, th + 90)]
  }
  const kind = Math.floor(rnd() * 4)
  if (kind === 0) return [line(c, 0), line(c, 90)]
  const vertical = rnd() < 0.35
  const th = vertical ? 90 : 0
  const main = line(c, th)
  const off = (vertical ? h : w) * (0.18 + rnd() * 0.1)
  const p = { x: c.x + Math.cos(th * deg) * off, y: c.y + Math.sin(th * deg) * off }
  if (kind === 1) {
    // 큰길 + 나란한 가로지르는 길 두 줄 (#자를 반으로)
    const cross = line(p, th + 90)
    return [main, cross, twin(cross)]
  }
  if (kind === 2) {
    // 큰길 + 엇갈린 T자 골목: 큰길에서 직각으로 한쪽 끝까지
    const branch = line(p, th + (rnd() < 0.5 ? 90 : -90), false)
    return [main, branch, twin(branch)]
  }
  // 큰길 + ㄱ자로 꺾여 나가는 길: 큰길에서 직각으로 나가다 다시 꺾여 판 끝으로
  const out = th + (rnd() < 0.5 ? 90 : -90)
  const len = (vertical ? w : h) * 0.28
  const q = { x: p.x + Math.cos(out * deg) * len, y: p.y + Math.sin(out * deg) * len }
  // 꺾이는 모서리가 네모나게 비지 않게 다리를 도로 폭 절반만큼 더 뻗는다
  const leg = { a: p, b: { x: q.x + Math.cos(out * deg) * (W / 2), y: q.y + Math.sin(out * deg) * (W / 2) }, width: W }
  // 다시 꺾을 때는 판 바깥쪽으로 (큰길 가운데에서 멀어지는 쪽)
  const turn = line(q, th, false)
  return [main, leg, twin(leg), turn, twin(turn)]
}

/**
 * 기본 지형 배치: 시드마다 다른 판. 판 가운데를 기준으로 점대칭 또는 가로선 대칭 (양쪽이 공평하게).
 * 개수와 구성은 테마를 따르되 기본 규칙서 9장 지형 밀도 지침 안팎이다 (정규전 54″×36″ 기준 총 8~12개, 판 크기에 비례).
 * 진입 경계 사이로 폭 6″ 이상 사격 통로가 2개 이상 남지 않으면 다시 놓는다.
 * 진입 경계에서 6″, 마커에서 3″, 다른 지형·판 옆 가장자리에서 3″은 비운다 (크기 3 유닛도 지나가는 틈).
 * 다만 고지대가 점령지(마커)를 품을 수 있고, 부쉬·잔해는 통로·지형 끝에 붙여 깐다.
 */
/** 지형 수 (크기 2 이상). 큰 고지대처럼 넓은 조각은 넓이 12″²마다 하나로 쳐서 최대 3개 */
const solidCount = (ts: Terrain[]) => ts.filter((t) => t.size >= 2).reduce((a, t) => a + Math.max(1, Math.min(3, Math.floor(polyArea(t.poly) / 12))), 0)
/** 같은 판을 여러 번 그릴 때(설정 화면 미리보기) 다시 만들지 않게 최근 몇 판을 기억한다 */
const layoutCache = new Map<string, { terrain: Terrain[]; roads: Pt[][] }>()
export function terrainLayout(board: { w: number; h: number }, markers: Pt[], seed = 7, theme: TerrainThemeId = 'lostTemple', zones?: ZoneHint[]): { terrain: Terrain[]; roads: Pt[][] } {
  const key = JSON.stringify([board, markers, seed, theme, zones])
  const hit = layoutCache.get(key)
  if (hit) return hit
  const lay = terrainLayout0(board, markers, seed, theme, zones)
  layoutCache.set(key, lay)
  if (layoutCache.size > 16) layoutCache.delete(layoutCache.keys().next().value!)
  return lay
}
function terrainLayout0(board: { w: number; h: number }, markers: Pt[], seed: number, theme: TerrainThemeId, zones?: ZoneHint[]): { terrain: Terrain[]; roads: Pt[][] } {
  if (theme === 'lab') {
    const drawn = labPreset(board, markers, zones)
    if (drawn) return { terrain: drawn, roads: [] }
  }
  let best: { terrain: Terrain[]; roads: Pt[][] } = { terrain: [], roads: [] }
  let bestLanes = -1
  const allowed = zones?.length ? symmetriesFor(board, zones) : undefined
  // 지형이 너무 적은 판은 다시 굴린다 (사용자 2026-12-21 "왜 벽이 하나도 없어?"): 크기 2 이상이 정규전 8개(넓이 비례, 최소 6)
  const want = Math.max(6, Math.round((8 * board.w * board.h) / 1944))
  let bestScore = -1
  for (let k = 0; k < 24; k++) {
    const lay = layTerrain(board, markers, (seed + k * 104729) >>> 0, themeOf(theme), allowed, zones)
    // 도로가 있는 판은 도로가 사격 통로 노릇을 하니 통로 수를 따지지 않는다. 연구 시설은 바깥이 다 열려 있다
    const lanes = lay.roads.length || themeOf(theme).divide || themeOf(theme).lab ? 9 : firingLanes(board, lay.terrain)
    const solid = solidCount(lay.terrain)
    // 지형 수 때문에 다시 굴리는 건 8번까지 (판 만드는 시간)
    if (lanes >= 2 && (solid >= want || k >= 7)) return lay
    const score = (lanes >= 2 ? 100 : lanes * 10) + Math.min(solid, want)
    if (score > bestScore) {
      best = lay
      bestScore = score
      bestLanes = lanes
    }
  }
  void bestLanes
  return best
}
/** 연구 시설: 사용자가 그린 판이 있는 전장이면 그대로 (labPresets.ts) */
function labPreset(board: { w: number; h: number }, markers: Pt[], zones?: ZoneHint[]): Terrain[] | undefined {
  if (!zones?.length) return undefined
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01
  const flat = (z: ZoneHint) => z.poly.flatMap((q) => (Array.isArray(q) ? q : [q.x, q.y]))
  const sameZone = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => near(v, b[i]))
  const pre = LAB_PRESETS.find(
    (r) =>
      near(r.w, board.w) &&
      near(r.h, board.h) &&
      r.markers.length === markers.length &&
      r.markers.every(([x, y]) => markers.some((m) => near(m.x, x) && near(m.y, y))) &&
      r.zones.length === zones.length &&
      r.zones.every((a) => zones.some((z) => sameZone(a, flat(z)))),
  )
  if (!pre) return undefined
  const pts = (a: number[]) => a.flatMap((v, i) => (i % 2 ? [] : [{ x: v, y: a[i + 1] }]))
  return pre.pieces.map(([kind, size, poly, o], i) => ({
    id: `lab${i}`,
    kind,
    size,
    poly: pts(poly),
    ...(o?.top ? { top: true } : {}),
    ...(o?.look ? { look: o.look } : {}),
    ...(o?.access ? { access: pts(o.access) } : {}),
  }))
}
export const defaultTerrain = (board: { w: number; h: number }, markers: Pt[], seed = 7, theme: TerrainThemeId = 'lostTemple', zones?: ZoneHint[]): Terrain[] =>
  terrainLayout(board, markers, seed, theme, zones).terrain

/** 배치 구역 (색 → 쪽). 지형 대칭이 양쪽 구역을 서로 맞바꾸게 고르는 데 쓴다 */
export type ZoneHint = { side: 'A' | 'B'; poly: ([number, number] | Pt)[] }
export type TerrainSym = 'rot' | 'mirrorY' | 'mirrorX' | 'transpose' | 'anti'
const SYM: Record<TerrainSym, (p: Pt, w: number, h: number) => Pt> = {
  rot: (p, w, h) => ({ x: w - p.x, y: h - p.y }),
  mirrorY: (p, _w, h) => ({ x: p.x, y: h - p.y }),
  mirrorX: (p, w) => ({ x: w - p.x, y: p.y }),
  transpose: (p) => ({ x: p.y, y: p.x }),
  anti: (p, w, h) => ({ x: w - p.y, y: h - p.x }),
}
/**
 * 양쪽에 공평한 대칭: 한쪽 배치 구역을 옮기면 상대 구역에 겹치는 대칭만 (사용자 2026-12-18: 승률 쏠림은 지형에서).
 * 예: 대각 모서리 배치에 가로선 대칭을 쓰면 한쪽만 같은 지형을 받는다.
 */
export function symmetriesFor(board: { w: number; h: number }, zones: ZoneHint[]): TerrainSym[] {
  const pt = (q: [number, number] | Pt): Pt => (Array.isArray(q) ? { x: q[0], y: q[1] } : q)
  const cen = (z: ZoneHint) => {
    const ps = z.poly.map(pt)
    return { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length }
  }
  const zs = zones.map((z) => ({ side: z.side, c: cen(z) }))
  return (Object.keys(SYM) as TerrainSym[]).filter((k) => {
    if ((k === 'transpose' || k === 'anti') && Math.abs(board.w - board.h) > 0.01) return false
    return zs.every((z) => {
      const t = SYM[k](z.c, board.w, board.h)
      return zs.some((o) => o.side !== z.side && Math.hypot(o.c.x - t.x, o.c.y - t.y) < 2)
    })
  })
}

/**
 * 금 간 벽 (연구 시설의 부쉬, 사용자 2026-12-20): 길이 len, 두께 wid 벽에 위·아래로 V자 홈이 엇갈려 패여 금이 간 모양.
 * 꼭짓점 2와 7이 홈 끝: crackLines가 그 사이 금과 잔금을 긋는다
 */
function crackedWall(len: number, wid: number, sym = false): Pt[] {
  const hx = len / 2
  const hy = wid / 2
  const d = wid * 0.3
  // sym: 홈이 한가운데라 앞뒤·좌우로 뒤집어도 같은 꼴 (대칭 축 위의 조각용)
  if (sym)
    return [
      [-hx, -hy], [-0.2, -hy], [0, -hy + d], [0.2, -hy], [hx, -hy],
      [hx, hy], [0.2, hy], [0, hy - d], [-0.2, hy], [-hx, hy],
    ].map(([x, y]) => ({ x, y }))
  return [
    [-hx, -hy], [-0.18, -hy], [0.04, -hy + d], [0.2, -hy], [hx, -hy],
    [hx, hy], [0.14, hy], [-0.06, hy - d], [-0.24, hy], [-hx, hy],
  ].map(([x, y]) => ({ x, y }))
}
/** 금 간 벽에 그을 금들: 가운데 홈 끝을 잇는 큰 금 + 양쪽의 잔금. 다른 지형은 빈 배열 */
export function crackLines(t: Terrain): Pt[][] {
  if (t.look !== 'cracked' || t.poly.length !== 10) return []
  const [p0, , , , p4, p5, , , , p9] = t.poly
  const L = Math.hypot(p4.x - p0.x, p4.y - p0.y) || 1
  const W = Math.hypot(p9.x - p0.x, p9.y - p0.y) || 1
  const ux = { x: (p4.x - p0.x) / L, y: (p4.y - p0.y) / L }
  const uy = { x: (p9.x - p0.x) / W, y: (p9.y - p0.y) / W }
  const c = { x: (p0.x + p5.x) / 2, y: (p0.y + p5.y) / 2 }
  const at = (x: number, y: number): Pt => ({ x: c.x + ux.x * x + uy.x * y, y: c.y + ux.y * x + uy.y * y })
  const h = W / 2
  return [
    [t.poly[2], at(0.14, -h * 0.15), at(-0.06, h * 0.2), t.poly[7]],
    [at(-L * 0.3, -h), at(-L * 0.27, -h * 0.4), at(-L * 0.32, h * 0.1)],
    [at(L * 0.28, h), at(L * 0.31, h * 0.35), at(L * 0.26, -h * 0.05)],
  ]
}

/**
 * 연구 시설 (사용자 2026-12-19, 2026-12-20 그림): 판 바깥은 비우고, 가운데에 외벽으로 둘러싼 시설 하나.
 * 외벽에는 문 몇 개, 안에는 문 달린 방·건물 몇 채와 방에서 뻗은 짧은 벽. 벽은 모두 크기 2.
 * 문 일부는 금 간 벽(부쉬 규칙: 시야를 가리고 지나가면 부서진다)으로 막혀 있다. 크기 1 잔해(벽 두께의 부서진 토막)가 안팎에 고르게.
 * 벽·상자 사이 통로는 3″ 이상. 문은 3.6″. 배치 구역에 맞는 대칭(twinPt)으로 양쪽 공평. 마커·배치 구역(2″)은 비운다
 */
function labCompound(board: { w: number; h: number }, markers: Pt[], rnd: () => number, twinPt: (p: Pt) => Pt, zones?: ZoneHint[]): Terrain[] {
  const { w, h } = board
  const T = 0.5
  /** 외벽은 바깥쪽으로 더 두껍다 (사용자 2026-12-21). 안쪽 면은 그대로라 안쪽 통로는 변하지 않는다 */
  const OUT = 0.7
  const DOOR = 3.6
  const LANE = 3
  const CHUNK = 6
  const MR = 40 / 25.4 / 2
  const zonePolys = (zones ?? []).map((z) => z.poly.map((q) => (Array.isArray(q) ? { x: q[0], y: q[1] } : q)))
  const square = Math.abs(w - h) < 0.01
  const okArea = (poly: Pt[]) =>
    poly.every((p) => p.x >= 1 && p.x <= w - 1 && p.y >= 3 && p.y <= h - 3) &&
    markers.every((m) => polyDist(m, poly) > MR + 0.4) &&
    zonePolys.every((z) => polyGap(poly, z) > 2)
  // 점령 범위 (마커 가장자리에서 3″): 외벽에 걸치지 않게 외벽 크기를 고른다 (사용자 2026-12-21)
  const CTRL = 3 + MR + 0.05
  /** 정문 기둥이 외벽 바깥으로 더 나온 만큼 */
  const POST = 0.3
  /** 외벽 꼴 (사용자 2026-12-21: 꼭 직사각형일 필요는 없다): 네모, ㄹ자(Z·S), ㄷ자(한 변 가운데가 파임), ㄱ자(모서리 하나 파임), 工자(마주 보는 두 변이 파임) */
  type Shape = 'rect' | 'z' | 's' | 'uL' | 'uR' | 'uT' | 'uB' | 'lTL' | 'lTR' | 'lBL' | 'lBR' | 'hX' | 'hY'
  const SHAPES: Shape[] = ['rect', 'z', 's', 'uL', 'uR', 'uT', 'uB', 'lTL', 'lTR', 'lBL', 'lBR', 'hX', 'hY']
  // 파인 크기 후보 (인치): 마커 점령 범위가 파인 자리에 쏙 들어가도록 여러 크기를 본다
  // 파인 크기 후보 (인치): 고른 간격 몇 개 + 마커 점령 범위 바로 바깥에 벽 선이 오는 크기 (마커가 파인 자리나 안쪽에 쏙 들어가게)
  const spread = (lo: number, hi: number) => (hi < lo ? [] : [lo, (lo + hi) / 2, hi])
  /** 벽 선이 마커에서 점령 범위 + 벽 반 두께(안쪽) 또는 + 두꺼운 바깥 두께만큼 떨어지는 자리 */
  const fitLines = (vs: number[]) => vs.flatMap((v) => [CTRL + T / 2 + 0.01, CTRL + T / 2 + OUT + 0.01].flatMap((d) => [v - d, v + d]))
  const mx = fitLines(markers.map((m) => m.x))
  const my = fitLines(markers.map((m) => m.y))
  const pick = (lo: number, hi: number, fromLines: number[]) => [...new Set([...spread(lo, hi), ...fromLines.filter((v) => v >= lo && v <= hi)].map((v) => Math.round(v * 100) / 100))]
  const dims = (sh: Shape, x0: number, y0: number, cw: number, ch: number): [number, number][] => {
    if (sh === 'rect') return [[0, 0]]
    const x1 = x0 + cw
    const y1 = y0 + ch
    // 파인 깊이: 왼쪽·오른쪽(또는 위·아래) 변에서 벽 선까지
    const depthX = (lo: number, hi: number) => pick(lo, hi, mx.flatMap((l) => [l - x0, x1 - l]))
    const depthY = (lo: number, hi: number) => pick(lo, hi, my.flatMap((l) => [l - y0, y1 - l]))
    if (sh === 'z' || sh === 's' || sh[0] === 'l') return depthX(6, cw - 9).flatMap((a) => (square ? [[a, a] as [number, number]] : depthY(6, ch - 8).map((b) => [a, b] as [number, number])))
    const v = sh === 'uL' || sh === 'uR' || sh === 'hX'
    const perp = v ? cw : ch
    const along = v ? ch : cw
    const dHi = sh[0] === 'u' ? Math.min(perp - 10, perp * 0.4) : (perp - 10) / 2
    const dd = v ? depthX(5, dHi) : depthY(5, dHi)
    // 파인 폭: 가운데 선에서 양쪽 벽 선까지의 두 배
    const c = v ? (y0 + y1) / 2 : (x0 + x1) / 2
    const nn = pick(6, along - 10, (v ? my : mx).map((l) => 2 * Math.abs(l - c)))
    return dd.flatMap((d) => nn.map((n) => [d, n] as [number, number]))
  }
  const P = (x: number, y: number): Pt => ({ x, y })
  const shapeV = (sh: Shape, x0: number, y0: number, x1: number, y1: number, f: [number, number]): Pt[] | null => {
    const cw = x1 - x0
    const ch = y1 - y0
    const xm = (x0 + x1) / 2
    const ym = (y0 + y1) / 2
    if (sh === 'rect') return [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)]
    // 좁은 외벽을 꺾으면 벽 조각만 남은 것처럼 보인다
    if (cw < 18 || ch < 15) return null
    if (sh === 'z' || sh === 's') {
      const [a, b] = f
      if (a < 6 || b < 6 || cw - a < 9 || ch - b < 8) return null
      return sh === 'z'
        ? [P(x0, y0), P(x1 - a, y0), P(x1 - a, y0 + b), P(x1, y0 + b), P(x1, y1), P(x0 + a, y1), P(x0 + a, y1 - b), P(x0, y1 - b)]
        : [P(x0 + a, y0), P(x1, y0), P(x1, y1 - b), P(x1 - a, y1 - b), P(x1 - a, y1), P(x0, y1), P(x0, y0 + b), P(x0 + a, y0 + b)]
    }
    if (sh[0] === 'u') {
      const v = sh === 'uL' || sh === 'uR'
      const [d, n] = f
      if (d < 5 || n < 6 || ((v ? ch : cw) - n) / 2 < 5 || (v ? cw : ch) - d < 10 || d > (v ? cw : ch) * 0.4) return null
      if (sh === 'uL') return [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1), P(x0, ym + n / 2), P(x0 + d, ym + n / 2), P(x0 + d, ym - n / 2), P(x0, ym - n / 2)]
      if (sh === 'uR') return [P(x0, y0), P(x1, y0), P(x1, ym - n / 2), P(x1 - d, ym - n / 2), P(x1 - d, ym + n / 2), P(x1, ym + n / 2), P(x1, y1), P(x0, y1)]
      if (sh === 'uT') return [P(x0, y0), P(xm - n / 2, y0), P(xm - n / 2, y0 + d), P(xm + n / 2, y0 + d), P(xm + n / 2, y0), P(x1, y0), P(x1, y1), P(x0, y1)]
      return [P(x0, y0), P(x1, y0), P(x1, y1), P(xm + n / 2, y1), P(xm + n / 2, y1 - d), P(xm - n / 2, y1 - d), P(xm - n / 2, y1), P(x0, y1)]
    }
    if (sh[0] === 'l') {
      const [a, b] = f
      if (a < 6 || b < 6 || cw - a < 9 || ch - b < 8) return null
      if (sh === 'lTL') return [P(x0 + a, y0), P(x1, y0), P(x1, y1), P(x0, y1), P(x0, y0 + b), P(x0 + a, y0 + b)]
      if (sh === 'lTR') return [P(x0, y0), P(x1 - a, y0), P(x1 - a, y0 + b), P(x1, y0 + b), P(x1, y1), P(x0, y1)]
      if (sh === 'lBL') return [P(x0, y0), P(x1, y0), P(x1, y1), P(x0 + a, y1), P(x0 + a, y1 - b), P(x0, y1 - b)]
      return [P(x0, y0), P(x1, y0), P(x1, y1 - b), P(x1 - a, y1 - b), P(x1 - a, y1), P(x0, y1)]
    }
    // 工자: 마주 보는 두 변 가운데가 파인 꼴 (hX: 왼쪽·오른쪽, hY: 위·아래)
    const v = sh === 'hX'
    const [d, n] = f
    // 파인 곳 안쪽 폭이 벽 두께(안 T/2 + 바깥 OUT)를 빼고도 3″ 남게
    if (d < LANE + 2 * (T / 2 + OUT) || n < 6 || ((v ? ch : cw) - n) / 2 < 5 || (v ? cw : ch) - 2 * d < 10) return null
    return v
      ? [P(x0, y0), P(x1, y0), P(x1, ym - n / 2), P(x1 - d, ym - n / 2), P(x1 - d, ym + n / 2), P(x1, ym + n / 2), P(x1, y1), P(x0, y1), P(x0, ym + n / 2), P(x0 + d, ym + n / 2), P(x0 + d, ym - n / 2), P(x0, ym - n / 2)]
      : [P(x0, y0), P(xm - n / 2, y0), P(xm - n / 2, y0 + d), P(xm + n / 2, y0 + d), P(xm + n / 2, y0), P(x1, y0), P(x1, y1), P(xm + n / 2, y1), P(xm + n / 2, y1 - d), P(xm - n / 2, y1 - d), P(xm - n / 2, y1), P(x0, y1)]
  }
  /** 변: a→b는 좌표가 커지는 쪽, s는 바깥 방향 (가로 변은 y, 세로 변은 x 부호) */
  type Edge = { a: Pt; b: Pt; horiz: boolean; s: number; len: number }
  const edgesOf = (V: Pt[]): Edge[] =>
    V.map((p, i) => {
      const q = V[(i + 1) % V.length]
      const horiz = Math.abs(p.y - q.y) < 1e-9
      const a = horiz ? (p.x < q.x ? p : q) : p.y < q.y ? p : q
      const b = a === p ? q : p
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
      const s = pointInPoly(horiz ? { x: mid.x, y: mid.y + 0.05 } : { x: mid.x + 0.05, y: mid.y }, V) ? -1 : 1
      return { a, b, horiz, s, len: horiz ? b.x - a.x : b.y - a.y }
    })
  /** 변 단면 (벽 두께 방향 범위). 바깥쪽으로 out만큼 더 두껍다 */
  const band = (e: Edge, out: number): [number, number] => {
    const c = e.horiz ? e.a.y : e.a.x
    const lo = c - T / 2 - (e.s < 0 ? out : 0)
    return [lo, lo + T + out]
  }
  const symOk = (V: Pt[]) => V.every((p) => V.some((q) => Math.hypot(twinPt(p).x - q.x, twinPt(p).y - q.y) < 1e-6))
  // 외벽 크기: 판의 34~66%에서 점령 범위가 외벽에 걸치지 않고 배치 구역과 떨어지는 크기·꼴 중 고른다
  const cands: { cw: number; ch: number; sh: Shape; V: Pt[]; bad: number }[] = []
  /** 꼴마다 판 대칭과 맞는지 (크기와 상관없다) */
  const symCache: Partial<Record<Shape, boolean>> = {}
  /** 변 하나의 외벽 전체 (양 끝 기둥까지, 두꺼운 두께로. extra: 바깥으로 더 나온 정문 기둥) */
  const edgeRect = (e: Edge, extra = 0) => {
    const [l0, h0] = band(e, OUT)
    const lo = e.s < 0 ? l0 - extra : l0
    const hi = e.s > 0 ? h0 + extra : h0
    return e.horiz ? rect(e.a.x - T / 2 - OUT, lo, e.len + T + 2 * OUT, hi - lo) : rect(lo, e.a.y - T / 2 - OUT, hi - lo, e.len + T + 2 * OUT)
  }
  for (let cw = Math.round(w * 0.34); cw <= Math.round(w * 0.66); cw++)
    for (let ch = Math.round(h * 0.34); ch <= Math.round(h * 0.68); ch++) {
      if (square && cw !== ch) continue
      // 두꺼운 외벽(정문 기둥 포함)도 판 가장자리 15% 띠 밖에
      if ((w - cw) / 2 - T / 2 - OUT - POST <= w * 0.15 + 0.05 || (h - ch) / 2 - T / 2 - OUT - POST <= h * 0.15 + 0.05) continue
      const x0 = (w - cw) / 2
      const y0 = (h - ch) / 2
      // 배치 구역과의 거리는 바깥 테두리(네모)로 본다. 파인 자리의 벽은 그보다 안쪽이다.
      // 구역에 가까운 벽은 지워지니(okArea) 점령 범위가 걸치는 것(3)보다 무겁게 (6)
      const box = shapeV('rect', x0, y0, x0 + cw, y0 + ch, [0, 0])!
      const zoneBad = edgesOf(box).filter((e) => zonePolys.some((z) => polyGap(edgeRect(e), z) <= 2)).length * 6
      for (const sh of SHAPES)
        for (const f of dims(sh, x0, y0, cw, ch)) {
          const V = shapeV(sh, x0, y0, x0 + cw, y0 + ch, f)
          if (!V) continue
          symCache[sh] ??= symOk(V)
          if (!symCache[sh]) break
          let bad = zoneBad
          for (const e of edgesOf(V)) {
            const r = edgeRect(e)
            bad += markers.filter((m) => polyDist(m, r) < CTRL).length * 3
          }
          cands.push({ cw, ch, sh, V, bad })
        }
    }
  const best = Math.min(...cands.map((c) => c.bad))
  const okC = cands.filter((c) => c.bad === best)
  // 꼴: 네모는 30%, 나머지는 다른 꼴 중 무작위 (되는 꼴만)
  const shapesOk = [...new Set(okC.map((c) => c.sh))]
  const others = shapesOk.filter((s) => s !== 'rect')
  const pickSh = !others.length || (shapesOk.includes('rect') && rnd() < 0.3) ? 'rect' : others[Math.floor(rnd() * others.length)]
  const top = okC.filter((c) => c.sh === pickSh).sort((a, b) => b.cw * b.ch - a.cw * a.ch)
  const pickC = top[Math.floor(rnd() * Math.min(3, top.length))]
  const cw = pickC.cw
  const ch = pickC.ch
  const V = pickC.V
  const X0 = (w - cw) / 2
  const Y0 = (h - ch) / 2
  const outerEdges = edgesOf(V)
  const vArea0 = polyArea(V)
  type Piece = Omit<Terrain, 'id'>
  /** w: 문 폭 (기본 DOOR). 정문은 넓다 */
  /** post: 초소 자리 (벽만 비우고 정문 기둥·문 막이는 없다) */
  type Door = { c: Pt; horiz: boolean; w?: number; post?: boolean }
  const uniqDoors = (ds: Door[]) => ds.filter((d, i) => ds.findIndex((e) => Math.hypot(e.c.x - d.c.x, e.c.y - d.c.y) < 1e-6) === i)
  const onEdge = (d: Door, e: Edge) =>
    d.horiz === e.horiz && (e.horiz ? Math.abs(d.c.y - e.a.y) < 0.1 && d.c.x > e.a.x && d.c.x < e.b.x : Math.abs(d.c.x - e.a.x) < 0.1 && d.c.y > e.a.y && d.c.y < e.b.y)
  const cut = (a: number, b: number, holes: { c: number; w: number }[]) => {
    let segs: [number, number][] = [[a, b]]
    for (const { c, w: dw } of holes) segs = segs.flatMap(([u, v]) => [[u, Math.min(v, c - dw / 2)], [Math.max(u, c + dw / 2), v]] as [number, number][]).filter(([u, v]) => v - u > 0.6)
    return segs.flatMap(([u, v]) => {
      const k = Math.max(1, Math.round((v - u) / CHUNK))
      return Array.from({ length: k }, (_, i) => [u + ((v - u) * i) / k, u + ((v - u) * (i + 1)) / k] as [number, number])
    })
  }
  /** 정문 기둥 두 개: 문 양옆에 벽보다 조금 굵은 네모. 안쪽 면은 벽과 같고 바깥으로만 POST″ 더 나온다 (안쪽 통로는 그대로) */
  const gatePosts = (e: Edge, c: number, gw: number, out: number): Pt[][] => {
    const PP = T + out + POST
    const [b0, b1] = band(e, out)
    const lo = e.s < 0 ? b0 - POST : b0
    return [-1, 1].map((sg) => {
      const along = c + sg * (gw / 2 + PP / 2)
      return e.horiz ? rect(along - PP / 2, lo, PP, b1 - b0 + POST) : rect(lo, along - PP / 2, b1 - b0 + POST, PP)
    })
  }
  /** 다각형 둘레 벽 (문에서 끊고 CHUNK″ 안팎으로 나눈다). 변은 꼭짓점 사이만, 꼭짓점은 따로 작은 기둥 (어느 대칭에도 같은 꼴) */
  const polyRing = (VV: Pt[], doors: Door[], out = 0): Piece[] => {
    const es = edgesOf(VV)
    const res: Piece[] = []
    for (const e of es) {
      const [lo, hi] = band(e, out)
      const hs = doors.filter((d) => onEdge(d, e)).map((d) => ({ c: e.horiz ? d.c.x : d.c.y, w: d.w ?? DOOR }))
      const [u0, v0] = e.horiz ? [e.a.x, e.b.x] : [e.a.y, e.b.y]
      for (const [u, v] of cut(u0 + T / 2, v0 - T / 2, hs)) res.push({ kind: 'wall', size: 2, poly: e.horiz ? rect(u, lo, v - u, hi - lo) : rect(lo, u, hi - lo, v - u) })
    }
    // 꼭짓점 기둥: 가로 변 단면 × 세로 변 단면 (안으로 꺾인 모서리도 같은 규칙)
    VV.forEach((_, i) => {
      const e1 = es[i]
      const e0 = es[(i - 1 + VV.length) % VV.length]
      const [ylo, yhi] = band(e1.horiz ? e1 : e0, out)
      const [xlo, xhi] = band(e1.horiz ? e0 : e1, out)
      res.push({ kind: 'wall', size: 2, poly: rect(xlo, ylo, xhi - xlo, yhi - ylo) })
    })
    // 정문 기둥: 넓은 문 양옆에 벽보다 조금 굵은 네모 기둥 (바깥 둘레만)
    if (out > 0)
      for (const d of doors.filter((e) => (e.w ?? DOOR) > DOOR && !e.post)) {
        const e = es.find((f) => onEdge(d, f))
        if (!e) continue
        for (const poly of gatePosts(e, d.horiz ? d.c.x : d.c.y, d.w ?? DOOR, out)) res.push({ kind: 'wall', size: 2, poly })
      }
    return res
  }
  const ring = (x0: number, y0: number, x1: number, y1: number, doors: Door[]): Piece[] => polyRing([P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)], doors)
  /** 직사각형이 외벽 안에 다 들어가는지 (파인 자리에 걸치지 않게, 0.5″ 간격 점으로 본다) */
  const inRect = (x0: number, y0: number, x1: number, y1: number) => {
    const nx = Math.ceil((x1 - x0) / 0.5)
    const ny = Math.ceil((y1 - y0) / 0.5)
    for (let i = 0; i <= nx; i++)
      for (let j = 0; j <= ny; j++) if (!pointInPoly({ x: x0 + 0.02 + ((x1 - x0 - 0.04) * i) / nx, y: y0 + 0.02 + ((y1 - y0 - 0.04) * j) / ny }, V)) return false
    return true
  }
  /** 문을 막는 금 간 벽 (부쉬) */
  /** 같은 변에서 다른 문과 겹치거나 가까운 문 (넓게 트인 자리라 막지 않는다) */
  const crowded = (d: Door, ds: Door[]) => ds.some((e) => e !== d && e.horiz === d.horiz && Math.hypot(e.c.x - d.c.x, e.c.y - d.c.y) < DOOR + 1.5)
  const plug = (d: Door, out = 0): Piece => {
    const base = crackedWall(DOOR - 0.6, T + out)
    // 외벽 문: 두꺼운 외벽처럼 바깥쪽으로 out만큼 더 (가운데를 바깥으로 out/2 옮긴다)
    const sg = out > 0 ? (outerEdges.find((e) => onEdge(d, e))?.s ?? 1) : 1
    const c = d.horiz ? { x: d.c.x, y: d.c.y + (sg * out) / 2 } : { x: d.c.x + (sg * out) / 2, y: d.c.y }
    const poly = base.map((p) => (d.horiz ? { x: c.x + p.x, y: c.y + p.y } : { x: c.x - p.y, y: c.y + p.x }))
    return { kind: 'grass', size: 2, poly, look: 'cracked' }
  }
  const twinDoor = (d: Door): Door => {
    const c = twinPt(d.c)
    // 대각선 대칭이면 가로·세로가 바뀐다
    const q = twinPt({ x: d.c.x + (d.horiz ? 1 : 0), y: d.c.y + (d.horiz ? 0 : 1) })
    return { c, horiz: Math.abs(q.y - c.y) < 0.01, ...(d.w ? { w: d.w } : {}), ...(d.post ? { post: true } : {}) }
  }
  /** 변 위 문 자리: 모서리에서 문 반 폭 + 1″ 떨어진 곳 */
  const doorOn = (x0: number, y0: number, x1: number, y1: number, side: number): Door => {
    const m = DOOR / 2 + 1
    if (side < 2) {
      const x = x0 + m + rnd() * Math.max(0, x1 - x0 - 2 * m)
      return { c: { x, y: side === 0 ? y0 : y1 }, horiz: true }
    }
    const y = y0 + m + rnd() * Math.max(0, y1 - y0 - 2 * m)
    return { c: { x: side === 2 ? x0 : x1, y }, horiz: false }
  }
  const doorOnEdge = (e: Edge): Door => {
    const m = DOOR / 2 + 1
    const t = (e.horiz ? e.a.x : e.a.y) + m + rnd() * Math.max(0, e.len - 2 * m)
    return e.horiz ? { c: { x: t, y: e.a.y }, horiz: true } : { c: { x: e.a.x, y: t }, horiz: false }
  }
  const all: Terrain[] = []
  let n = 0
  const put = (ps: Piece[]) => ps.forEach((t) => all.push({ ...t, id: `lab${n++}` }))
  // 고지대 계단 자리: 다른 지형이 통로 3″을 지키게 보이지 않는 벽으로 넣어 두고, 끝에서 뺀다
  const putStairs = (ps: Piece[]) =>
    ps.forEach((t) => stairPolys({ ...t, id: '' }).forEach((poly) => all.push({ kind: 'wall', size: 2, poly, id: `stair${n++}` })))
  const twinOf = (t: Piece): Piece => ({ ...t, poly: t.poly.map(twinPt) })
  const plugRate = 0.5
  /** 문과 그 대칭 짝 문을 막는 금 간 벽 (짝은 꼴째로 옮겨 홈 자리까지 대칭) */
  const plugPair = (d: Door, out = 0): Piece[] => {
    // 스스로 대칭인 자리(판 가운데 선 위)의 문은 금 간 벽 꼴이 대칭이 아니라 막지 않는다
    if (same2(twinPt(d.c), d.c)) return []
    const p = plug(d, out)
    return [p, twinOf(p)]
  }

  // 외벽: 가장 긴 가로·세로 변에 문 하나씩, 다른 변(문이 들어가는 길이)은 40%로. 외벽 가까운 마커 앞에도 문. 대칭 짝 문도 낸다
  const longest = (hz: boolean) => outerEdges.filter((e) => e.horiz === hz).sort((a, b) => b.len - a.len)[0]
  const lh = longest(true)
  const lv = longest(false)
  // 짧은 변(9″ 미만)은 문을 내면 벽이 거의 안 남아 외벽으로 안 읽힌다
  let doors: Door[] = [lh, lv].filter((e) => e.len >= 7).map(doorOnEdge)
  if (lh.len >= 24 && rnd() < 0.6) doors.push(doorOnEdge(lh))
  for (const e of outerEdges) if (e !== lh && e !== lv && e.len >= 9 && rnd() < 0.4) doors.push(doorOnEdge(e))
  for (const m of markers)
    for (const e of outerEdges) {
      const u = e.horiz ? m.x : m.y
      const lo = (e.horiz ? e.a.x : e.a.y) + DOOR / 2 + 0.6
      const hi = (e.horiz ? e.b.x : e.b.y) - DOOR / 2 - 0.6
      if (u > lo && u < hi && Math.abs((e.horiz ? m.y : m.x) - (e.horiz ? e.a.y : e.a.x)) < 2.5) doors.push(e.horiz ? { c: { x: m.x, y: e.a.y }, horiz: true } : { c: { x: e.a.x, y: m.y }, horiz: false })
    }
  // 정문 (사용자 2026-12-21: 큼직한 정문 하나 둘): 긴 외벽 변 가운데에 넓은 문, 대칭 짝도. 근처 보통 문은 없앤다
  // 넓이 7.5″, 변이 짧으면 6″
  const GATES = [7.5, 6]
  // 대칭 축이 가운데를 지나는 변(짝이 자기 자신)이면 정문 하나로 끝난다. 마주 보는 두 정문은 외벽을 둘로 갈라 보이게 해서 더 긴 변에만
  const mid = (e: Edge) => ({ x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 })
  const selfOf = (e: Edge) => same2(twinPt(mid(e)), mid(e))
  // 정문 기둥도 점령 범위에 걸리지 않는 변만 (벽이 이미 걸친 마커는 따지지 않는다)
  const gateOk = (gw: number) => outerEdges.filter((e) => e.len >= gw + 2 * (T + OUT + 0.5) + (selfOf(e) ? 6 : 13) && markers.every((m) => polyDist(m, edgeRect(e)) < CTRL || gatePosts(e, e.horiz ? (e.a.x + e.b.x) / 2 : (e.a.y + e.b.y) / 2, gw, OUT).every((q) => polyDist(m, q) >= CTRL)))
  const GATE = GATES.find((gw) => gateOk(gw).length) ?? GATES[0]
  const gateEdges = gateOk(GATE)
  const maxLen = Math.max(...gateEdges.map((e) => e.len), 0)
  const gateFrom = gateEdges.filter((e) => e.len >= maxLen * 0.6)
  const selfE = gateEdges.filter(selfOf)
  const pool = selfE.length && (rnd() < 0.7 || vArea0 < 500) ? selfE : gateFrom
  const ge = pool.length ? pool[Math.floor(rnd() * pool.length)] : null
  const gates = ge ? uniqDoors([{ c: { x: (ge.a.x + ge.b.x) / 2, y: (ge.a.y + ge.b.y) / 2 }, horiz: ge.horiz, w: GATE }].flatMap((g) => [g, twinDoor(g)])) : []
  const nearGate = (d: Door) => gates.some((g) => g.horiz === d.horiz && Math.hypot(g.c.x - d.c.x, g.c.y - d.c.y) < GATE / 2 + DOOR / 2 + 1.5)
  // 문과 대칭 짝이 같은 변에서 겹치면 둘 사이 가운데(대칭 축 위) 문 하나로 (겹친 문은 벽에 큰 구멍을 낸다)
  const pairDoors = (d: Door): Door[] => {
    const td = twinDoor(d)
    const dd = Math.hypot(td.c.x - d.c.x, td.c.y - d.c.y)
    if (td.horiz === d.horiz && dd > 1e-6 && dd < DOOR + 1.5) return [{ c: { x: (d.c.x + td.c.x) / 2, y: (d.c.y + td.c.y) / 2 }, horiz: d.horiz }]
    return [d, td]
  }
  doors = uniqDoors(doors.flatMap(pairDoors)).filter((d) => !nearGate(d))
  doors = [...doors, ...gates]
  // 초소 (사용자 2026-12-21, 그림): 외벽 선에 걸친 큰 크기 3 고지대(7~8.5″ 정사각). 그 자리 외벽은 비우고(양옆 0.3″ 틈),
  // 안쪽·바깥쪽 면에 접근 지점 하나씩. 외벽 가까운 마커가 있으면 그 마커를 지붕에 얹는다 (가장자리에서 1.6″ 안쪽). 대칭 짝도
  const outposts: Piece[] = []
  const postDoors: Door[] = []
  // 마커를 얹는 고지대는 점령 범위(마커 둘레 3″)보다 크게: 마커가 가장자리에서 CTRL 안쪽 (사용자 2026-12-21)
  const ROOF = CTRL + 0.05
  // 바깥 띠(판 가장자리 15%)에는 벽을 두지 않지만, 마커를 얹은 고지대는 마커를 따라 판 가장자리 2″까지 나갈 수 있다
  const inBandOk = (poly: Pt[]) =>
    poly.every((p) => p.x > w * 0.15 && p.x < w * 0.85 && p.y > h * 0.15 && p.y < h * 0.85) ||
    (markers.some((q) => pointInPoly(q, poly)) && poly.every((p) => p.x >= 2 && p.x <= w - 2 && p.y >= 2 && p.y <= h - 2))
  const stairsOf = (poly: Pt[], acc: Pt[]) => stairPolys({ id: '', kind: 'building', size: 3, top: true, poly, access: acc })
  if (rnd() < 0.85) {
    const S = Math.max(8 + rnd() * 1.2, 2 * ROOF + 0.2)
    const mo = S / 2 - 1.5
    type Cand = { e: Edge; along: number; o: number }
    const cands2: Cand[] = []
    for (const e of outerEdges) {
      const line = e.horiz ? e.a.y : e.a.x
      const lo = (e.horiz ? e.a.x : e.a.y) + S / 2 + 1.5
      const hi = (e.horiz ? e.b.x : e.b.y) - S / 2 - 1.5
      if (hi < lo) continue
      for (const m of markers) {
        // 마커가 지붕 위에 오도록, 변 안쪽으로 당겨 맞춘다 (마커가 가장자리 1.6″ 안에 드는지는 fine에서 본다)
        const along = Math.max(lo, Math.min(hi, e.horiz ? m.x : m.y))
        // 마커가 벽 선에서 점령 범위만큼 떨어져 있어도 지붕 가운데에 오게: 벽 선에 0.3″만 걸쳐도 된다
        const o = Math.max(-(S / 2 - 0.3), Math.min(S / 2 - 0.3, (e.horiz ? m.y : m.x) - line))
        cands2.push({ e, along, o })
      }
    }
    // 마커 없는 자리도 몇 군데 (긴 변 위 무작위)
    const markerCands = cands2.length
    for (let k = 0; k < 24; k++) {
      const e = outerEdges[Math.floor(rnd() * outerEdges.length)]
      const lo = (e.horiz ? e.a.x : e.a.y) + S / 2 + 1.5
      const hi = (e.horiz ? e.b.x : e.b.y) - S / 2 - 1.5
      if (hi > lo) cands2.push({ e, along: lo + rnd() * (hi - lo), o: (rnd() * 2 - 1) * mo })
    }
    const placeOf = ({ e, along, o }: Cand) => {
      const line = e.horiz ? e.a.y : e.a.x
      const c = e.horiz ? P(along, line + o) : P(line + o, along)
      const poly = rect(c.x - S / 2, c.y - S / 2, S, S)
      const acc = e.horiz ? [P(along, c.y - S / 2), P(along, c.y + S / 2)] : [P(c.x - S / 2, along), P(c.x + S / 2, along)]
      const door: Door = { c: e.horiz ? P(along, line) : P(line, along), horiz: e.horiz, w: S + 0.6, post: true }
      return { poly, acc, door }
    }
    const fine = (e: Edge, along: number, poly: Pt[], acc: Pt[], skip: Pt[][] = []) =>
      along - S / 2 - 1.5 >= (e.horiz ? e.a.x : e.a.y) &&
      along + S / 2 + 1.5 <= (e.horiz ? e.b.x : e.b.y) &&
      inBandOk(poly) &&
      zonePolys.every((z) => polyGap(poly, z) > 2) &&
      markers.every((q) => (pointInPoly(q, poly) ? edgeDist(q, poly) >= ROOF : polyDist(q, poly) > MR + 0.4)) &&
      outerEdges.every((f) => f === e || polyGap(poly, edgeRect(f)) >= LANE) &&
      // 계단 자리도 통로 3″
      stairsOf(poly, acc).every((st) => outerEdges.every((f) => polyGap(st, edgeRect(f)) >= LANE || polyGap(st, edgeRect(f)) < 0.05) && zonePolys.every((z) => polyGap(st, z) > 1) && markers.every((q) => polyDist(q, st) > MR + 0.4) && skip.every((o) => polyGap(st, o) >= LANE)) &&
      gates.every((g) => !onEdge(g, e) || Math.abs((e.horiz ? g.c.x : g.c.y) - along) >= S / 2 + (g.w ?? DOOR) / 2 + T + OUT + POST + LANE) &&
      skip.every((o) => polyGap(poly, o) >= LANE)
    const order2 = cands2.map((c, i) => ({ c, k: (i < markerCands ? 0 : 1) + rnd() }))
    order2.sort((a, b) => a.k - b.k)
    for (const { c } of order2) {
      const { poly, acc, door } = placeOf(c)
      if (!fine(c.e, c.along, poly, acc)) continue
      const tw = poly.map(twinPt)
      const self = poly.every((p) => tw.some((q) => same2(p, q)))
      const td = twinDoor(door)
      const te = outerEdges.find((f) => onEdge(td, f))
      if (!self && (!te || !fine(te, td.horiz ? td.c.x : td.c.y, tw, acc.map(twinPt), [poly, ...stairsOf(poly, acc)]))) continue
      outposts.push({ kind: 'building', size: 3, top: true, poly, access: acc })
      postDoors.push(door)
      if (!self) {
        outposts.push({ kind: 'building', size: 3, top: true, poly: tw, access: acc.map(twinPt) })
        postDoors.push({ ...td, post: true })
      }
      break
    }
  }
  // 초소 자리 근처 보통 문은 없앤다
  const nearPost = (d: Door) => postDoors.some((g) => g.horiz === d.horiz && Math.hypot(g.c.x - d.c.x, g.c.y - d.c.y) < (g.w ?? DOOR) / 2 + DOOR / 2 + 1.5)
  doors = [...doors.filter((d) => !nearPost(d)), ...postDoors]
  put(polyRing(V, doors, OUT).filter((t) => okArea(t.poly)))
  put(outposts)
  // 외벽 초소 계단 앞 3″ 안의 외벽 조각은 걷어 낸다 (계단 앞은 통로)
  {
    const st = outposts.flatMap((q) => stairPolys({ ...q, id: '' }))
    for (let i = all.length - 1; i >= 0; i--) if (all[i].kind !== 'building' && st.some((z) => { const g = polyGap(z, all[i].poly); return g > 0.05 && g < LANE })) all.splice(i, 1)
  }
  putStairs(outposts)
  // 외벽 초소에 마커가 안 올라갔으면, 외벽 안쪽 마커(짝 포함)에 따로 선 초소. 크기는 외벽 초소와 비슷하게, 접근 지점은 마주 보는 두 변 가운데
  if (!outposts.some((o) => markers.some((m) => pointInPoly(m, o.poly))) && rnd() < 0.85) {
    const order = markers.map((m, i) => ({ m, k: rnd(), i })).sort((a, b) => a.k - b.k)
    const used = new Set<number>()
    let posts = 0
    for (const { m, i } of order) {
      if (posts >= 2 || used.has(i)) continue
      const tm = twinPt(m)
      const j = markers.findIndex((q) => same2(q, tm))
      const selfTwin = j === i
      if (j < 0 || posts + (selfTwin ? 1 : 2) > 2) continue
      for (let k = 0; k < 6; k++) {
        // 점령 범위보다 크게 (마커가 가운데, 가장자리에서 ROOF 안쪽)
        const S = 2 * ROOF + 0.1 + rnd() * 0.8
        const poly = rect(m.x - S / 2, m.y - S / 2, S, S)
        // 외벽·문 막이 벽은 고지대가 밀어낸다 (사용자 그림: 초소가 그 자리 벽을 대신한다). 다른 고지대·계단은 안 된다
        const soft = (o: Terrain) => (o.kind === 'wall' || o.kind === 'grass') && !o.id.startsWith('stair')
        const ok = (ps: Pt[], acc: Pt[], skip: Pt[][] = []) =>
          inBandOk(ps) &&
          zonePolys.every((z) => polyGap(ps, z) > 2) &&
          markers.every((q) => (pointInPoly(q, ps) ? edgeDist(q, ps) >= ROOF : polyDist(q, ps) > MR + 0.4)) &&
          all.every((o) => soft(o) || polyGap(ps, o.poly) >= LANE) &&
          skip.every((o) => polyGap(ps, o) >= LANE) &&
          // 계단 자리도 통로 3″
          stairsOf(ps, acc).every((st) => zonePolys.every((z) => polyGap(st, z) > 1) && markers.every((q) => polyDist(q, st) > MR + 0.4) && all.every((o) => soft(o) || polyGap(st, o.poly) >= LANE) && skip.every((o) => polyGap(st, o) >= LANE))
        const tw = poly.map(twinPt)
        // 접근 지점: 마주 보는 두 변 가운데. 더 트인 축부터
        const room = (p: Pt) => {
          const q = P(p.x + (p.x - m.x) * 0.4, p.y + (p.y - m.y) * 0.4)
          return Math.min(99, ...all.map((o) => polyDist(q, o.poly)))
        }
        const ns = [P(m.x, m.y - S / 2), P(m.x, m.y + S / 2)]
        const we = [P(m.x - S / 2, m.y), P(m.x + S / 2, m.y)]
        // 두 쪽이 안 되면 가장 트인 한 쪽만 (공식 고지대도 접근 지점 하나)
        const singles = [...ns, ...we].sort((p, q) => room(q) - room(p)).map((p) => [p])
        // 이웃한 두 변 (대각선 대칭 판에서 스스로 대칭인 초소는 이 짝이어야 양쪽 진영에 같다)
        const adj = [[ns[0], we[0]], [ns[0], we[1]], [ns[1], we[0]], [ns[1], we[1]]].sort((a, b) => Math.min(...b.map(room)) - Math.min(...a.map(room)))
        // 스스로 대칭인 초소: 접근 지점도 대칭으로 제자리에 와야 한다 (아니면 계단이 한쪽 진영 쪽으로만 난다, 2026-12-22 유불리 측정)
        const symAcc = (a: Pt[]) => !selfTwin || a.every((p) => a.some((q) => same2(twinPt(p), q)))
        const accs = [...(Math.min(...ns.map(room)) >= Math.min(...we.map(room)) ? [ns, we] : [we, ns]), ...adj, ...singles].filter(symAcc)
        const acc = accs.find((a) => ok(poly, a) && (selfTwin || ok(tw, a.map(twinPt), [poly, ...stairsOf(poly, a)])))
        if (!acc) continue
        const pc: Piece = { kind: 'building', size: 3, top: true, poly, access: acc }
        const pcs = selfTwin ? [pc] : [pc, { ...pc, poly: tw, access: acc.map(twinPt) }]
        const zone = pcs.flatMap((q) => [q.poly, ...stairsOf(q.poly, q.access ?? [])])
        const near = (ps: Pt[]) => zone.some((z) => polyGap(ps, z) < LANE)
        // 벽을 너무 많이 밀어내면 외벽이 무너진 것처럼 보인다: 벽 조각의 1/3까지만
        const walls = all.filter(soft)
        if (walls.filter((o) => near(o.poly)).length > walls.length / 3) continue
        for (let i = all.length - 1; i >= 0; i--) if (soft(all[i]) && near(all[i].poly)) all.splice(i, 1)
        doors = doors.filter((d) => !near(rect(d.c.x - 0.1, d.c.y - 0.1, 0.2, 0.2)))
        put(pcs)
        putStairs(pcs)
        used.add(i)
        used.add(j)
        posts += selfTwin ? 1 : 2
        break
      }
    }
  }
  const plugged = new Set<string>()
  const pluggedDoors = new Set<string>()
  const pk = (d: Door) => `${Math.round(d.c.x * 4)},${Math.round(d.c.y * 4)}`
  for (const d of doors) {
    if (plugged.has(pk(d))) continue
    const td = twinDoor(d)
    plugged.add(pk(d))
    plugged.add(pk(td))
    if (d.w || rnd() >= plugRate || crowded(d, doors)) continue
    const ps = plugPair(d, OUT)
    if (ps.length && ps.every((t) => okArea(t.poly))) {
      put(ps)
      pluggedDoors.add(pk(d))
      pluggedDoors.add(pk(td))
    }
  }

  // 방·건물: 외벽 안에 대칭 짝으로. 가끔 판 가운데에 스스로 대칭인 방 하나
  const fitsAll = (ps: Piece[], skip: Piece[] = []) =>
    ps.every((t) => okArea(t.poly) && all.every((o) => polyGap(t.poly, o.poly) >= LANE) && skip.every((o) => polyGap(t.poly, o.poly) >= LANE))
  const roomPieces = (x0: number, y0: number, x1: number, y1: number, ds: Door[], spur: boolean): Piece[] => {
    const ps = ring(x0, y0, x1, y1, ds)
    for (const d of ds) if (rnd() < 0.45) ps.push(plug(d))
    if (spur) {
      // 방에서 바깥으로 뻗은 짧은 벽: 문이 없는 변 가운데에서
      const sides = [0, 1, 2, 3].filter((sd) => !ds.some((d) => (sd < 2 ? d.horiz && Math.abs(d.c.y - (sd === 0 ? y0 : y1)) < 0.1 : !d.horiz && Math.abs(d.c.x - (sd === 2 ? x0 : x1)) < 0.1)))
      if (sides.length) {
        const sd = sides[Math.floor(rnd() * sides.length)]
        const L = 2 + rnd() * 1.5
        const mx = (x0 + x1) / 2
        const my = (y0 + y1) / 2
        const sp: Piece = {
          kind: 'wall',
          size: 2,
          poly: sd === 0 ? rect(mx - T / 2, y0 - T / 2 - L, T, L) : sd === 1 ? rect(mx - T / 2, y1 + T / 2, T, L) : sd === 2 ? rect(x0 - T / 2 - L, my - T / 2, L, T) : rect(x1 + T / 2, my - T / 2, L, T),
        }
        // 같은 방의 다른 조각(문을 막은 금 간 벽 등)과도 통로 3″
        if (ps.every((o) => { const g = polyGap(o.poly, sp.poly); return g < 0.05 || g >= LANE })) ps.push(sp)
      }
    }
    return ps
  }
  const vArea = polyArea(V)
  const area = vArea / (31 * 22)
  // 작은 판은 짝 방이 잘 안 들어가니 가운데 방을 자주 둔다
  if (rnd() < (area < 0.7 ? 0.85 : 0.45)) {
    const s0 = 6 + rnd() * 2.5
    const rw = square ? s0 : s0 + rnd() * 2
    const rh = s0
    const x0 = w / 2 - rw / 2
    const y0 = h / 2 - rh / 2
    const d0 = doorOn(x0, y0, x0 + rw, y0 + rh, Math.floor(rnd() * 4))
    const ds = uniqDoors([d0, twinDoor(d0)])
    const ps = ring(x0, y0, x0 + rw, y0 + rh, ds)
    if (rnd() < 0.4 && !crowded(d0, ds)) ps.push(...plugPair(d0))
    if (inRect(x0, y0, x0 + rw, y0 + rh) && fitsAll(ps)) put(ps)
  }
  const wantRooms = Math.max(1, Math.round((1.5 + rnd() * 1.5) * area))
  // 방이 하나도 안 들어가면 작은 방으로 다시
  let rooms = 0
  /** 외벽에 붙은 방: 외벽 한 변을 같이 쓴다 (맞닿거나 3″ 이상 떨어지거나) */
  const fitsTouch = (ps: Piece[], skip: Piece[] = []) =>
    // 맞닿아도 되는 건 벽끼리뿐 (문을 막은 금 간 벽에 방 벽이 붙으면 문이 막힌 채로 굳는다)
    ps.every((t) => okArea(t.poly) && [...all, ...skip].every((o) => { const g = polyGap(t.poly, o.poly); return (g < 0.05 && o.kind === 'wall' && t.kind === 'wall') || g >= LANE }))
  const annex = (): Piece[] | null => {
    const L = 6 + rnd() * 4
    const D = 6 + rnd() * 2.5
    const m = T + LANE
    const es = outerEdges.filter((e) => e.len >= L + 2 * m)
    if (!es.length) return null
    const e = es[Math.floor(rnd() * es.length)]
    // 외벽 한 변을 같이 쓰고 안쪽(바깥 방향의 반대)으로 D만큼
    const u0 = (e.horiz ? e.a.x : e.a.y) + m + rnd() * (e.len - 2 * m - L)
    const line = e.horiz ? e.a.y : e.a.x
    const [v0, v1] = e.s < 0 ? [line, line + D] : [line - D, line]
    const [x0, y0, x1, y1] = e.horiz ? [u0, v0, u0 + L, v1] : [v0, u0, v1, u0 + L]
    if (!inRect(x0, y0, x1, y1)) return null
    // 정문을 가리지 않게
    if (gates.some((g) => onEdge(g, e) && (e.horiz ? g.c.x : g.c.y) + GATE / 2 + 2 > u0 && (e.horiz ? g.c.x : g.c.y) - GATE / 2 - 2 < u0 + L)) return null
    // 문은 외벽 맞은편 변에만 (옆 변 문은 외벽 문과 비스듬히 좁은 틈을 만든다)
    const ds = [doorOn(x0, y0, x1, y1, e.horiz ? (e.s < 0 ? 1 : 0) : e.s < 0 ? 3 : 2)]
    const onLine = (t: Piece) => t.poly.every((p) => Math.abs((e.horiz ? p.y : p.x) - line) <= T / 2 + 1e-6)
    const ps = ring(x0, y0, x1, y1, ds).filter((t) => !onLine(t))
    if (rnd() < 0.45) ps.push(plug(ds[0]))
    return ps
  }
  for (let tries = 0; tries < 240 && rooms < wantRooms; tries++) {
    if (rnd() < 0.5) {
      const ps = annex()
      if (!ps) continue
      const tw = ps.map(twinOf)
      if (!fitsTouch(ps) || !fitsTouch(tw, ps)) continue
      put(ps)
      put(tw)
      rooms++
      continue
    }
    const shrink = tries > 80 ? 0.75 : 1
    // 문(3.6″)이 모서리에서 1″ 떨어지려면 변이 6″ 이상
    const rw = Math.max(6, (6 + rnd() * 4.5) * shrink)
    const rh = Math.max(6, (6 + rnd() * 3) * shrink)
    const m = T + LANE
    const cx = X0 + m + rw / 2 + rnd() * Math.max(0, cw - 2 * m - rw)
    const cy = Y0 + m + rh / 2 + rnd() * Math.max(0, ch - 2 * m - rh)
    const x0 = cx - rw / 2
    const y0 = cy - rh / 2
    const ds: Door[] = [doorOn(x0, y0, x0 + rw, y0 + rh, Math.floor(rnd() * 4))]
    if (rnd() < 0.5) {
      const d2 = doorOn(x0, y0, x0 + rw, y0 + rh, Math.floor(rnd() * 4))
      if (!crowded(d2, ds)) ds.push(d2)
    }
    // 파인 자리(외벽 바깥)에 들어가지 않게
    if (!inRect(x0, y0, x0 + rw, y0 + rh)) continue
    const ps = roomPieces(x0, y0, x0 + rw, y0 + rh, uniqDoors(ds), rnd() < 0.45)
    const tw = ps.map(twinOf)
    if (!fitsAll(ps) || !fitsAll(tw, ps)) continue
    put(ps)
    put(tw)
    rooms++
  }

  // 바깥 엄폐 벽 (사용자 2026-12-21, 그림): 판 가장자리에서 짧게(5~8″) 곧게 뻗는 외벽 두께(T+OUT) 벽. 상하좌우 한 줄씩 (대칭 짝과 함께).
  // 한쪽이 막혀 그 옆을 따라 안전하게 들어갈 수 있다. 가장자리 쪽 끝은 판 끝에 붙이되 배치 구역(2″)이 막으면 그만큼 물린다.
  // 다른 지형과 통로 3″, 점령 범위에 걸치는 자리는 쓰지 않는다. 자리가 없으면 그쪽은 건너뛴다
  const covers: Pt[][] = []
  {
    const TT = T + OUT
    const spur = (dir: number, at: number, from: number, to: number): Pt[] =>
      dir < 2 ? rect(Math.min(from, to), at - TT / 2, Math.abs(to - from), TT) : rect(at - TT / 2, Math.min(from, to), TT, Math.abs(to - from))
    const clear = (poly: Pt[], skip: Pt[][] = []) =>
      markers.every((m) => polyDist(m, poly) >= CTRL) &&
      zonePolys.every((z) => polyGap(poly, z) > 2) &&
      all.every((o) => polyGap(poly, o.poly) >= LANE) &&
      skip.every((o) => polyGap(poly, o) >= LANE)
    const sideOf = (poly: Pt[]) => {
      const xs = poly.map((p) => p.x)
      const ys = poly.map((p) => p.y)
      const ds = [Math.min(...xs), w - Math.max(...xs), Math.min(...ys), h - Math.max(...ys)]
      return ds.indexOf(Math.min(...ds))
    }
    for (const dir of [0, 1, 2, 3]) {
      if (covers.some((c) => sideOf(c) === dir)) continue
      const edge = [0, w, 0, h][dir]
      const sg = dir % 2 === 0 ? 1 : -1
      const span = dir < 2 ? h : w
      let done = false
      for (let k = 0; k < 60 && !done; k++) {
        const at = span / 2 + (rnd() - 0.5) * span * (k < 1 ? 0 : 0.6)
        const L = 5 + rnd() * 3
        // 판 끝에서 시작하고, 배치 구역에 막히면 0.5″씩 안으로 (끝까지 못 붙으면 판 끝에서 4″까지만)
        for (let from = edge; Math.abs(from - edge) <= 4 && !done; from += sg * 0.5) {
          const poly = spur(dir, at, from, from + sg * L)
          if (!clear(poly)) continue
          const tw = poly.map(twinPt)
          const self = poly.every((p) => tw.some((q) => same2(p, q)))
          if (!self && !clear(tw, [poly])) continue
          const ps: Piece[] = [{ kind: 'wall', size: 2, poly }]
          if (!self) ps.push({ kind: 'wall', size: 2, poly: tw })
          put(ps)
          covers.push(...ps.map((p) => p.poly))
          done = true
        }
      }
    }
  }

  // 잔해 (크기 1, 사용자 2026-12-20): 외벽 안과 바깥 모두에 고르게. 이미 놓인 잔해에서 가장 먼 자리를 골라(최선 후보) 몰리지 않게 한다.
  // 크기 1이라 지나갈 수 있으니 벽·다른 지형과 1.5″만 띄운다 (벽 사이 통로 3″은 그대로)
  const fitsDebris = (ps: Piece[], skip: Piece[] = []) =>
    ps.every((t) => okArea(t.poly) && [...all, ...skip].every((o) => polyGap(t.poly, o.poly) >= 1.5))
  const debris: Pt[] = []
  const inside = (p: Pt) => pointInPoly(p, V)
  const scatter = (want: number, pick: () => Pt) => {
    for (let placed = 0, tries = 0; placed < want && tries < 40; tries++) {
      let best: { c: Piece; tc: Piece; d: number } | null = null
      for (let k = 0; k < 24; k++) {
        const p = pick()
        const len = 1.6 + rnd() * 0.8
        const ang = rnd() * Math.PI
        const base = wallShard(rnd, len, T)
        const poly = base.map((q) => ({ x: p.x + q.x * Math.cos(ang) - q.y * Math.sin(ang), y: p.y + q.x * Math.sin(ang) + q.y * Math.cos(ang) }))
        const c: Piece = { kind: 'rock', size: 1, poly, look: 'debris' }
        const tc = twinOf(c)
        if (!fitsDebris([c]) || !fitsDebris([tc], [c])) continue
        const d = Math.min(99, ...debris.map((o) => Math.hypot(o.x - p.x, o.y - p.y)))
        if (!best || d > best.d) best = { c, tc, d }
      }
      if (!best) continue
      put([best.c, best.tc])
      debris.push(best.c.poly[0], best.tc.poly[0])
      placed++
    }
  }
  const outArea = (w * h - vArea) / (31 * 22)
  scatter(Math.max(2, Math.round((2.5 + rnd()) * area)), () => {
    for (;;) {
      const p = { x: X0 + 1 + rnd() * (cw - 2), y: Y0 + 1 + rnd() * (ch - 2) }
      if (inside(p)) return p
    }
  })
  scatter(Math.max(2, Math.round((1.4 + rnd() * 0.8) * outArea)), () => {
    for (;;) {
      const p = { x: 1 + rnd() * (w - 2), y: 3 + rnd() * (h - 6) }
      if (!inside(p)) return p
    }
  })
  // 옆 벽이 빠져 홀로 남은 작은 조각(모서리 기둥 등)은 치운다. 작은 조각끼리 이어져 있으면 덩어리로 보고,
  // 덩어리가 큰 벽에 붙어 있거나 문을 막은 금 간 벽 곁(0.65″ 안)이면 남긴다 (치우면 금 간 벽 사이가 좁은 틈이 된다)
  const tiny = (t: Terrain) => t.kind === 'wall' && polyArea(t.poly) < 0.65
  const keep = new Set<Terrain>(all.filter((t) => !tiny(t)))
  for (let changed = true; changed; ) {
    changed = false
    for (const t of all)
      if (!keep.has(t) && all.some((o) => o !== t && (keep.has(o) || o.kind === 'grass') && polyGap(t.poly, o.poly) < (o.kind === 'grass' ? 0.65 : 0.05))) {
        keep.add(t)
        changed = true
      }
  }
  const out = all.filter((t) => keep.has(t) && !t.id.startsWith('stair'))

  // 금 간 벽 늘리기 (사용자 2026-12-20): 벽 조각 일부를 같은 자리·같은 두께의 금 간 벽으로 바꾼다.
  // 몸으로 밀고 들어가면(부쉬 규칙) 부서져 길이 넓어진다. 자리가 줄기만 하니 통로 3″은 그대로
  const kOf = (ps: Pt[]) => ps.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).sort().join(' ')
  const box2 = (t: Terrain) => {
    const xs = t.poly.map((p) => p.x)
    const ys = t.poly.map((p) => p.y)
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
  }
  const chunkLen = (t: Terrain) => {
    if (t.kind !== 'wall' || t.poly.length !== 4) return 0
    const b = box2(t)
    return Math.min(b.x1 - b.x0, b.y1 - b.y0) <= T + 1e-6 ? Math.max(b.x1 - b.x0, b.y1 - b.y0) : 0
  }
  const toCracked = (t: Terrain, sym = false): Terrain => {
    const b = box2(t)
    const horiz = b.x1 - b.x0 >= b.y1 - b.y0
    const c = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }
    const base = crackedWall(chunkLen(t) - 0.3, T, sym)
    const poly = base.map((p) => (horiz ? { x: c.x + p.x, y: c.y + p.y } : { x: c.x - p.y, y: c.y + p.x }))
    return { id: t.id, kind: 'grass', size: 2, poly, look: 'cracked' }
  }
  const cracked = new Set<string>()
  /** 다른 방향 벽이 옆구리에 붙은 조각(T자로 맞닿은 곳)은 바꾸지 않는다 */
  const sideTouched = (t: Terrain) => {
    const b = box2(t)
    const horiz = b.x1 - b.x0 >= b.y1 - b.y0
    const line = horiz ? (b.y0 + b.y1) / 2 : (b.x0 + b.x1) / 2
    // 조각 끝(모서리)에서 맞닿는 건 괜찮다: 금 간 벽은 양 끝이 조금 줄어 떨어진다
    const u0 = (horiz ? b.x0 : b.y0) + 0.3
    const u1 = (horiz ? b.x1 : b.y1) - 0.3
    return out.some((o) => {
      if (o === t || polyGap(o.poly, t.poly) >= 0.05) return false
      const ob = box2(o)
      if (Math.abs((horiz ? (ob.y0 + ob.y1) / 2 : (ob.x0 + ob.x1) / 2) - line) <= 0.01) return false
      const v0 = horiz ? ob.x0 : ob.y0
      const v1 = horiz ? ob.x1 : ob.y1
      return v1 > u0 && v0 < u1
    })
  }
  // 바깥 엄폐물은 금 간 벽으로 바꾸지 않는다
  const coverKeys = new Set(covers.map(kOf))
  const crackPair = (t: Terrain): boolean => {
    if (sideTouched(t) || coverKeys.has(kOf(t.poly))) return false
    const k = kOf(t.poly)
    const tk = kOf(t.poly.map(twinPt))
    const i = out.indexOf(t)
    const j = out.findIndex((o) => kOf(o.poly) === tk)
    if (i < 0 || j < 0 || cracked.has(k)) return false
    if (i === j) {
      // 대칭 축 위의 조각은 스스로가 짝: 가운데 홈 꼴로
      out[i] = toCracked(t, true)
      cracked.add(k)
      return true
    }
    const c = toCracked(t)
    out[i] = c
    out[j] = { ...c, id: out[j].id, poly: c.poly.map(twinPt) }
    cracked.add(k)
    cracked.add(tk)
    return true
  }
  // 열린 문(트인 자리) 바로 옆 벽 조각: 대칭 짝으로 하나 이상 (부수면 문이 넓어진다).
  // 조각 끝 바로 너머가 비어 있으면 트인 자리 옆이다 (문을 막은 금 간 벽이 있으면 비어 있지 않다)
  const openEnd = (t: Terrain) => {
    const b = box2(t)
    const horiz = b.x1 - b.x0 >= b.y1 - b.y0
    const c = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }
    const half = chunkLen(t) / 2 + 0.6
    const probes = horiz ? [{ x: c.x - half, y: c.y }, { x: c.x + half, y: c.y }] : [{ x: c.x, y: c.y - half }, { x: c.x, y: c.y + half }]
    return probes.some((p) => out.every((o) => o === t || polyDist(p, o.poly) > 0.5))
  }
  const nextToDoor = out.filter((t) => chunkLen(t) >= 2 && openEnd(t))
  let first = true
  for (let k = nextToDoor.length; k > 0; k--) {
    const t = nextToDoor.splice(Math.floor(rnd() * k), 1)[0]
    if ((first || rnd() < 0.3) && crackPair(t)) first = false
  }
  // 그 밖의 벽 조각도 조금
  for (const t of [...out]) if (chunkLen(t) >= 2.5 && rnd() < 0.12) crackPair(t)
  return out
}
const polyArea = (ps: Pt[]) => Math.abs(ps.reduce((a, p, i) => a + p.x * ps[(i + 1) % ps.length].y - ps[(i + 1) % ps.length].x * p.y, 0)) / 2
const same2 = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < 0.05

/** 한쪽 진입 경계에서 반대쪽까지 막힘 없는 폭 6″ 세로 통로 수 (크기 2 이상 지형이 시야를 막는다) */
/**
 * 판을 위·아래 반으로 가르는 벽 (정유 기지). 판 가운데 마커(5번) 자리를 비우고, 양쪽에 대칭으로 샛길 하나씩 더 뚫는다.
 * 일직선이거나 └┐처럼 한 번 꺾여 내려앉는다. 점대칭이고, 긴 벽은 7″ 안팎 조각으로 나눈다 (FAQ: 긴 벽은 여러 지형)
 */
function dividerWall(board: { w: number; h: number }, markers: Pt[], rnd: () => number, twinPt: (p: Pt) => Pt): Pt[][] {
  const { w, h } = board
  const T = 1
  // 가운데는 판 한가운데: 가운데에서 비낀 마커를 중심으로 돌리면 양쪽 지형이 달라진다 (2026-12-22 유불리 측정에서 빨강 유리)
  const c = { x: w / 2, y: h / 2 }
  // 통로: 마커 중심에서 벽 끝까지 3.5″ (폭 7″)
  const g = 3.5
  const cut = (a: number, b: number) => {
    const n = Math.max(1, Math.ceil((b - a) / 7))
    return Array.from({ length: n }, (_, i) => [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n] as const)
  }
  const hseg = (xa: number, xb: number, y: number) => cut(xa, xb).map(([a, b]) => rect(a, y - T / 2, b - a, T))
  const vseg = (x: number, ya: number, yb: number) => cut(Math.min(ya, yb), Math.max(ya, yb)).map(([a, b]) => rect(x - T / 2, a, T, b - a))
  /** 가로 벽에 폭 6″ 샛길을 하나 뚫는다 (사용자 요청 2026-12-18: 가운데만으로는 갑갑하다). 양 끝에 벽이 2″ 이상 남게 */
  const hHole = (xa: number, xb: number, y: number) => {
    const lo = xa + 2 + 3
    const hi = xb - 2 - 3
    if (hi < lo) return null
    const hx = lo + rnd() * (hi - lo)
    return [...hseg(xa, hx - 3, y), ...hseg(hx + 3, xb, y)]
  }
  const twin = (poly: Pt[]) => poly.map(twinPt)
  const clear = (ps: Pt[][]) => ps.every((poly) => markers.every((m) => m === c || polyDist(m, poly) > 3))
  for (let k = 0; k < 12 && rnd() < 0.65; k++) {
    // └┐ (바깥쪽 가로 벽에 샛길): 왼쪽 벽이 s만큼 내려가(또는 올라가) 있다가 x1에서 꺾여 가운데 높이로
    // 두 가로 벽 사이도 통로 3″ 이상 (벽 두께 1″ → 간격 4″ 이상)
    const s = (rnd() < 0.5 ? 1 : -1) * (4 + rnd() * 1.5)
    const x1 = c.x - g - (5 + rnd() * 7)
    if (x1 < 4) continue
    const outer = hHole(0, x1 + T / 2, c.y + s)
    if (!outer) continue
    const left = [...outer, ...vseg(x1, c.y + s, c.y), ...hseg(x1 - T / 2, c.x - g, c.y)]
    const all = [...left, ...left.map(twin)]
    if (clear(all)) return all
  }
  const left = hHole(0, c.x - g, c.y) ?? hseg(0, c.x - g, c.y)
  return [...left, ...left.map(twin)]
}

export function firingLanes(board: { w: number; h: number }, ts: Terrain[]): number {
  const spans = ts
    .filter((t) => t.size >= 2)
    .map((t) => [Math.min(...t.poly.map((p) => p.x)), Math.max(...t.poly.map((p) => p.x))] as const)
  let lanes = 0
  let x = 0
  while (x + 6 <= board.w) {
    const hit = spans.filter(([a, b]) => a < x + 6 && b > x)
    if (!hit.length) {
      lanes++
      x += 6
    } else x = Math.max(...hit.map(([, b]) => b))
  }
  return lanes
}

/** 두 다각형 사이 가장 가까운 거리 (겹치면 0) */
export function polyGap(a: Pt[], b: Pt[]): number {
  if (a.some((p) => pointInPoly(p, b)) || b.some((p) => pointInPoly(p, a))) return 0
  let d = Infinity
  for (let i = 0, j = a.length - 1; i < a.length; j = i++)
    for (let k = 0, l = b.length - 1; k < b.length; l = k++) d = Math.min(d, segSegDist(a[j], a[i], b[l], b[k]))
  return d
}
/** 두 다각형에서 서로 가장 가까운 두 점 (꼭짓점 ↔ 변) */
function closestPair(a: Pt[], b: Pt[]): { p: Pt; q: Pt; d: number } {
  const onPoly = (p: Pt, poly: Pt[]): Pt => {
    let best = poly[0]
    let bd = Infinity
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const s = poly[j]
      const e = poly[i]
      const dx = e.x - s.x
      const dy = e.y - s.y
      const L = dx * dx + dy * dy
      const t = L ? Math.max(0, Math.min(1, ((p.x - s.x) * dx + (p.y - s.y) * dy) / L)) : 0
      const c = { x: s.x + dx * t, y: s.y + dy * t }
      const d = Math.hypot(c.x - p.x, c.y - p.y)
      if (d < bd) {
        bd = d
        best = c
      }
    }
    return best
  }
  let out = { p: a[0], q: b[0], d: Infinity }
  for (const p of a) {
    const q = onPoly(p, b)
    const d = Math.hypot(q.x - p.x, q.y - p.y)
    if (d < out.d) out = { p, q, d }
  }
  for (const q of b) {
    const p = onPoly(q, a)
    const d = Math.hypot(q.x - p.x, q.y - p.y)
    if (d < out.d) out = { p, q, d }
  }
  return out
}

function layTerrain(board: { w: number; h: number }, markers: Pt[], seed: number, theme: TerrainTheme, allowed?: TerrainSym[], zones?: ZoneHint[]): { terrain: Terrain[]; roads: Pt[][] } {
  const { w, h } = board
  let st = seed >>> 0
  const rnd = () => ((st = (st * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  const shuffle = <T,>(xs: T[]): T[] => {
    const a = [...xs]
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
  }
  // 대칭: 점대칭(180° 회전) 또는 가로 가운데 선 대칭
  // 도로가 있는 판은 점대칭 (도로가 판 가운데를 지난다)
  // 배치 구역을 알면 그 구역끼리 맞바꾸는 대칭 중에서 고른다 (도로 판은 되도록 점대칭)
  // 큰 고지대 (가운데 조합·옆 가장자리): 마커는 지붕 위(테두리에서 1.6″ 넘게 안쪽)에 오거나 2″ 넘게 떨어져야 한다
  const markersOk = (poly: Pt[]) => markers.every((m) => (pointInPoly(m, poly) ? edgeDist(m, poly) >= 1.6 : polyDist(m, poly) > 1.9))
  const rampsOk = (t: Terrain) => (t.ramps ?? []).every((r) => markers.every((m) => polyDist(m, r) > 1.2))
  // 판 가운데 큰 고지대는 점대칭 꼴이라 점대칭 판에서만 놓인다: 그 판을 고르면 대칭도 점대칭으로
  const centerTry = !(w * h < 800) && theme.templates.some((t) => t.center) && rnd() < (theme.centerHigh ?? 0) && (!allowed?.length || allowed.includes('rot'))
  // 뒤집지 않는 실제 고지대 조각(chiral)이 있는 테마는 되도록 점대칭 판으로 (선대칭이면 짝이 뒤집힌다)
  const chiralTheme = theme.templates.some((t) => t.chiral) && (!allowed?.length || allowed.includes('rot'))
  // 가운데 벽 테마(정유 기지)도 점대칭: 벽과 나머지 지형이 같은 대칭이어야 양쪽이 같다
  const sym: TerrainSym = centerTry || chiralTheme || (theme.divide && (!allowed?.length || allowed.includes('rot')))
    ? 'rot'
    : allowed?.length
    ? theme.roads && allowed.includes('rot')
      ? 'rot'
      : allowed[Math.floor(rnd() * allowed.length)]
    : !theme.roads && rnd() < 0.4
      ? 'mirrorY'
      : 'rot'
  const twinPt = (p: Pt): Pt => SYM[sym](p, w, h)
  const same = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < 0.05
  if (theme.lab) return { terrain: labCompound(board, markers, rnd, twinPt, zones), roads: [] }
  const all: Terrain[] = []
  if (theme.divide) dividerWall(board, markers, rnd, twinPt).forEach((poly, i) => all.push({ id: `dw${i}`, kind: 'wall', size: 2, poly }))
  const GAP = 3
  const small = w * h < 800
  // 진입 경계 앞은 비운다. 작은 연습 판은 가운데 띠가 좁아 4″만
  // 코프룰루 폐허(도로 테마)는 지형을 빽빽하게: 진입 경계 앞 3″만 비운다
  const EDGE = theme.roads ? 3 : small ? 4 : 6
  const roadLines = theme.roads ? layRoads(board, rnd) : []
  const roads = roadLines.map((r) => roadPoly(r, board)).filter((p) => p.length >= 3)
  // 건물은 도로와 나란히 서는 일이 많다
  const roadAngles = roadLines.map((r) => Math.atan2(r.b.y - r.a.y, r.b.x - r.a.x))
  const onRoad = (poly: Pt[]) => roads.some((r) => polyGap(poly, r) < 0.3)
  /** 판 옆 가장자리에 딱 붙여 놓는 중 (sideHigh) */
  let hugSide = false
  const fits = (poly: Pt[], skip: Pt[] = [], against: Terrain[] = all) =>
    poly.every((p) => p.x >= (hugSide ? -1e-6 : GAP) && p.x <= w - (hugSide ? -1e-6 : GAP) && p.y >= EDGE && p.y <= h - EDGE) &&
    markers.every((m) => skip.some((s) => same(s, m)) || polyDist(m, poly) > 3) &&
    !onRoad(poly) &&
    against.every((t) => [t.poly, ...(t.ramps ?? [])].every((tp) => tp.every((p) => polyDist(p, poly) > GAP) && poly.every((p) => polyDist(p, tp) > GAP) && polyGap(poly, tp) >= GAP))
  // 정규전(54×36) 대비 넓이 비율로 쌍(대칭 두 개) 수를 정한다
  const k = (w * h) / 1944
  const pairs = ([a, b]: [number, number], min: number) => Math.max(min, Math.round((a + rnd() * (b - a)) * k))
  const want: Template['tier'][] = [
    ...Array<Template['tier']>(pairs(theme.high, 1)).fill('high'),
    ...Array<Template['tier']>(pairs(theme.block, 1)).fill('block'),
    ...Array<Template['tier']>(pairs(theme.low, 1)).fill('low'),
  ]
  const of = (tier: Template['tier']) => theme.templates.filter((t) => t.tier === tier && !t.center && !t.side && !(small && t.big))
  // 같은 틀이 겹치지 않게 차례로 꺼낸다. 개활지 틀(open)이 있는 테마는 건물을 먼저 놓고 남은 탁 트인 곳에 벽을 놓는다
  const decks: Record<string, Template[]> = {}
  const draw = (tier: Template['tier'], open?: boolean) => {
    const key = `${tier}${open ?? ''}`
    if (!decks[key]?.length) {
      const pool = of(tier).filter((t) => open === undefined || !!t.open === open)
      decks[key] = shuffle(pool.length ? pool : of(tier))
    }
    return decks[key].pop()!
  }
  let n = 0
  /** 틀 하나를 (cx, cy)에 각도·뒤집기를 주어 놓고 대칭 짝도 놓는다. 짝이 자기 자신과 같으면(판 가운데) 하나만 */
  const tryPlace = (tpl: Template, ang: number, flip: boolean, cx: number, cy: number, skip: Pt[] = [], inside?: Pt): boolean => {
    // 고지대는 뒤집지 않는다 (사용자 2026-12-21). 좌우가 다른 실제 조각은 선대칭 판에 놓지 않는다
    if (tpl.tier === 'high') flip = false
    if (tpl.chiral && sym !== 'rot') return false
    const c = Math.cos(ang)
    const sn = Math.sin(ang)
    const tf = (p: Pt): Pt => {
      const x = flip ? -p.x : p.x
      return { x: cx + x * c - p.y * sn, y: cy + x * sn + p.y * c }
    }
    const pieces = tpl.make(rnd).map((pc) => ({
      ...pc,
      poly: pc.poly.map(tf),
      ...(pc.access ? { access: pc.access.map(tf) } : {}),
      ...(pc.ramps ? { ramps: pc.ramps.map((r) => r.map(tf)) } : {}),
    }))
    if (inside && !pieces.some((pc) => pointInPoly(inside, pc.poly) && edgeDist(inside, pc.poly) >= 1.6)) return false
    const before = all.length
    let ok = true
    const prior = all.slice()
    for (const pc of pieces) {
      // 한 틀 안 조각끼리는 붙어도 된다 (고지대에 붙은 건물, 골목)
      if (!fits(pc.poly, skip, prior) || !(pc.ramps ?? []).every((r) => fits(r, skip, prior))) { ok = false; break }
      all.push({ ...pc, id: `t${n}a${all.length - before}` })
    }
    // 판 가운데 하나만 놓는 경우: 대칭 짝이 자기 자신과 겹쳐야 한다
    const selfTwin = ok && pieces.every((pc) => pc.poly.every((p) => pc.poly.some((q) => same(twinPt(p), q))) && (pc.access ?? []).every((p) => (pc.access ?? []).some((q) => same(twinPt(p), q))))
    if (inside && same(twinPt(inside), inside) && !selfTwin) ok = false
    if (ok && !selfTwin)
      for (const pc of pieces) {
        const twin = pc.poly.map(twinPt)
        const twinRamps = (pc.ramps ?? []).map((r) => r.map(twinPt))
        if (!fits(twin, skip.map(twinPt)) || !twinRamps.every((r) => fits(r, skip.map(twinPt)))) { ok = false; break }
        all.push({ ...pc, id: `t${n}b${all.length - before}`, poly: twin, ...(pc.access ? { access: pc.access.map(twinPt) } : {}), ...(pc.ramps ? { ramps: twinRamps } : {}) })
      }
    // 고지대 계단 자리 (그림과 같은 자리, 경사로 조각은 빼고)도 다른 지형과 통로 3″ (사용자 2026-12-21). 숨은 조각으로 넣어 두고 끝에서 뺀다
    if (ok) {
      const mine = all.slice(before)
      for (const t of mine.filter((t) => t.access?.length && !t.ramps)) {
        for (const st of stairPolys(t)) {
          // 계단은 도로 위로 내려와도 된다. 판 안, 마커 위는 피하고, 다른 지형과는 3″
          const clear = st.every((p) => p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h) && markers.every((m) => polyDist(m, st) > 1) && all.every((o) => o === t || [o.poly, ...(o.ramps ?? [])].every((tp) => polyGap(st, tp) >= GAP))
          if (!clear) { ok = false; break }
          all.push({ id: `stair${n}s${all.length}`, kind: 'wall', size: 2, poly: st })
        }
        if (!ok) break
      }
    }
    if (!ok) {
      all.length = before
      return false
    }
    n++
    return true
  }
  let tiers = want
  // 판 가운데 큰 신전 (로스트 템플, 사용자 2026-12-20): 가운데에 하나, 접근 지점 양쪽 2개. 가운데 마커는 지붕 위에 둔다
  let centered0 = false
  const centerTpls = theme.templates.filter((t) => t.center && !small)
  if (centerTpls.length && centerTry) {
    const mid = { x: w / 2, y: h / 2 }
    center: for (const tpl of shuffle(centerTpls)) {
      for (const [ang, flip] of shuffle<[number, boolean]>([[0, false], [0, true], [90 * deg, false], [90 * deg, true]])) {
        const before = all.length
        if (!tryPlace(tpl, ang, flip, mid.x, mid.y, markers)) continue
        if (all.slice(before).every((t) => markersOk(t.poly) && rampsOk(t))) {
          centered0 = true
          tiers = want.filter((t, i) => t !== 'high' || i !== want.indexOf('high'))
          break center
        }
        all.length = before
      }
    }
  }
  // 옆 가장자리에 붙인 고지대 (사용자 2026-12-21: 판을 나누는 모양이 예쁘다): 공식 한 조각의 기둥 뒷면을 왼쪽(또는 오른쪽) 옆 가장자리에 붙이고 안쪽으로 뻗는다
  const sideTpl = theme.templates.find((t) => t.side)
  if (sideTpl && !centered0 && !small && rnd() < (theme.sideHigh ?? 0)) {
    hugSide = true
    const half = LT.W / 2
    side: for (let a = 0; a < 80; a++) {
      const left = rnd() < 0.5
      const cy = a % 4 === 0 ? h / 2 : EDGE + LT.H / 2 + rnd() * (h - 2 * EDGE - LT.H)
      // 왼쪽 가장자리: 그대로 (기둥이 x=0), 오른쪽: 180° 돌려 기둥이 x=w (뒤집지 않는다)
      const before = all.length
      if (!tryPlace(sideTpl, left ? 0 : 180 * deg, false, left ? half : w - half, cy, markers)) continue
      if (all.slice(before).every((t) => markersOk(t.poly) && rampsOk(t))) {
        tiers = want.filter((t, i) => t !== 'high' || i !== want.indexOf('high'))
        break side
      }
      all.length = before
    }
    hugSide = false
  }
  // 크기 3 거대 바위 (아이어, 사용자 2026-12-20): 대칭 한 쌍, 자리가 없으면 하나 덜 큰 것으로
  if (theme.hugeRocks) {
    const boulder: Template = { tier: 'block', make: (r) => [{ kind: 'rock', size: 3, poly: rock(r, 3.3 + r() * 0.7, 10) }] }
    rocks: for (let k = 0; k < 2; k++)
      for (let a = 0; a < 300; a++) {
        const at = { x: w * (0.2 + rnd() * 0.6), y: EDGE + 3 + rnd() * (h - 2 * EDGE - 6) }
        if (tryPlace(boulder, rnd() * Math.PI, false, at.x, at.y)) break rocks
      }
  }
  // 고지대 위 점령지: 마커 하나(와 그 대칭 마커)를 고지대 지붕 안에 품는다
  if (!centered0 && rnd() < theme.markerHigh) {
    const cands = shuffle(markers.filter((m) => markers.some((o) => same(o, twinPt(m)))))
    found: for (const m of cands) {
      for (const tpl of shuffle(of('high'))) {
        for (let a = 0; a < 16; a++) {
          // 도로가 있으면 다른 건물처럼 큰길 방향에 맞춘다 (사용자 2026-12-20: 비스듬한 길 옆 고지대만 똑바로 서 있었다)
          const ang = (roadAngles[0] ?? 0) + Math.floor(rnd() * 4) * 90 * deg
          const self = same(twinPt(m), m)
          const off = self ? { x: 0, y: 0 } : { x: (rnd() - 0.5) * 3, y: (rnd() - 0.5) * 3 }
          if (tryPlace(tpl, ang, !self && rnd() < 0.5, m.x + off.x, m.y + off.y, [m], m)) {
            tiers = want.filter((t, i) => t !== 'high' || i !== want.indexOf('high'))
            break found
          }
        }
      }
    }
  }
  const spot = (): Pt => ({ x: 2 + rnd() * (w - 4), y: EDGE + rnd() * (h - 2 * EDGE) })
  /** 탁 트인 정도: 가장 가까운 지형까지 거리 */
  const openness = (p: Pt) => Math.min(20, ...all.map((t) => polyDist(p, t.poly)), ...roads.map((r) => polyDist(p, r) + 2))
  const hasOpen = theme.templates.some((t) => t.open && t.tier === 'block')
  const nBlock = tiers.filter((t) => t === 'block').length
  let blockIdx = 0
  for (const tier of tiers) {
    const open = hasOpen && tier === 'block' ? blockIdx++ >= Math.ceil(nBlock * 0.6) : undefined
    // 실제 크기 고지대: 고지대 자리 절반쯤은 이것부터 (사용자 2026-12-20: 출시된 고지대는 아주 크다)
    const reals = tier === 'high' ? of('high').filter((t) => t.real) : []
    const realFirst = reals.length > 0 && rnd() < (theme.realP ?? 0.55)
    placed: for (let alt = 0; alt < (roads.length ? 8 : 3) + (realFirst ? 2 : 0); alt++) {
      const tpl = realFirst && alt < 2 ? reals[Math.floor(rnd() * reals.length)] : draw(tier, open)
      // 개활지 벽: 후보 자리 중 다른 지형에서 먼 곳부터
      const cands = tpl.open ? Array.from({ length: 40 }, spot).sort((a, b) => openness(b) - openness(a)) : null
      // 실제 크기 고지대(big)는 들어갈 자리가 드물어 더 많이 찾아본다
      for (let a = 0; a < (roads.length ? 600 : tpl.real ? 400 : 50); a++) {
        // 고지대는 90° 단위, 나머지는 30° 단위로 돌린다
        // 도로가 있으면 건물·벽 모두 도로 방향(90° 단위)에 맞춘다
        const along = roadAngles.length > 0
        const ang = along
          ? roadAngles[Math.floor(rnd() * roadAngles.length)] + Math.floor(rnd() * 4) * 90 * deg
          : (tier === 'high' ? (theme.diagHigh ? Math.floor(rnd() * 8) * 45 : Math.floor(rnd() * 4) * 90) : Math.floor(rnd() * 12) * 30) * deg
        const at = cands ? cands[Math.min(cands.length - 1, Math.floor(a / 4))] : spot()
        if (tryPlace(tpl, ang, rnd() < 0.5, at.x, at.y)) break placed
      }
    }
  }
  // 지형이 너무 적은 판 채우기 (사용자 2026-12-21 "왜 벽이 하나도 없어?"): 크기 2 이상 지형이 정규전 8개(넓이 비례, 최소 6) 미만이면
  // 엄폐 틀(block·low)을 더 놓는다. 도로 판은 도로가 자리를 많이 먹어 자주 모자랐다
  const solid = () => solidCount(all.filter((t) => !t.id.startsWith('stair')))
  const target = Math.max(6, Math.round(8 * k))
  // 작은 틀부터 (큰 건물은 남은 틈에 안 들어간다)
  const area = (tp: Template) => tp.make(() => 0.5).reduce((acc, pc) => acc + polyArea(pc.poly), 0)
  const fillers = [...of('block'), ...of('low')].filter((tp) => tp.make(() => 0.5).some((pc) => pc.size >= 2)).sort((a, b) => area(a) - area(b)).slice(0, 4)
  for (let round = 0; fillers.length && solid() < target && round < 16; round++) {
    const tpl = fillers[round % fillers.length]
    for (let a = 0; a < 120; a++) {
      const ang = roadAngles.length
        ? roadAngles[Math.floor(rnd() * roadAngles.length)] + Math.floor(rnd() * 4) * 90 * deg
        : Math.floor(rnd() * 12) * 30 * deg
      const at = spot()
      if (tryPlace(tpl, ang, rnd() < 0.5, at.x, at.y)) break
    }
  }
  if (theme.screen) placeScreens(all, theme.screen.look, pairs(theme.screen.pairs, 1), { w, h, EDGE, markers, rnd, twinPt, roads })
  return { terrain: all.filter((t) => !t.id.startsWith('stair')), roads }
}

/**
 * 시야 가림막(부쉬·잔해)을 의미 있는 자리에 깐다 (사용자 요청 2026-12-17):
 * - 좁은 통로: 막는 지형 둘 사이 3~9″ 틈을 가로질러 (넓으면 두 개를 잇는다)
 * - 지형 끝 연장: 벽·바위·건물 긴 축의 끝에 이어서
 * - 두 개 연달아: 탁 트인 가운데에 두 개를 이어 시야를 제대로 막는다
 * 부쉬는 지나갈 수 있어 지형에 바짝 붙여도 되고(0.3″), 잔해는 지나갈 수 없어 1.5″ 틈을 둔다. 대칭 짝도 함께 놓는다.
 */
function placeScreens(
  all: Terrain[],
  look: 'rubble' | undefined,
  want: number,
  ctx: { w: number; h: number; EDGE: number; markers: Pt[]; rnd: () => number; twinPt: (p: Pt) => Pt; roads: Pt[][] },
): void {
  const { w, h, EDGE, markers, rnd, twinPt } = ctx
  const clear = 0.3
  // 부쉬는 4.5″×1.5″ X자 (사용자 요청 2026-12-18: 크게 해서 영향력을 높인다). 잔해도 같은 크기, 같은 규칙
  const LEN = 4.5
  const shape = (c: Pt, dir: number): Pt[] => {
    const base = look === 'rubble' ? rubbleShape(rnd, 4.5, 1.6) : bushX(0, 0, 4.5, 1.5, 0.15)
    const cs = Math.cos(dir)
    const sn = Math.sin(dir)
    return base.map((p) => ({ x: c.x + p.x * cs - p.y * sn, y: c.y + p.x * sn + p.y * cs }))
  }
  const ok = (poly: Pt[], extra: Pt[][]) =>
    poly.every((p) => p.x >= 1 && p.x <= w - 1 && p.y >= EDGE && p.y <= h - EDGE) &&
    markers.every((m) => polyDist(m, poly) > 2) &&
    all.every((t) => polyGap(poly, t.poly) > (t.kind === 'grass' ? 0.2 : clear) && (t.ramps ?? []).every((r) => polyGap(poly, r) > 0.5)) &&
    extra.every((e) => polyGap(poly, e) > 0.1) &&
    ctx.roads.every((r) => polyGap(poly, r) > 0.3)
  const id0 = all.length
  /** 조각들(중심·방향)을 놓고 대칭 짝도 놓는다 */
  const put = (parts: { c: Pt; dir: number }[]): boolean => {
    const polys: Pt[][] = []
    for (const p of parts) {
      const poly = shape(p.c, p.dir)
      if (!ok(poly, polys)) return false
      polys.push(poly)
    }
    const twins = polys.map((p) => p.map(twinPt))
    // 제 짝과 정확히 겹칠 때만 스스로 대칭. 조금만 겹치면 짝을 못 놓으니 (아래 ok에서) 다른 자리를 찾는다
    const self = twins.every((t) => polys.some((p) => p.length === t.length && t.every((q) => p.some((r) => Math.hypot(q.x - r.x, q.y - r.y) < 0.05))))
    if (!self) for (const t of twins) if (!ok(t, [...polys, ...twins.filter((x) => x !== t)])) return false
    const base = all.length - id0
    const extra = look ? { look } : {}
    polys.forEach((poly, i) => all.push({ id: `s${base}a${i}`, kind: 'grass', size: 2, poly, ...extra }))
    if (!self) twins.forEach((poly, i) => all.push({ id: `s${base}b${i}`, kind: 'grass', size: 2, poly, ...extra }))
    return true
  }
  /** 방향 dir로 n개를 잇는다 (가운데 c) */
  const chain = (c: Pt, dir: number, nParts: number, step = LEN + 0.2) =>
    Array.from({ length: nParts }, (_, i) => {
      const o = (i - (nParts - 1) / 2) * step
      return { c: { x: c.x + Math.cos(dir) * o, y: c.y + Math.sin(dir) * o }, dir }
    })
  const solid = () => all.filter((t) => t.kind !== 'grass' && t.size >= 2)
  // 좁은 통로 후보: 막는 지형 쌍 사이 틈
  const chokes = (): { c: Pt; dir: number; gap: number }[] => {
    const s = solid()
    const out: { c: Pt; dir: number; gap: number }[] = []
    for (let i = 0; i < s.length; i++)
      for (let j = i + 1; j < s.length; j++) {
        const cp = closestPair(s[i].poly, s[j].poly)
        if (cp.d < 3.2 || cp.d > 9) continue
        out.push({ c: { x: (cp.p.x + cp.q.x) / 2, y: (cp.p.y + cp.q.y) / 2 }, dir: Math.atan2(cp.q.y - cp.p.y, cp.q.x - cp.p.x), gap: cp.d })
      }
    return out
  }
  // 지형 끝 후보: 가장 먼 두 꼭짓점이 긴 축. 그 끝에서 바깥쪽으로
  const ends = (): { c: Pt; dir: number; s: number }[] => {
    const out: { c: Pt; dir: number; s: number }[] = []
    for (const t of solid()) {
      if (t.top) continue
      let a = t.poly[0]
      let b = t.poly[0]
      let best = 0
      for (const p of t.poly)
        for (const q of t.poly) {
          const d = Math.hypot(q.x - p.x, q.y - p.y)
          if (d > best) {
            best = d
            a = p
            b = q
          }
        }
      const dir = Math.atan2(b.y - a.y, b.x - a.x)
      for (const [e, s] of [[b, 1], [a, -1]] as const) {
        const off = clear + 0.15 + LEN / 2
        out.push({ c: { x: e.x + s * Math.cos(dir) * off, y: e.y + s * Math.sin(dir) * off }, dir, s })
      }
    }
    return out
  }
  let placed = 0
  for (let tries = 0; tries < 60 && placed < want; tries++) {
    const r = rnd()
    let done = false
    if (r < 0.45) {
      const cs = chokes()
      if (cs.length) {
        const ch = cs[Math.floor(rnd() * cs.length)]
        // 틈을 가로지르게: 틈 방향을 따라 놓는다. 넓으면 둘을 잇는다
        const nParts = ch.gap > LEN + 2 * clear + 1.2 ? 2 : 1
        done = put(chain(ch.c, ch.dir, nParts))
      }
    } else if (r < 0.8) {
      const es = ends()
      if (es.length) {
        const e = es[Math.floor(rnd() * es.length)]
        const nParts = rnd() < 0.4 ? 2 : 1
        const step = LEN + 0.2
        // 두 개면 바깥쪽으로 이어 간다
        const sh = ((nParts - 1) * step * e.s) / 2
        const c = { x: e.c.x + Math.cos(e.dir) * sh, y: e.c.y + Math.sin(e.dir) * sh }
        done = put(chain(c, e.dir, nParts)) || (nParts > 1 && put(chain(e.c, e.dir, 1)))
      }
    } else {
      // 탁 트인 곳에 두 개 연달아: 판 가운데 띠, 진입 경계와 나란히 (사격 통로를 가로막는다)
      const c = { x: 4 + rnd() * (w - 8), y: h * 0.3 + rnd() * h * 0.4 }
      const dir = (Math.floor(rnd() * 3) - 1) * 30 * deg
      done = put(chain(c, dir, 2))
    }
    if (done) placed++
  }
}
