/** 거리·대형·배치 규칙 (기본 규칙서 4.4, 8.5.3, 8.5.5, 8.7.7) */
import { creepSpeedBonus } from './zerg'
import { voidPrisonSlow } from './protoss'
import { cardSpeedBonus } from './cards'
import { alongRoute, engageable, linkTerrainClear, overlapsTerrain, pathClear, routeLength, standOn } from './terrain'
import type { UnitCard } from '../types'
import type { Game, Model, PlacementCheck, Side, Token, Unit } from './types'
import { baseApart, baseDist, baseOf, boundR, extent, farthestFrom, innerR, isRound, maxTravel, rimPoint, type Base } from './shape'
import { chargeLead, chargePoses, chargeTargets, type ChargeTarget } from './charge'
import { tokenEdgeDist } from './tokenShape'
export { baseDist } from './shape'

/** 교전 범위 (11장) */
export const ENGAGE = 1
/** 베이스 접촉으로 보는 오차 */
export const CONTACT = 0.05
const EPS = 1e-6

/** 베이스를 감싸는 원의 반지름(인치) */
export function baseRadius(card: UnitCard): number {
  return boundR(baseOf(card))
}

/** 진영별 기본 방향: 상대 진입 경계 쪽을 본다 (A는 위, B는 아래) */
export const facingOf = (side: Side) => (side === 'A' ? -Math.PI / 2 : Math.PI / 2)


export const centerDist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)


export function unitDist(a: Unit, b: Unit): number {
  let best = Infinity
  for (const m of a.models) for (const n of b.models) best = Math.min(best, baseDist(m, a.base, n, b.base))
  return best
}

export const alive = (u: Unit) => u.models.length > 0
export const hasTag = (u: Unit, tag: string) => u.card.tags.some((t) => t.name === tag)
export const isFlying = (u: Unit) => hasTag(u, 'Flying')
/**
 * 속도 (5.1): 분할된 수치(예: 4″/7″)는 모형이 한 기만 남았거나 처음부터 단일 모형이면 두 번째 수치를 쓴다.
 * 카드 데이터는 spd.move와 대형 거리 spd.cohesion을 갖고, 두 번째 수치는 move + cohesion으로 적혀 있다 (분대 능력이면 4/8).
 * 늘 한 기인 유닛은 카드에 수치가 하나(move)뿐이라 두 번째 수치가 없다 (테란 카드 짐 레이너·골리앗 7, 불곰 4/7)
 */
export const speedOf = (u: Unit, game?: Game) => {
  const s = u.card.stat.spd
  if (!s) return 0
  if (u.freeMove !== undefined) return u.freeMove
  // 처음부터 늘 한 기인 유닛(영웅·공성 전차 등)은 카드에 속도가 하나뿐이다 (짐 레이너 7″). 분할 수치는 여러 기가 될 수 있는 유닛만 (커뮤니티 제보 2026-12-22)
  const split = u.card.squad?.some((q) => q.modelMax > 1) ?? false
  const base = split && u.models.length === 1 ? s.move + s.cohesion : s.move
  return Math.max(0, base + modOf(u, 'spd') + (game ? creepSpeedBonus(game, u) + cardSpeedBonus(game, u) - voidPrisonSlow(game, u) : 0))
}
/** 강화·약화 합계. 값 특성(속도)은 강화 +, 약화 -. 목표 수치(명중·방어)는 호출하는 쪽에서 부호를 바꾼다 */
export const modOf = (u: Unit, stat: 'spd' | 'hit' | 'arm' | 'rng') => netMod((u.mods ?? []).filter((m) => m.stat === stat))
/**
 * 강화·약화는 키워드라 중첩되지 않는다 (2.6.1, FAQ abilities-7): 이름이 달라도 가장 큰 강화 하나와 가장 큰 약화 하나만 센다.
 * 키워드가 아닌 고정 수정치(가속 점막 등)는 mods가 아니라 따로 더한다.
 */
export function netMod(mods: { x: number; debuff: boolean }[]): number {
  let up = 0
  let down = 0
  for (const m of mods) if (m.debuff) down = Math.max(down, m.x)
  else up = Math.max(up, m.x)
  return up - down
}
/** 수평 대형 거리 (4.4): 기본 3″, 분대(Squadron) 능력이 있으면 4″ */
/** 속도가 없는 유닛 (부패주둥이 같은 생체 구조물): 전개만 하고 이동·질주·이탈·돌격은 못 한다 */
export const immobile = (u: Unit) => !u.card.stat.spd
export const cohesionOf = (u: Unit) => u.card.stat.spd?.cohesion ?? 3

/** 교전 중인 적 유닛. 공중 유닛은 교전 중이 될 수 없다 (8.8) */
export function engagedWith(game: Game, unit: Unit): Unit[] {
  // 미끼(Decoy)는 교전하지 않는다
  const decoy = (u: Unit) => u.card.abilities.some((a) => a.id === 'Decoy')
  if (!unit.onField || !alive(unit) || isFlying(unit) || decoy(unit)) return []
  const near = game.units.filter((e) => e.side !== unit.side && e.onField && alive(e) && !isFlying(e) && !decoy(e) && unitDist(unit, e) <= ENGAGE + EPS)
  if (!near.length || !(game.config.terrain ?? []).length) return near
  // 높이가 다르거나 크기 2 이상 지형을 사이에 두면 교전이 아니다 (7.2.1)
  return near.filter((e) => unit.models.some((m) => e.models.some((n) => baseDist(m, unit.base, n, e.base) <= ENGAGE + EPS && engageable(game, m, n))))
}

export const isEngaged = (game: Game, unit: Unit) => engagedWith(game, unit).length > 0

/** 대형 (4.4): 모든 모형이 대표 모형의 대형 거리 안에 완전히 들어와 있다 */
/**
 * 대형 거리 (4.4): 모형 베이스 전체가 대표 모형의 3″ 이내에 완전히 들어와야 한다.
 * 거리는 베이스 가장자리끼리 재므로(4.1) 같은 크기 베이스라면 중심 사이 거리 ≤ 대형 거리와 같다.
 */
export function withinCohesion(unit: Unit, lead: Model, m: Model): boolean {
  // 감싸는 원·안쪽 원으로 먼저 가른다 (타원 계산이 비싸다)
  const c = Math.hypot(m.x - lead.x, m.y - lead.y)
  const R = boundR(unit.base)
  const r = innerR(unit.base)
  if (c + R - r <= cohesionOf(unit) + EPS) return true
  if (c + r - R > cohesionOf(unit) + EPS) return false
  // 대형 짜기는 같은 방향 모형을 대표 모형 둘레 같은 격자 자리에 수없이 다시 재므로, 상대 위치로 기억해 둔다
  if ((m.rot ?? 0) !== (lead.rot ?? 0)) return farthestFrom(m, unit.base, lead, unit.base) <= cohesionOf(unit) + EPS
  const b = unit.base
  const key = `${b.a},${b.b},${b.arm ?? ''},${b.tip ?? ''},${lead.rot ?? 0},${cohesionOf(unit)},${(m.x - lead.x).toFixed(4)},${(m.y - lead.y).toFixed(4)}`
  let ok = cohesionMemo.get(key)
  if (ok === undefined) {
    ok = farthestFrom(m, unit.base, lead, unit.base) <= cohesionOf(unit) + EPS
    if (cohesionMemo.size > 200000) cohesionMemo.clear()
    cohesionMemo.set(key, ok)
  }
  return ok
}
const cohesionMemo = new Map<string, boolean>()

