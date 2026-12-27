/**
 * 전장 거리 재기 (기본 규칙서 4.1): 모형은 베이스의 가장 가까운 지점끼리, 토큰·마커는 가장 가까운 가장자리까지,
 * 고도는 무시하고 위에서 내려다본 수평 거리로 잰다. 판 그림과 상관없는 계산만 둔다 (테스트용).
 */
import { MARKER_R, alive, baseDist, isRound, rimPoint, sdPoint, unitDist, type Base, type Game, type Pt, type Unit } from '../engine'
import { ROUND_TOKEN_R, isLongToken, LONG_BASE } from '../engine/tokenShape'

/** 잰 끝 한쪽: 모형(uid·id)·토큰(번호)·임무 마커(번호)는 그 자리를 다시 찾아 움직이면 따라가고, 빈 땅은 그 점 */
export type RulerEnd =
  | { kind: 'model'; uid: string; id: number }
  | { kind: 'token'; idx: number }
  | { kind: 'marker'; n: number }
  | { kind: 'point'; x: number; y: number }

/** 끝을 지금 판 위의 모양으로 (중심·방향·베이스). 사라졌으면 null */
export interface RulerShape {
  x: number
  y: number
  rot?: number
  base: Base
  /** 화면에 쓸 이름 (빈 땅은 없음) */
  unit?: Unit
  label?: { ko: string; en: string } | null
}

const POINT: Base = { a: 0, b: 0 }

export function resolveEnd(game: Game, e: RulerEnd): RulerShape | null {
  if (e.kind === 'point') return { x: e.x, y: e.y, base: POINT }
  if (e.kind === 'model') {
    const u = game.units.find((u) => u.uid === e.uid)
    const m = u?.onField && alive(u) ? u.models.find((m) => m.id === e.id) : undefined
    return u && m ? { x: m.x, y: m.y, rot: m.rot, base: u.base, unit: u } : null
  }
  if (e.kind === 'token') {
    const t = (game.tokens ?? [])[e.idx]
    if (!t) return null
    return isLongToken(t) ? { x: t.x, y: t.y, rot: t.rot, base: LONG_BASE, label: { ko: '토큰', en: 'Token' } } : { x: t.x, y: t.y, base: { a: ROUND_TOKEN_R, b: ROUND_TOKEN_R }, label: { ko: '토큰', en: 'Token' } }
  }
  const mk = game.config.markers.find((m) => m.n === e.n)
  return mk ? { x: mk.x, y: mk.y, base: { a: MARKER_R, b: MARKER_R }, label: { ko: `마커 ${mk.n}`, en: `Marker ${mk.n}` } } : null
}

/**
 * 누른 자리에서 잴 끝을 고른다: 모형 → 토큰 → 임무 마커 → 빈 땅 순서.
 * tol: 베이스 밖으로 이만큼(인치) 빗나가도 그것을 누른 것으로 본다 (터치는 손가락 끝만큼)
 */
export function pickEnd(game: Game, p: Pt, tol: number): RulerEnd {
  let best: { e: RulerEnd; d: number } | null = null
  for (const u of game.units) {
    if (!u.onField || !alive(u)) continue
    for (const m of u.models) {
      const d = sdPoint(p.x, p.y, m, u.base)
      if (d <= tol && (!best || d < best.d)) best = { e: { kind: 'model', uid: u.uid, id: m.id }, d }
    }
  }
  if (best) return best.e
  ;(game.tokens ?? []).forEach((_t, idx) => {
    const s = resolveEnd(game, { kind: 'token', idx })
    if (!s) return
    const d = sdPoint(p.x, p.y, s, s.base)
    if (d <= tol && (!best || d < best.d)) best = { e: { kind: 'token', idx }, d }
  })
  if (best) return (best as { e: RulerEnd }).e
  for (const mk of game.config.markers) {
    const d = Math.hypot(p.x - mk.x, p.y - mk.y) - MARKER_R
    if (d <= tol && (!best || d < best.d)) best = { e: { kind: 'marker', n: mk.n }, d }
  }
  if (best) return (best as { e: RulerEnd }).e
  return { kind: 'point', x: p.x, y: p.y }
}

export const sameEnd = (a: RulerEnd, b: RulerEnd) => JSON.stringify(a) === JSON.stringify(b)

/** 두 모양 사이 거리 (가장 가까운 가장자리끼리, 맞닿거나 겹치면 0) */
export function shapeDist(a: RulerShape, b: RulerShape): number {
  return Math.max(0, baseDist(a, a.base, b, b.base))
}

/** 테두리 위 점들 (점이면 중심 하나) */
function rim(s: RulerShape, n: number): Pt[] {
  if (s.base.a === 0 && s.base.b === 0 && s.base.arm === undefined) return [{ x: s.x, y: s.y }]
  return Array.from({ length: n }, (_, k) => rimPoint(s, s.base, (k * Math.PI * 2) / n))
}