const segDist = (a: Model, b: Model, p: Model) => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const L = dx * dx + dy * dy
  const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y)
}

/**
 * 대형 연결선 (4.4): 두 모형 사이 선이 지형(대표 모형이 못 지나는 곳)과 다른 유닛의 모형을 지나지 않는지.
 * 교전 중인 적 모형과 접근 지점은 지나도 된다. 공중 유닛은 모두 무시한다
 */
export function linkClear(game: Game, unit: Unit, a: Model, b: Model): boolean {
  if (isFlying(unit)) return true
  // 높이가 다르면 연결선은 접근 지점을 지나야 한다 (8.5.3 ELEVATION)
  if (!linkTerrainClear(game, unit, a, b)) return false
  const engaged = new Set(engagedWith(game, unit).map((e) => e.uid))
  for (const o of game.units) {
    if (o.uid === unit.uid || !o.onField || !alive(o) || engaged.has(o.uid)) continue
    for (const n of o.models) if (n !== a && n !== b && segDist(a, b, n) < innerR(o.base) - 0.02) return false
  }
  return true
}

/** 모든 모형이 같은 유닛 모형을 거쳐 대표 모형(models[0])까지 연결선을 그을 수 있는지 */
export function coherencyLinked(game: Game, unit: Unit, models: Model[]): boolean {
  if (models.length < 2 || isFlying(unit)) return true
  const reached = [models[0]]
  const left = models.slice(1)
  for (let grew = true; grew && left.length; ) {
    grew = false
    for (let i = left.length - 1; i >= 0; i--)
      if (reached.some((r) => linkClear(game, unit, r, left[i]))) {
        reached.push(left[i])
        left.splice(i, 1)
        grew = true
      }
  }
  return left.length === 0
}

export function inCoherency(unit: Unit, models: Model[] = unit.models): boolean {
  const lead = models[0]
  if (!lead) return false
  return models.every((m) => withinCohesion(unit, lead, m))
}

/** 진입 경계: A는 아래(y = h), B는 위(y = 0) (전개 카드가 없을 때) */
export function entryEdgeY(game: Game, side: Side): number {
  return side === 'A' ? game.config.board.h : 0
}

export interface EdgeSeg {
  a: { x: number; y: number }
  b: { x: number; y: number }
  /** 판 안쪽 방향 단위 벡터 */
  n: { x: number; y: number }
}

/** 진입 경계 선분들 (5.6): 전개 카드 영향권이 판 가장자리에 닿는 변. 없으면 판 위·아래 변 전체 */
export function entryEdges(game: Game, side: Side): EdgeSeg[] {
  const zones = game.config.zones
  if (!zones?.length) return computeEntryEdges(game, side)
  // 전개 판단이 자리마다 부르므로 영향권 배열마다 기억해 둔다 (영향권은 게임 중에 바뀌지 않는다)
  const { w, h } = game.config.board
  const memo = edgeMemo.get(zones) ?? {}
  edgeMemo.set(zones, memo)
  const key = `${side},${w},${h}`
  return (memo[key] ??= computeEntryEdges(game, side))
}
const edgeMemo = new WeakMap<object, Record<string, EdgeSeg[]>>()

function computeEntryEdges(game: Game, side: Side): EdgeSeg[] {
  const { w, h } = game.config.board
  const zs = (game.config.zones ?? []).filter((z) => z.side === side)
  if (!zs.length) return side === 'A' ? [{ a: { x: 0, y: h }, b: { x: w, y: h }, n: { x: 0, y: -1 } }] : [{ a: { x: 0, y: 0 }, b: { x: w, y: 0 }, n: { x: 0, y: 1 } }]
  const all: EdgeSeg[] = []
  const on = (v: number, t: number) => Math.abs(v - t) < 1e-6
  for (const z of zs)
    for (let i = 0; i < z.poly.length; i++) {
      const [ax, ay] = z.poly[i]
      const [bx, by] = z.poly[(i + 1) % z.poly.length]
      if (on(ay, 0) && on(by, 0)) all.push({ a: { x: Math.min(ax, bx), y: 0 }, b: { x: Math.max(ax, bx), y: 0 }, n: { x: 0, y: 1 } })
      else if (on(ay, h) && on(by, h)) all.push({ a: { x: Math.min(ax, bx), y: h }, b: { x: Math.max(ax, bx), y: h }, n: { x: 0, y: -1 } })
      else if (on(ax, 0) && on(bx, 0)) all.push({ a: { x: 0, y: Math.min(ay, by) }, b: { x: 0, y: Math.max(ay, by) }, n: { x: 1, y: 0 } })
      else if (on(ax, w) && on(bx, w)) all.push({ a: { x: w, y: Math.min(ay, by) }, b: { x: w, y: Math.max(ay, by) }, n: { x: -1, y: 0 } })
    }
  // 영향권은 진입 경계에서 6″ 들어온 곳이다: 판 가장자리에 닿는 변 중 안쪽 깊이가 6″인 곳이 있는 변만 진입 경계
  const depthAt = (p: { x: number; y: number }, n: { x: number; y: number }) => {
    let d = 0
    while (d < Math.max(w, h) && zs.some((z) => inPoly(p.x + n.x * (d + 0.05), p.y + n.y * (d + 0.05), z.poly))) d += 0.1
    return d
  }
  return all.filter((sg) =>
    [0.2, 0.35, 0.5, 0.65, 0.8].some((f) => Math.abs(depthAt({ x: sg.a.x + (sg.b.x - sg.a.x) * f, y: sg.a.y + (sg.b.y - sg.a.y) * f }, sg.n) - 6) < 0.6),
  )
}

/** 점에서 선분까지 가장 가까운 점 */
export function nearestOnSeg(p: { x: number; y: number }, s: EdgeSeg): { x: number; y: number } {
  const dx = s.b.x - s.a.x
  const dy = s.b.y - s.a.y
  const L = dx * dx + dy * dy
  const t = L ? Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / L)) : 0
  return { x: s.a.x + dx * t, y: s.a.y + dy * t }
}

/** 대표 모형 베이스의 가장 먼 끝이 진입 경계에서 들어온 거리 (진입 경계를 대표 모형 베이스처럼 보고 잰다, 8.5.5) */
export function entryDepth(game: Game, side: Side, m: Model, base: Base): number {
  const { ex, ey } = extent(m, base)
  let best = Infinity
  for (const s of entryEdges(game, side)) {
    const q = nearestOnSeg(m, s)
    const d = Math.hypot(m.x - q.x, m.y - q.y) + (s.n.x ? ex : ey)
    best = Math.min(best, d)
  }
  return best
}

/** 판 가장자리 한 변: 왼쪽(x = 0)·오른쪽(x = w)·위(y = 0)·아래(y = h) */
export type BoardEdge = 'L' | 'R' | 'T' | 'B'
export const BOARD_EDGES: BoardEdge[] = ['L', 'R', 'T', 'B']
/** 이보다 짧게 남은 조각은 모형이 들어올 틈이 없다고 본다 */
const FREE_MIN = 1

/**
 * 그 변에서 어느 플레이어의 진입 경계도 아닌 조각들 (차원 관문·출동 준비 완료·타이밍 압박·내부 탑재 기술 모듈).
 * 진입 경계는 전장 카드마다 왼쪽·오른쪽·위·아래 어디든, 변의 일부만일 수도 있다 (5.6)
 */
export function freeEdges(game: Game, edge: BoardEdge): EdgeSeg[] {
  const { w, h } = game.config.board
  const horiz = edge === 'T' || edge === 'B'
  const fixed = edge === 'L' ? 0 : edge === 'R' ? w : edge === 'T' ? 0 : h
  const len = horiz ? w : h
  const n = edge === 'L' ? { x: 1, y: 0 } : edge === 'R' ? { x: -1, y: 0 } : edge === 'T' ? { x: 0, y: 1 } : { x: 0, y: -1 }
  const taken = [...entryEdges(game, 'A'), ...entryEdges(game, 'B')]
    .filter((s) => (horiz ? Math.abs(s.a.y - fixed) < 1e-6 && Math.abs(s.b.y - fixed) < 1e-6 : Math.abs(s.a.x - fixed) < 1e-6 && Math.abs(s.b.x - fixed) < 1e-6))
    .map((s) => (horiz ? [Math.min(s.a.x, s.b.x), Math.max(s.a.x, s.b.x)] : [Math.min(s.a.y, s.b.y), Math.max(s.a.y, s.b.y)]))
    .sort((a, b) => a[0] - b[0])
  const out: EdgeSeg[] = []
  let at = 0
  const push = (a: number, b: number) => {
    if (b - a < FREE_MIN) return
    out.push(horiz ? { a: { x: a, y: fixed }, b: { x: b, y: fixed }, n } : { a: { x: fixed, y: a }, b: { x: fixed, y: b }, n })
  }
  for (const [a, b] of taken) {
    push(at, a)
    at = Math.max(at, b)
  }
  push(at, len)
  return out
}

/** 진입 경계가 아닌 조각이 남은 변들 */
export function flankEdges(game: Game): BoardEdge[] {
  return BOARD_EDGES.filter((e) => freeEdges(game, e).length)
}

/** 대표 모형 베이스의 가장 먼 끝이 그 변의 빈 조각에서 들어온 거리 (조각이 없으면 Infinity) */
export function flankDepth(game: Game, edge: BoardEdge, m: Model, base: Base): number {
  const { ex, ey } = extent(m, base)
  let best = Infinity
  for (const s of freeEdges(game, edge)) {
    const q = nearestOnSeg(m, s)
    best = Math.min(best, Math.hypot(m.x - q.x, m.y - q.y) + (s.n.x ? ex : ey))
  }
  return best
}

/** 그 변의 빈 조각 중 이 자리에 가장 가까운 점 */
export function flankPoint(game: Game, edge: BoardEdge, p: { x: number; y: number }): { q: { x: number; y: number }; seg: EdgeSeg } | null {
  let best: { q: { x: number; y: number }; seg: EdgeSeg; d: number } | null = null
  for (const s of freeEdges(game, edge)) {
    const q = nearestOnSeg(p, s)
    const d = Math.hypot(p.x - q.x, p.y - q.y)
    if (!best || d < best.d) best = { q, seg: s, d }
  }
  return best && { q: best.q, seg: best.seg }
}

/** 영향권 (5.6): 전개 카드 영향권 다각형, 없으면 진입 경계에서 6″ 띠 */
export function zonesOf(game: Game, side: Side): [number, number][][] {
  const zs = (game.config.zones ?? []).filter((z) => z.side === side).map((z) => z.poly)
  if (zs.length) return zs
  const { w, h } = game.config.board
  return [side === 'A' ? [[0, h - 6], [w, h - 6], [w, h], [0, h]] : [[0, 0], [w, 0], [w, 6], [0, 6]]]
}
function inPoly(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i]
    const [bx, by] = poly[j]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
  }
  return inside
}
/** 모형이 그 쪽 영향권에 (일부라도) 들어가 있는지 */
export function inZone(game: Game, side: Side, m: Model, base: Base): boolean {
  const { ex, ey } = extent(m, base)
  const pts = [[0, 0], [ex, 0], [-ex, 0], [0, ey], [0, -ey]]
  return zonesOf(game, side).some((poly) => pts.some(([dx, dy]) => inPoly(m.x + dx * 0.99, m.y + dy * 0.99, poly)))
}

/** 모형이 그 쪽 영향권에 완전히 들어가 있는지 (베이스 테두리 전부) */
export function wholeInZone(game: Game, side: Side, m: Model, base: Base): boolean {
  const pts = Array.from({ length: 12 }, (_, k) => rimPoint(m, base, (k * Math.PI) / 6))
  return zonesOf(game, side).some((poly) => [m, ...pts].every((p) => inPoly(m.x + (p.x - m.x) * 0.99, m.y + (p.y - m.y) * 0.99, poly)))
}

/**
 * 대표 모형 둘레에 놓을 후보 자리들을 가까운 순서로 (여러 벌: 넉넉한 간격 → 빠듯한 간격).
 * 원형은 육각 격자, 타원형은 촘촘한 격자에서 고르고 실제 베이스 거리로 다시 검사한다.
 */
function candidateSets(unit: Unit, lead: Model): Model[][] {
  const reach = cohesionOf(unit) + 2 * unit.r
  const round = isRound(unit.base)
  // 격자 자리는 대표 모형 기준 상대 위치라 유닛 모양마다 한 번만 만들고 정렬해 둔다 (대형 짜기가 수천 번 부른다)
  const key = `${round ? `r${unit.r}` : 'o'},${reach}`
  let rel = offsetMemo.get(key)
  if (!rel) {
    const grids = round
      ? [2 * unit.r + 0.15, 2 * unit.r + 0.02].map((gap) => ({ gx: gap, gy: gap * 0.866, hex: true }))
      : [{ gx: 0.25, gy: 0.25, hex: false }]
    rel = grids.map(({ gx, gy, hex }) => {
      const offs: [number, number][] = []
      const rows = Math.ceil(reach / gy) + 1
      const cols = Math.ceil(reach / gx) + 1
      for (let row = -rows; row <= rows; row++)
        for (let col = -cols; col <= cols; col++) {
          const dx = (col + (hex && row % 2 ? 0.5 : 0)) * gx
          const dy = row * gy
          if ((dx || dy) && Math.hypot(dx, dy) <= reach + EPS) offs.push([dx, dy])
        }
      return offs.sort((p, q) => Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]) || p[1] - q[1] || p[0] - q[0])
    })
    offsetMemo.set(key, rel)
  }
  return rel.map((offs) => offs.map(([dx, dy]) => ({ id: 0, x: lead.x + dx, y: lead.y + dy, rot: lead.rot })))
}
const offsetMemo = new Map<string, [number, number][][]>()

/** placed 뒤에 남은 모형을 accept를 통과하는 가까운 자리부터 채운다 (넉넉한 간격 먼저, 모자라면 놓은 만큼만) */
function packRest(unit: Unit, placed: Model[], accept: (m: Model, chosen: Model[]) => boolean, toward?: { x: number; y: number }): Model[] {
  const lead = placed[0]
  const sets0 = candidateSets(unit, lead)
  // toward를 주면 그쪽에 가까운 자리부터 (멀리 누른 쪽으로 최대한 나가게)
  const sets = toward
    ? sets0.map((spots) => [...spots].sort((p, q) => Math.hypot(p.x - toward.x, p.y - toward.y) - Math.hypot(q.x - toward.x, q.y - toward.y) || centerDist(p, lead) - centerDist(q, lead)))
    : sets0
  const passes = isRound(unit.base) ? sets.map((spots) => ({ spots, pad: 0 })) : [0.15, 0].map((pad) => ({ spots: sets[0], pad }))
  let best = placed
  for (const { spots, pad } of passes) {
    const out = [...placed]
    for (const sp of spots) {
      if (out.length >= unit.models.length) break
      const m = { id: unit.models[out.length].id, x: sp.x, y: sp.y, rot: lead.rot }
      if (!withinCohesion(unit, lead, m)) continue
      if (pad && out.some((o) => !baseApart(o, unit.base, m, unit.base, pad))) continue
      if (accept(m, out)) out.push(m)
    }
    if (out.length >= unit.models.length) return out
    if (out.length > best.length) best = out
  }
  return best
}