/** 점에서 모양 테두리의 가장 가까운 점 */
function nearestOn(s: RulerShape, p: Pt): Pt {
  if (isRound(s.base)) {
    const d = Math.hypot(p.x - s.x, p.y - s.y)
    if (d < 1e-9 || s.base.a === 0) return { x: s.x, y: s.y }
    return { x: s.x + ((p.x - s.x) / d) * s.base.a, y: s.y + ((p.y - s.y) / d) * s.base.a }
  }
  let best = { x: s.x, y: s.y }
  let bd = Infinity
  for (const q of rim(s, 144)) {
    const d = Math.hypot(q.x - p.x, q.y - p.y)
    if (d < bd) {
      bd = d
      best = q
    }
  }
  return best
}

/** 두 모양에서 서로 가장 가까운 두 점 (줄 그리기용, 거리 수치는 shapeDist) */
export function nearestPair(a: RulerShape, b: RulerShape): [Pt, Pt] {
  if (isRound(a.base) && isRound(b.base)) return [nearestOn(a, b), nearestOn(b, a)]
  if (isRound(a.base)) {
    const q = nearestOn(b, a)
    return [nearestOn(a, q), q]
  }
  if (isRound(b.base)) {
    const q = nearestOn(a, b)
    return [q, nearestOn(b, q)]
  }
  let best: [Pt, Pt] = [{ x: a.x, y: a.y }, { x: b.x, y: b.y }]
  let bd = Infinity
  for (const p of rim(a, 96)) {
    const q = nearestOn(b, p)
    const d = Math.hypot(q.x - p.x, q.y - p.y)
    if (d < bd) {
      bd = d
      best = [p, q]
    }
  }
  return best
}

/**
 * 거리 글씨: 0.1″ 단위로 올려 쓴다. 그래서 'N″ 이내'를 볼 때 글씨가 N 이하면 실제로도 N 이하다
 * (5.96″는 6.0″, 6.04″는 6.1″). 맞닿으면 0″
 */
export function fmtInch(d: number): string {
  if (d <= 0.05) return '0″'
  return `${(Math.ceil(d * 10 - 1e-6) / 10).toFixed(1)}″`
}

/** 두 끝이 서로 다른 유닛의 모형이면, 유닛끼리 가장 가까운 모형 사이 거리와 그 두 모형 (고른 모형보다 가까울 때만) */
export function unitGap(a: RulerShape, b: RulerShape): { d: number; pair: [RulerShape, RulerShape] } | null {
  if (!a.unit || !b.unit || a.unit.uid === b.unit.uid) return null
  const ua = a.unit
  const ub = b.unit
  const d = unitDist(ua, ub)
  if (d >= shapeDist(a, b) - 0.05) return null
  let pair: [RulerShape, RulerShape] | null = null
  let bd = Infinity
  for (const m of ua.models)
    for (const n of ub.models) {
      const g = baseDist(m, ua.base, n, ub.base)
      if (g < bd) {
        bd = g
        pair = [{ x: m.x, y: m.y, rot: m.rot, base: ua.base, unit: ua }, { x: n.x, y: n.y, rot: n.rot, base: ub.base, unit: ub }]
      }
    }
  return pair ? { d: Math.max(0, d), pair } : null
}

/** 옮기는 중인 유닛의 유령 모형들 (놓을 자리 미리 보기·마우스를 올린 자리) */
export interface RulerGhost {
  unit: Unit
  models: { id: number; x: number; y: number; rot?: number }[]
}

/**
 * 잰 끝이 지금 옮기는 중인 유닛의 모형이면, 그 모형이 갈 자리(유령) 모양 (사용자 2026-12-27).
 * 그 모형의 유령이 아직 없으면 그 유닛의 첫 유령(대표 모형)으로 잰다. 유닛은 유령 자리로 바꾼 사본이라 유닛끼리 거리도 유령 기준이다.
 */
export function ghostEnd(game: Game, e: RulerEnd, ghosts: RulerGhost[]): RulerShape | null {
  if (e.kind !== 'model') return null
  const gs = ghosts.filter((g) => g.unit.uid === e.uid && g.models.length)
  if (!gs.length) return null
  const byId = new Map<number, RulerGhost['models'][number]>()
  for (const g of gs) for (const m of g.models) byId.set(m.id, m)
  const u = game.units.find((x) => x.uid === e.uid) ?? gs[0].unit
  const unit: Unit = { ...u, models: u.models.map((m) => (byId.has(m.id) ? { ...m, ...byId.get(m.id)! } : m)) }
  const m = byId.get(e.id) ?? gs[gs.length - 1].models[0]
  // 아직 제자리인 유령(움직이기 전 대표 모형 표시 등)이면 잴 것이 없다
  const now = u.models.find((x) => x.id === m.id)
  if (now && Math.abs(now.x - m.x) < 0.01 && Math.abs(now.y - m.y) < 0.01) return null
  return { x: m.x, y: m.y, rot: m.rot, base: u.base, unit }
}