/**
 * 대표 모형을 (x, y)에 두고 나머지를 가까운 자리부터 놓는다.
 * 모두 대표 모형의 대형 거리 안에 완전히 들어오고(4.4), bounds를 주면 판 밖 자리는 쓰지 않는다.
 */
export function formation(unit: Unit, x: number, y: number, bounds?: { w: number; h: number }, rot = facingOf(unit.side)): Model[] {
  const lead: Model = { id: unit.models[0].id, x, y, rot }
  const fits = (m: Model) => {
    if (!bounds) return true
    const { ex, ey } = extent(m, unit.base)
    return m.x - ex >= 0 && m.x + ex <= bounds.w && m.y - ey >= 0 && m.y + ey <= bounds.h
  }
  const out = packRest(unit, [lead], (m, chosen) => fits(m) && chosen.every((o) => baseApart(o, unit.base, m, unit.base, 0.02)))
  // 자리가 모자라면 남은 모형은 대표 모형 자리에 겹쳐 두고, 배치 검사가 막는다
  return unit.models.map((m, i) => out[i] ?? { id: m.id, x, y, rot })
}

export function onBoard(game: Game, m: Model, base: Base) {
  const { w, h } = game.config.board
  const { ex, ey } = extent(m, base)
  return m.x - ex >= -EPS && m.x + ex <= w + EPS && m.y - ey >= -EPS && m.y + ey <= h + EPS
}

/**
 * 놓을 자리가 적법한지 (8.5.3): 판 위, 다른 베이스와 겹치지 않음, 적 교전 범위 밖(allowEngage 제외), 대형 유지.
 * 지상 모형과 공중 모형은 서로 베이스가 없는 것처럼 통과하지만 겹친 채 끝낼 수는 없다고 보고 겹침만 막는다.
 */
/** 물체가 아닌 진영 표시 마커로 놓는 것 (모형이 그 위에 서도 된다) */
const MARKER_TOKENS = new Set(['scan', 'dropPoint', 'shuttle'])
/** 위치 변환(DISPLACEMENT)을 가진 토큰: 암흑 구름, 담즙 폭탄, 궤멸충 잠복, (카드가 주면) 점막 종양 */
export function displaceable(g: Game, t: Token): boolean {
  if (t.kind === 'darkSwarm' || t.kind === 'bileBomb' || t.kind === 'ravagerBurrow') return true
  if (t.kind !== 'creepTumor') return false
  return (g.cards?.[t.side] ?? []).some((c) => c.card.cardAbilities.some((a) => /Creep Tumor tokens have[^.]*DISPLACEMENT/.test(JSON.stringify(a))))
}

export function checkPlacement(game: Game, unit: Unit, models: Model[], allowEngage: Unit[] = []): PlacementCheck {
  for (const m of models) if (!onBoard(game, m, unit.base)) return { ok: false, ko: '모형이 판 밖으로 나가요.', en: 'A model would be off the table.' }
  if (!inCoherency(unit, models)) return { ok: false, ko: '대형을 유지할 수 없어요.', en: 'Coherency would break.' }
  if (models.some((m) => overlapsTerrain(game, unit, m))) return { ok: false, ko: '지형 위에는 놓을 수 없어요 (크기 0·1 지형, 지나갈 수 없는 지형, 지붕 가장자리).', en: 'Cannot be set on that terrain (Size 0-1, impassable, or a roof edge).' }
  // 토큰은 크기 0 지형: 지나갈 수 있지만 겹친 채 끝날 수 없다 (7.3.1). 진영 표시 마커(스캔·표지)는 물체가 아니다 (7.3.2)
  // 위치 변환(DISPLACEMENT) 토큰은 대표 모형이 겹친 채 끝내도 된다 (그 뒤 토큰을 대표 모형 옆으로 옮긴다)
  if (!isFlying(unit) && models.some((m, i) => (game.tokens ?? []).some((t) => !MARKER_TOKENS.has(t.kind) && !(i === 0 && displaceable(game, t)) && tokenEdgeDist(t, m) < innerR(unit.base) - CONTACT)))
    return { ok: false, ko: '토큰과 겹친 채 끝낼 수 없어요 (7.3.1).', en: 'Cannot end overlapping a token (7.3.1).' }
  if (!coherencyLinked(game, unit, models)) return { ok: false, ko: '대형 연결선이 지형이나 다른 유닛 모형에 막혀요 (4.4).', en: 'A Coherency Link would pass through terrain or another unit (4.4).' }
  for (let i = 0; i < models.length; i++)
    for (let j = i + 1; j < models.length; j++)
      if (baseDist(models[i], unit.base, models[j], unit.base) < -CONTACT) return { ok: false, ko: '같은 유닛 모형끼리 베이스가 겹쳐요.', en: 'Bases of the same unit would overlap.' }
  for (const o of game.units) {
    if (o.uid === unit.uid || !o.onField || !alive(o)) continue
    for (const n of o.models) {
      for (const m of models) {
        const d = baseDist(m, unit.base, n, o.base)
        if (d < -CONTACT) return { ok: false, ko: '다른 모형과 베이스가 겹쳐요.', en: 'Bases would overlap.' }
        if (o.side !== unit.side && !isFlying(o) && !isFlying(unit) && !allowEngage.some((a) => a.uid === o.uid) && d < ENGAGE)
          return { ok: false, ko: '적 모형의 교전 범위(1″) 안에서는 끝낼 수 없어요.', en: 'Cannot end within 1″ of an enemy model.' }
      }
    }
  }
  return { ok: true }
}

/** 대형을 그대로 옮긴다 */
export function translate(unit: Unit, dx: number, dy: number): Model[] {
  return unit.models.map((m) => ({ ...m, x: m.x + dx, y: m.y + dy }))
}

/** 대표 모형 목표 지점을 이동 거리 안으로 줄인다 */
export function clampMove(unit: Unit, tx: number, ty: number, maxDist: number): { dx: number; dy: number } {
  const lead = unit.models[0]
  let dx = tx - lead.x
  let dy = ty - lead.y
  const d = Math.hypot(dx, dy)
  if (d > maxDist) {
    dx = (dx / d) * maxDist
    dy = (dy / d) * maxDist
  }
  return { dx, dy }
}

export { chargeNeed, chargeShortest, chargeTargets, type ChargeTarget } from './charge'

/**
 * 돌격 이동 (8.7.7 4단계): 대표 모형을 경로를 따라 (적·다른 유닛 모형은 돌아서) 가능하면 베이스 접촉 자리에 놓고,
 * 나머지 모형은 대형 안에서 베이스 접촉 → 교전 범위 → 대형 순으로 가능한 한 가까이 놓는다. 불가능하면 null.
 */
export function chargePlacement(game: Game, unit: Unit, target: ChargeTarget, distance: number): Model[] | null {
  const pose = chargeLead(game, unit, target, distance)
  if (!pose) return null
  return closeIn(game, unit, pose.lead, chargeTargets(target), [], 'charge')
}

/**
 * 적에게 다가붙는 나머지 모형 배치 (돌격 8.7.7 4단계, 대열 정비 8.8.1 1단계).
 * 대형 안에서 적과 베이스 접촉 자리를 먼저, 그다음 (돌격) 교전 범위 → 전투열 아군과 베이스 접촉(지원열),
 * (대열 정비) 교전 범위 안 아군과 베이스 접촉 → 교전 범위 순으로 고른다. fixed는 그 자리에 고정된 모형.
 */
/**
 * 다가붙는 모형 하나를 놓을 수 있는지 (돌격 8.7.7 4단계, 대열 정비): placed[0]이 대표 모형.
 * 판 위, 겹침 없음, 대표 모형의 대형 거리 안, 지형 위·다른 높이 금지, 대상이 아닌 적의 교전 범위 밖, 대형 연결선.
 * 놓을 수 있으면 null, 아니면 이유.
 */
function closeInProblem(game: Game, unit: Unit, placed: Model[], targets: Unit[], m: Model): PlacementCheck | null {
  const lead = placed[0]
  const others = game.units.filter((o) => o.uid !== unit.uid && o.onField && alive(o))
  const isTarget = (o: Unit) => targets.some((t) => t.uid === o.uid)
  if (!onBoard(game, m, unit.base)) return { ok: false, ko: '베이스 전체가 판 위에 있어야 해요.', en: 'The whole base must be on the table.' }
  if (placed.some((p) => baseDist(p, unit.base, m, unit.base) < -CONTACT) || others.some((o) => o.models.some((n) => baseDist(m, unit.base, n, o.base) < -CONTACT)))
    return { ok: false, ko: '다른 모형과 베이스가 겹쳐요.', en: 'Overlaps another model.' }
  if (!withinCohesion(unit, lead, m))
    return { ok: false, ko: `대표 모형의 ${cohesionOf(unit)}″ 안에 완전히 들어와야 해요.`, en: `Must be wholly within ${cohesionOf(unit)}″ of the leading model.` }
  // 지형 위에 걸치거나 대표 모형과 다른 높이(지붕/지면)에 놓을 수 없다
  if (!isFlying(unit) && (overlapsTerrain(game, unit, m) || standOn(game, m) !== standOn(game, lead)))
    return { ok: false, ko: '지형 위나 대표 모형과 다른 높이에는 놓을 수 없어요.', en: 'Cannot be set on terrain or at a different height from the leading model.' }
  if (!others.every((o) => o.side === unit.side || isTarget(o) || o.models.every((n) => baseDist(m, unit.base, n, o.base) >= ENGAGE)))
    return { ok: false, ko: '돌격 대상이 아닌 적의 교전 범위(1″) 안에는 놓을 수 없어요.', en: 'Cannot end within 1″ of an enemy unit that was not a charge target.' }
  // 대형 연결선 (4.4): 이미 놓은 모형 하나와 지형·다른 유닛 모형(붙을 적 제외)에 막히지 않는 선으로 이어진다
  if (!isFlying(unit) && !placed.some((p) => pathClear(game, unit, p, m) && others.every((o) => isTarget(o) || o.models.every((n) => segDist(p, m, n) >= innerR(o.base) - 0.02))))
    return { ok: false, ko: '지형이나 다른 유닛에 막혀 같은 유닛 모형과 대형으로 이어지지 않아요.', en: 'Blocked by terrain or another unit from linking to the rest of the unit.' }
  return null
}

const contactCache = new Map<string, Model[]>()
export function closeIn(game: Game, unit: Unit, newLead: Model, targets: Unit[], fixed: Model[], kind: 'charge' | 'pilein'): Model[] | null {
  const placed: Model[] = [newLead, ...fixed]
  const free = (m: Model) => !closeInProblem(game, unit, placed, targets, m)
  /** 베이스가 닿는 자리를 방향마다 찾는다 (원형·타원형 모두) */
  const contactSpots = (n: Model, nb: Base, steps: number): Model[] => {
    // 같은 모형·베이스·방향 수·회전이면 같은 자리 (돌격 자리 고르기가 같은 대상 둘레를 몇 번이고 다시 잰다)
    const ck = `${n.x},${n.y},${n.rot ?? ''}|${nb.a},${nb.b}|${unit.base.a},${unit.base.b}|${unit.r}|${newLead.rot ?? ''}|${steps}`
    const hit = contactCache.get(ck)
    if (hit) return hit
    const out: Model[] = []
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2
      const ux = Math.cos(a)
      const uy = Math.sin(a)
      let lo = 0
      let hi = unit.r + Math.max(nb.a, nb.b) + 0.5
      for (let i = 0; i < 16; i++) {
        const mid = (lo + hi) / 2
        if (baseDist({ ...newLead, x: n.x + ux * mid, y: n.y + uy * mid }, unit.base, n, nb) < 0.01) lo = mid
        else hi = mid
      }
      out.push({ id: 0, x: n.x + ux * hi, y: n.y + uy * hi, rot: newLead.rot })
    }
    if (contactCache.size > 20000) contactCache.clear()
    contactCache.set(ck, out)
    return out
  }
  const candidates: Model[] = targets.flatMap((t) => t.models.flatMap((n) => contactSpots(n, t.base, 36)))
  for (let ring = 1; ring <= 8; ring++) {
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * Math.PI * 2
      const rr = (unit.r + 0.05) * ring
      candidates.push({ id: 0, x: newLead.x + Math.cos(a) * rr, y: newLead.y + Math.sin(a) * rr, rot: newLead.rot })
    }
  }
  const targetGap = (m: Model) => Math.min(...targets.flatMap((t) => t.models.map((n) => baseDist(m, unit.base, n, t.base))))
  const fights = new Map<Model, boolean>()
  const fighting = (m: Model) => {
    let f = fights.get(m)
    if (f === undefined) fights.set(m, (f = targetGap(m) <= ENGAGE + EPS))
    return f
  }
  const score = (m: Model) => {
    const e = targetGap(m)
    const support = placed.some((p) => fighting(p) && baseDist(p, unit.base, m, unit.base) <= CONTACT)
    const rank =
      kind === 'charge' ? (e <= CONTACT ? 0 : e <= ENGAGE ? 1 : support ? 2 : 3) : e <= CONTACT ? 0 : support ? 1 : e <= ENGAGE ? 2 : 3
    return rank * 1000 + Math.max(0, e) * 10 + centerDist(m, newLead)
  }
  const fixedIds = new Set(fixed.map((m) => m.id))
  for (const m of unit.models) {
    if (m.id === newLead.id || fixedIds.has(m.id)) continue
    // 이미 놓은 모형에 붙는 자리도 후보에 넣는다 (지원열을 만들 수 있게)
    const all = [...candidates, ...placed.flatMap((p) => contactSpots(p, unit.base, 24))]
    // 대열 정비는 지금 자리에 그대로 두는 것도 (대형 안이면) 고를 수 있다
    if (kind === 'pilein') all.push({ ...m, id: 0 })
    let best: Model | null = null
    let bestScore = Infinity
    // 점수가 이미 찾은 것보다 나쁘면 놓을 수 있는지 볼 필요가 없다 (같은 답, 비싼 자리 검사를 덜 한다)
    for (const c of all) {
      const sc = score(c)
      if (sc >= bestScore || !free(c)) continue
      bestScore = sc
      best = c
    }
    if (!best) return null
    placed.push({ id: m.id, x: best.x, y: best.y, rot: newLead.rot })
  }
  return placed
}

/**
 * 돌격 뒤 직접 조정 (사람): 대표 모형을 누른 자리 가까이의 적법한 돌격 자리로 옮긴다 (돌격 굴림 거리·교전 범위·베이스 접촉 우선).
 * before는 돌격 이동 전 판. 나머지 모형은 그 자리 기준으로 다시 자동으로 다가붙는다. 안 되면 이유.
 */
export function chargeLeadAt(before: Game, uid: string, targetId: string | string[], distance: number, at: { x: number; y: number }): { models: Model[] } | PlacementCheck {
  const unit = before.units.find((u) => u.uid === uid)!
  const targets = (Array.isArray(targetId) ? targetId : [targetId]).map((t) => before.units.find((u) => u.uid === t)!)
  const poses = chargePoses(before, unit, targets, distance)
  if (!poses.length) return { ok: false, ko: '돌격 자리를 찾지 못했어요.', en: 'No charge position found.' }
  // 베이스 접촉이 가능하면 대표 모형은 베이스 접촉 자리에만 (8.7.7 4단계)
  const contact = poses[0].gap <= 0.03
  const pool = contact ? poses.filter((p) => p.gap <= 0.03) : poses
  const ranked = pool.map((p) => ({ p, d: Math.hypot(p.lead.x - at.x, p.lead.y - at.y) })).sort((a, b) => a.d - b.d)
  for (const { p, d } of ranked) {
    if (d > 1.2) break
    const models = closeIn(before, unit, p.lead, targets, [], 'charge')
    if (models) return { models }
  }
  if (targets.length > 1)
    return contact
      ? { ok: false, ko: `대표 모형은 돌격 거리 ${distance}″ 안에서 모든 대상과 베이스가 닿는 자리에만 놓을 수 있어요.`, en: `The leading model must be in base contact with every target, within ${distance}″.` }
      : { ok: false, ko: `대표 모형은 돌격 거리 ${distance}″ 안에서 모든 대상의 교전 범위(1″) 안에만 놓을 수 있어요.`, en: `The leading model must end within 1″ of every target, within ${distance}″.` }
  return contact
    ? { ok: false, ko: `대표 모형은 돌격 거리 ${distance}″ 안에서 대상과 베이스가 닿는 자리에만 놓을 수 있어요.`, en: `The leading model must be in base contact with the target, within ${distance}″.` }
    : { ok: false, ko: `대표 모형은 돌격 거리 ${distance}″ 안에서 대상의 교전 범위(1″) 안에만 놓을 수 있어요.`, en: `The leading model must end within 1″ of the target, within ${distance}″.` }
}

/**
 * 돌격 뒤 직접 조정 (사람): 나머지 모형 하나(index ≥ 1)를 누른 자리에 놓는다. 겹치면 가까운 빈자리로 조금 밀어 본다.
 * game은 돌격 이동을 마친 판 (models가 지금 자리).
 */
export function chargeRestAt(game: Game, uid: string, targetId: string | string[], models: Model[], index: number, at: { x: number; y: number }): { models: Model[] } | (PlacementCheck & { bad: Model }) {
  const unit = game.units.find((u) => u.uid === uid)!
  const targets = (Array.isArray(targetId) ? targetId : [targetId]).map((t) => game.units.find((u) => u.uid === t)!)
  const placed = models.filter((_, i) => i !== index)
  const base: Model = { ...models[index], x: at.x, y: at.y, rot: models[0].rot }
  const first = closeInProblem(game, unit, placed, targets, base)
  if (!first) return { models: models.map((m, i) => (i === index ? base : m)) }
  // 누른 자리 둘레를 가까운 곳부터 (적 모형 위를 누르면 그 모형과 베이스가 닿는 자리가 된다)
  for (let r = 0.05; r <= 1.0 + EPS; r += 0.05) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.05))
    let best: Model | null = null
    let bestGap = Infinity
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2
      const m: Model = { ...base, x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }
      if (closeInProblem(game, unit, placed, targets, m)) continue
      const gap = Math.min(...targets.flatMap((tu) => tu.models.map((t) => baseDist(m, unit.base, t, tu.base))))
      if (gap < bestGap) {
        bestGap = gap
        best = m
      }
    }
    if (best) return { models: models.map((m, i) => (i === index ? best! : m)) }
  }
  return { ...first, bad: base }
}

/** 대열 정비 (8.8.1 1단계) 거리 */
export const PILE_IN = 3

const inBaseContact = (game: Game, unit: Unit, m: Model) =>
  engagedWith(game, unit).some((e) => e.models.some((n) => baseDist(m, unit.base, n, e.base) <= CONTACT))

/** 대열 정비에 쓸 수 있는 대표 모형: 적과 베이스 접촉 중인 모형은 그 자리에 고정돼 움직일 수 없다 */
export function pileInMovable(game: Game, unit: Unit, m: Model): boolean {
  return !pileInBlocked(unit) && !inBaseContact(game, unit, m)
}

/** 공성 모드(11장 SIEGE MODE)인 유닛은 대열 정비를 할 수 없다 */
export const pileInBlocked = (unit: Unit): boolean => !!unit.statuses?.includes('SIEGE MODE')

/**
 * 대열 정비 대표 모형 검사 (8.8.1 1단계): 최대 3″, 끝났을 때 교전 중인 유닛에 이전보다 가까이,
 * 새 적 유닛과 교전 금지, 겹침 금지. unit.models[0]이 고른 대표 모형(옮기기 전).
 */
export function checkPileInLead(game: Game, unit: Unit, to: Model): PlacementCheck {
  const from = unit.models[0]
  const engaged = engagedWith(game, unit)
  if (pileInBlocked(unit)) return { ok: false, ko: '공성 모드에서는 대열 정비를 할 수 없어요.', en: 'A unit in Siege Mode cannot pile in.' }
  if (!pileInMovable(game, unit, from)) return { ok: false, ko: '적과 베이스가 닿아 있는 모형은 그 자리에 고정돼 움직일 수 없어요.', en: 'A model in base contact with an enemy is locked in place.' }
  if (maxTravel(from, to, unit.base) > PILE_IN + EPS) return { ok: false, ko: `대열 정비는 최대 ${PILE_IN}″까지예요.`, en: `Pile-in is at most ${PILE_IN}″.` }
  const gap = (m: Model) => Math.min(...engaged.flatMap((e) => e.models.map((n) => baseDist(m, unit.base, n, e.base))))
  const blocker = pathBlocker(game, unit, from, to)
  if (blocker) return blocker
  if (!isFlying(unit) && (overlapsTerrain(game, unit, to) || standOn(game, to) !== standOn(game, from) || !pathClear(game, unit, from, to)))
    return { ok: false, ko: '대열 정비로 지형을 넘거나 지형 위에 설 수 없어요.', en: 'Pile-in cannot cross or end on terrain.' }
  if (gap(to) >= gap(from) - EPS) return { ok: false, ko: '대표 모형은 교전 중인 적에게 전보다 가까워져야 해요.', en: 'The leading model must end closer to the enemy it is engaged with.' }
  for (const o of game.units) {
    if (o.uid === unit.uid || !o.onField || !alive(o)) continue
    for (const n of o.models) {
      const d = baseDist(to, unit.base, n, o.base)
      if (d < -CONTACT) return { ok: false, ko: '다른 모형과 베이스가 겹쳐요.', en: 'Overlaps another model.' }
      if (o.side !== unit.side && !isFlying(o) && !engaged.some((e) => e.uid === o.uid) && d < ENGAGE)
        return { ok: false, ko: '대열 정비로 새 적 유닛과 교전할 수는 없어요.', en: 'Pile-in cannot engage a new enemy unit.' }
    }
  }
  if (!onBoard(game, to, unit.base)) return { ok: false, ko: '베이스 전체가 판 위에 있어야 해요.', en: 'The whole base must be on the table.' }
  if (unit.models.slice(1).some((m) => inBaseContact(game, unit, m) && baseDist(to, unit.base, m, unit.base) < -CONTACT))
    return { ok: false, ko: '그 자리에 고정된 같은 유닛 모형과 베이스가 겹쳐요.', en: 'Overlaps a model of the same unit that is locked in place.' }
  // 적과 붙어 고정된 모형도 새 대표 모형의 대형 거리 안이어야 한다 (4.4)
  if (unit.models.slice(1).some((m) => inBaseContact(game, unit, m) && !withinCohesion(unit, to, m)))
    return { ok: false, ko: `적과 붙어 고정된 모형이 대표 모형의 ${cohesionOf(unit)}″ 밖으로 벗어나요.`, en: `A model locked in base contact would be outside ${cohesionOf(unit)}″ of the leading model.` }
  return { ok: true }
}

/**
 * 대표 모형이 곧은 길로 가는 동안 적 모형이나 다른 유닛 모형을 통과하는지 (8.5.3 1단계).
 * 같은 유닛 모형은 통과할 수 있다. 지상과 공중은 서로 베이스가 없는 것처럼 지나간다. 통과하면 이유를 돌려준다.
 */
export function pathBlocker(game: Game, unit: Unit, from: Model, to: Model): PlacementCheck | null {
  const len = Math.hypot(to.x - from.x, to.y - from.y)
  const steps = Math.max(1, Math.ceil(len / 0.1))
  const r0 = from.rot ?? 0
  const r1 = to.rot ?? r0
  for (let i = 1; i < steps; i++) {
    const k = i / steps
    const m: Model = { ...from, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, rot: r0 + (r1 - r0) * k }
    for (const o of game.units) {
      if (o.uid === unit.uid || !o.onField || !alive(o) || isFlying(o) !== isFlying(unit)) continue
      if (o.models.some((n) => baseDist(m, unit.base, n, o.base) < -CONTACT))
        return o.side === unit.side
          ? { ok: false, ko: '대표 모형은 다른 유닛의 아군 모형을 통과할 수 없어요.', en: 'The leading model cannot pass through models of another friendly unit.' }
          : { ok: false, ko: '대표 모형은 적 모형을 통과할 수 없어요.', en: 'The leading model cannot pass through enemy models.' }
    }
  }
  return null
}

/** 대열 정비 뒤 유닛 전체 자리 (unit.models[0]이 고른 대표 모형). 나머지는 자동으로 다가붙는다 */
export function pileInPlacement(game: Game, unit: Unit, to: Model): Model[] | null {
  const engaged = engagedWith(game, unit)
  const fixed = unit.models.slice(1).filter((m) => inBaseContact(game, unit, m))
  const out = closeIn(game, unit, { ...to, id: unit.models[0].id }, engaged, fixed, 'pilein')
  if (!out) return null
  return checkPlacement(game, unit, out, engaged).ok ? out : null
}

/** 근접전 공격 모형 (8.8.1 2단계): 전투열(적 1″ 이내) + 지원열(전투열 아군과 베이스 접촉) */
/**
 * 충격을 줄 수 있는 대상 (11장 IMPACT, 8.7.7 예시): 모형마다 전투열(교전 범위 안)이거나 지원열(그 대상과 전투열인 아군과 베이스 접촉)인 대상 uid들.
 * 한 대상과만 교전 중인 모형은 그 대상에게, 여러 대상과 교전 중인 모형은 플레이어가 나눈다.
 */
export function impactReach(unit: Unit, targets: Unit[]): string[][] {
  const fightsWith = (m: Model, e: Unit) => e.models.some((n) => baseDist(m, unit.base, n, e.base) <= ENGAGE + EPS)
  const fighting = unit.models.map((m) => targets.filter((e) => fightsWith(m, e)).map((e) => e.uid))
  return unit.models.map((m, i) => {
    if (fighting[i].length) return fighting[i]
    const via = new Set<string>()
    unit.models.forEach((f, j) => {
      if (j !== i && fighting[j].length && baseDist(m, unit.base, f, unit.base) <= CONTACT) for (const t of fighting[j]) via.add(t)
    })
    return targets.filter((t) => via.has(t.uid)).map((t) => t.uid)
  })
}

export function meleeAttackers(game: Game, unit: Unit, target?: Unit): number {
  return meleeAttackerIds(game, unit, target).length
}

/** 근접 공격할 수 있는 모형 id: 대상과 교전 범위 안(전투 대열) + 그 모형과 베이스가 닿은 같은 유닛 모형(지원 대열) (8.8.1 2·4단계) */
export function meleeAttackerIds(game: Game, unit: Unit, target?: Unit): number[] {
  const enemies = target ? [target] : engagedWith(game, unit)
  const fighting = unit.models.filter((m) => enemies.some((e) => e.models.some((n) => baseDist(m, unit.base, n, e.base) <= ENGAGE + EPS)))
  const support = unit.models.filter((m) => !fighting.includes(m) && fighting.some((f) => baseDist(m, unit.base, f, unit.base) <= CONTACT))
  return [...fighting, ...support].map((m) => m.id)
}

/** 이번 활성화에 아직 근접 공격하지 않은 모형 중 이 적을 칠 수 있는 모형 (8.8.1 4단계). armed: 그 무기를 든 모형 id만 */
export function freshMeleeIds(game: Game, unit: Unit, target: Unit, armed?: number[]): number[] {
  const done = new Set(unit.meleeDone ?? [])
  return meleeAttackerIds(game, unit, target).filter((id) => !done.has(id) && (!armed || armed.includes(id)))
}


/**
 * 한 모형을 놓을 자리 검사 (8.5.3 2단계): 판 위, 이미 놓은 같은 유닛 모형·다른 모형과 겹치지 않음,
 * 적 지상 모형의 교전 범위(1″) 밖. lead를 주면 대표 모형의 대형 거리 안이어야 한다(4.4).
 */
/** clear: 전개 경로가 '어떤 모형도 적 모형 X″ 안에 놓을 수 없다'일 때 (잠복 기습·옆 경계·신속 증원) — 대표 모형만이 아니라 나머지 모형도 */
export function checkModelSpot(game: Game, unit: Unit, placed: Model[], m: Model, lead?: Model, clear?: number): PlacementCheck {
  if (!onBoard(game, m, unit.base)) return { ok: false, ko: '베이스 전체가 판 위에 있어야 해요.', en: 'The whole base must be on the table.' }
  if (clear !== undefined && game.units.some((e) => e.side !== unit.side && e.onField && alive(e) && e.models.some((n) => baseDist(m, unit.base, n, e.base) <= clear + 1e-6)))
    return { ok: false, ko: `적 모형 ${clear}″ 안에는 놓을 수 없어요.`, en: `Not within ${clear}″ of an enemy model.` }
  if (lead && !withinCohesion(unit, lead, m))
    return { ok: false, ko: `대표 모형의 ${cohesionOf(unit)}″ 안에 완전히 들어와야 해요.`, en: `Must be wholly within ${cohesionOf(unit)}″ of the leading model.` }
  const R = boundR(unit.base)
  const far = (n: Model, nb: Base, d: number) => Math.hypot(m.x - n.x, m.y - n.y) - R - boundR(nb) >= d
  if (placed.some((p) => !far(p, unit.base, 0) && baseDist(p, unit.base, m, unit.base) < -CONTACT)) return { ok: false, ko: '같은 유닛 모형과 베이스가 겹쳐요.', en: 'Overlaps a model of the same unit.' }
  if (overlapsTerrain(game, unit, m)) return { ok: false, ko: '지형 위에는 놓을 수 없어요 (크기 0·1 지형, 지나갈 수 없는 지형, 지붕 가장자리).', en: 'Cannot be set on that terrain (Size 0-1, impassable, or a roof edge).' }
  if (placed.length && !placed.some((p) => linkClear(game, unit, p, m)))
    return { ok: false, ko: '대형 연결선이 지형이나 다른 유닛 모형에 막혀요 (4.4).', en: 'Coherency Link blocked by terrain or another unit (4.4).' }
  for (const o of game.units) {
    if (o.uid === unit.uid || !o.onField || !alive(o)) continue
    for (const n of o.models) {
      if (far(n, o.base, ENGAGE)) continue
      const d = baseDist(m, unit.base, n, o.base)
      if (d < -CONTACT) return { ok: false, ko: '다른 모형과 베이스가 겹쳐요.', en: 'Overlaps another model.' }
      if (o.side !== unit.side && !isFlying(o) && !isFlying(unit) && d < ENGAGE)
        return { ok: false, ko: '적 모형의 교전 범위(1″) 안에는 놓을 수 없어요.', en: 'Cannot be placed within 1″ of an enemy model.' }
    }
  }
  return { ok: true }
}

/**
 * 진출 방향 앞쪽부터 채우는 대형 (8.5.3): 나머지 모형은 대표 모형의 대형 거리 안이면 어디든 놓을 수 있으니,
 * 가는 방향 끝에 둘수록 다음 이동을 더 앞에서 시작한다. 앞줄부터, 같은 줄은 진행선에 가까운 자리부터.
 * 모두 놓지 못하면 null
 */
/** 같은 방향의 같은 베이스끼리 겹치는지: 짧은 축을 늘리면 둘 다 반지름 a인 원이 된다 (빠른 정확 판정) */
function sameBaseOverlap(b: Base, p: Model, q: Model): boolean {
  const c = Math.cos(p.rot ?? 0)
  const n = Math.sin(p.rot ?? 0)
  const dx = q.x - p.x
  const dy = q.y - p.y
  const lx = dx * c + dy * n
  const ly = (-dx * n + dy * c) * (b.a / b.b)
  return Math.hypot(lx, ly) < 2 * b.a - CONTACT
}

const cohesionSpots = new Map<string, { dx: number; dy: number }[][]>()

export function forwardFormation(game: Game, unit: Unit, lead: Model, dir: { x: number; y: number }): Model[] | null {
  const L = Math.hypot(dir.x, dir.y) || 1
  const ux = dir.x / L
  const uy = dir.y / L
  const row = 2 * innerR(unit.base) * 0.5
  // 대형 거리 안인지는 대표 모형과의 상대 위치로만 정해지니, 상대 자리 목록을 한 번만 만들어 둔다
  const ck = `${unit.base.a},${unit.base.b},${cohesionOf(unit)},${(lead.rot ?? 0).toFixed(4)}`
  let sets = cohesionSpots.get(ck)
  if (!sets) {
    const origin: Model = { id: 0, x: 0, y: 0, rot: lead.rot }
    sets = candidateSets(unit, origin).map((spots) => spots.filter((m) => withinCohesion(unit, origin, m)).map((m) => ({ dx: m.x, dy: m.y })))
    cohesionSpots.set(ck, sets)
  }
  for (const rel of sets) {
    const spots = rel.map((r) => ({ id: 0, x: lead.x + r.dx, y: lead.y + r.dy, rot: lead.rot }))
    const key = (m: Model) => {
      const f = (m.x - lead.x) * ux + (m.y - lead.y) * uy
      const side = Math.abs(-(m.x - lead.x) * uy + (m.y - lead.y) * ux)
      return { band: Math.round(f / row), side }
    }
    const sorted = spots.map((m) => ({ m, k: key(m) })).sort((a, b) => b.k.band - a.k.band || a.k.side - b.k.side).map((x) => x.m)
    const out: Model[] = [lead]
    for (const sp of sorted) {
      if (out.length >= unit.models.length) break
      const m = { id: unit.models[out.length].id, x: sp.x, y: sp.y, rot: lead.rot }
      if (out.some((o) => sameBaseOverlap(unit.base, o, m))) continue
      if (checkModelSpot(game, unit, [], m).ok && out.some((p) => linkClear(game, unit, p, m))) out.push(m)
    }
    if (out.length >= unit.models.length) return out
  }
  return null
}

/** 남은 모형을 대표 모형 가까운 적법한 자리부터 채운다. 자리가 모자라면 놓은 만큼만 돌려준다 */
/**
 * 멀리 누른 쪽으로 유닛을 최대한 펼친다: 맨 앞 모형을 대표 모형의 대형 거리 끝(toward 쪽)에 두고,
 * 나머지는 대표 모형과 맨 앞 모형 사이 가운데에 가까운 자리부터 놓는다. 다 못 놓으면 null
 */
export function stretchRest(game: Game, unit: Unit, lead: Model, toward: { x: number; y: number }, route?: { x: number; y: number }[], clear?: number): Model[] | null {
  if (unit.models.length < 2) return [lead]
  const d0 = Math.hypot(toward.x - lead.x, toward.y - lead.y)
  if (d0 < EPS) return null
  const accept = (m: Model, chosen: Model[]) => checkModelSpot(game, unit, chosen, m, lead, clear).ok
  // 나머지를 다 못 놓으면 맨 앞 모형을 조금씩 당겨 다시 (몇 번만)
  let tries = 0
  // 맨 앞 모형은 대표 모형에서 누른 곳으로 지형을 돌아가는 길 위에 (대형 연결선이 막히면 아래에서 당겨진다)
  const path = route ?? [lead, toward]
  for (let d = cohesionOf(unit) + boundR(unit.base); d > 2 * unit.r && tries < 6; d -= 0.05) {
    const at = alongRoute(path, Math.min(d, routeLength(path)))
    if (Math.hypot(at.p.x - lead.x, at.p.y - lead.y) < 2 * unit.r) break
    const front: Model = { id: unit.models[1].id, x: at.p.x, y: at.p.y, rot: lead.rot }
    if (!withinCohesion(unit, lead, front) || !accept(front, [lead])) continue
    const mid = { x: (lead.x + front.x) / 2, y: (lead.y + front.y) / 2 }
    const out = packRest(unit, [lead, front], accept, mid)
    if (out.length >= unit.models.length) return out
    tries++
    d -= 0.25
  }
  return null
}

export function autoPlaceRest(game: Game, unit: Unit, placed: Model[], toward?: { x: number; y: number }, clear?: number): Model[] {
  if (!placed[0]) return placed
  return packRest(unit, placed, (m, chosen) => checkModelSpot(game, unit, chosen, m, placed[0], clear).ok, toward)
}
