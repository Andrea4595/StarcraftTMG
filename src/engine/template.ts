/**
 * 템플릿 무기 (기본 규칙서 8.7.6). 규칙서에 크기가 숫자로 없어 실물 템플릿을 잰 값을 쓴다:
 * 폭발 템플릿(BT) 지름 5″, 화염 템플릿(FT)은 물방울 모양 길이 8″ · 넓은 끝 폭 2.5″ (둥근 끝), 좁은 끝은 뾰족.
 * (사용자 2026-12-18: 실물을 재 보니 125mm / 205mm×61mm 정도라 인치 값으로 정함)
 * 덮였는지는 베이스가 템플릿에 조금이라도 걸리면 (8.7.6 3단계).
 */
import { baseDist } from './shape'
import { alive, isFlying } from './geometry'
import { segPolyDist, standOn } from './terrain'
import type { Game, Model, Unit } from './types'

/** BT 지름 5″ */
export const BT_RADIUS = 2.5
/** FT 총 길이 (좁은 끝 꼭짓점 ~ 둥근 끝) */
export const FT_LENGTH = 8
/** 좁은 끝 반폭 (거의 뾰족) */
export const FT_NARROW = 0.1
/** 넓은 끝 반폭 = 둥근 끝 반지름 */
export const FT_WIDE = 1.25
/** 둥근 끝 원의 중심까지 거리 */
export const FT_ROUND_AT = FT_LENGTH - FT_WIDE

/** FT 외곽선 (좁은 끝 중심이 원점, +x 방향): 그림용 */
export function ftOutline(): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [{ x: 0, y: FT_NARROW }]
  // 둥근 끝: 아래쪽에서 위쪽으로 반원보다 조금 큰 호 (접선과 이어지게)
  const tilt = Math.asin(Math.min(1, (FT_WIDE - FT_NARROW) / FT_ROUND_AT))
  for (let k = 0; k <= 24; k++) {
    const a = Math.PI / 2 + tilt - ((Math.PI + 2 * tilt) * k) / 24
    pts.push({ x: FT_ROUND_AT + Math.cos(a) * FT_WIDE, y: Math.sin(a) * FT_WIDE })
  }
  pts.push({ x: 0, y: -FT_NARROW })
  return pts
}

export interface TemplateShape {
  kind: 'BT' | 'FT'
  /** BT: 중심. FT: 좁은 끝 중심 */
  x: number
  y: number
  /** FT 방향 (라디안) */
  dir?: number
  /**
   * 무기 템플릿의 목표점 (대상 모형 베이스 중심, 8.7.6 1단계). 있으면 3단계 조건을 따진다:
   * 목표점과 같은 고도의 모형만, 선(BT: 목표점에서, FT: 공격 모형에서)이 크기 2 이상 지형에 막히지 않은 모형만.
   * 공중 모형은 어떤 고도에도 속하지 않아, 공중 대상의 템플릿만 공중 모형에 영향을 준다
   */
  at?: { x: number; y: number; air: boolean }
  /** FT: 선을 긋는 공격 모형 중심 */
  from?: { x: number; y: number }
}

const EPS = 1e-6

/** 덮인 모형이 무기 템플릿의 영향을 받는지 (8.7.6 3단계: 같은 고도, 크기 2 이상 지형에 막히지 않음) */
export function affected(game: Game, t: TemplateShape, unit: Unit, m: Model): boolean {
  if (!t.at) return true
  const air = isFlying(unit)
  if (air !== t.at.air) return false
  if (air) return true
  const level = standOn(game, t.at)
  if (standOn(game, m) !== level) return false
  const o = t.kind === 'FT' && t.from ? t.from : t.at
  const under = t.kind === 'FT' && t.from ? standOn(game, t.from) : level
  return (game.config.terrain ?? []).every((x) => x.size < 2 || x === level || x === under || segPolyDist(o, m, x.poly) > EPS)
}

/** 이 모형의 베이스가 템플릿에 걸리는지 */
export function covers(t: TemplateShape, unit: Unit, m: Model): boolean {
  if (t.kind === 'BT') return baseDist(m, unit.base, { x: t.x, y: t.y }, { a: BT_RADIUS, b: BT_RADIUS }) <= 1e-6
  // FT: 축을 따라 커지는 원들의 합으로 근사 (물방울: 뾰족한 끝에서 둥근 끝 원까지)
  const dir = t.dir ?? 0
  for (let s = 0; s <= FT_ROUND_AT + 1e-6; s += 0.2) {
    const r = FT_NARROW + ((FT_WIDE - FT_NARROW) * s) / FT_ROUND_AT
    const c = { x: t.x + Math.cos(dir) * s, y: t.y + Math.sin(dir) * s }
    if (baseDist(m, unit.base, c, { a: r, b: r }) <= 1e-6) return true
  }
  return false
}

/** 템플릿에 덮이는 유닛별 모형 수. 공중 유닛은 대상 특성이 지상뿐이면 빠진다 */
export function coverage(game: Game, t: TemplateShape, groundOnly: boolean): { unit: Unit; n: number }[] {
  const out: { unit: Unit; n: number }[] = []
  for (const u of game.units) {
    if (!u.onField || !alive(u) || (groundOnly && isFlying(u))) continue
    const n = u.models.filter((m) => covers(t, u, m) && affected(game, t, u, m)).length
    if (n) out.push({ unit: u, n })
  }
  return out
}

/** 사람이 고른 목표점 모형 (8.7.6 1단계): 그 모형이 후보(allowed: 사거리·시야 안 모형)에 있으면 그 모형만, 없으면 후보 전부 */
function aimed(target: Unit, aim?: number, allowed?: number[]): Model[] {
  const ok = allowed ? target.models.filter((x) => allowed.includes(x.id)) : target.models
  const pool = ok.length ? ok : target.models
  const m = aim === undefined ? undefined : pool.find((x) => x.id === aim)
  return m ? [m] : pool
}

/** 폭발 템플릿: 대상 모형 베이스를 최대한 덮도록 그 중심에 놓는다. aim이 없으면 대상 유닛을 가장 많이 덮는 모형을 고른다 */
export function placeBlast(game: Game, target: Unit, groundOnly: boolean, aim?: number, allowed?: number[]): { shape: TemplateShape; cover: { unit: Unit; n: number }[] } {
  let best: { shape: TemplateShape; cover: { unit: Unit; n: number }[]; main: number; friendly: number } | null = null
  for (const m of aimed(target, aim, allowed)) {
    const shape: TemplateShape = { kind: 'BT', x: m.x, y: m.y, at: { x: m.x, y: m.y, air: isFlying(target) } }
    const cover = coverage(game, shape, groundOnly)
    const main = cover.find((c) => c.unit.uid === target.uid)?.n ?? 0
    const friendly = cover.filter((c) => c.unit.side !== target.side).reduce((n, c) => n + c.n, 0)
    if (!best || main > best.main || (main === best.main && friendly < best.friendly)) best = { shape, cover, main, friendly }
  }
  return { shape: best!.shape, cover: best!.cover }
}

/**
 * 화염 템플릿 방향 (8.7.6 1단계): 좁은 끝이 공격 모형 베이스 가장자리에 붙고, 축이 목표점(대상 모형 베이스 중심)을 향한다.
 * skew(-1~1)는 좁은 끝을 가장자리를 따라 옮겨 축을 트는 정도: 1이면 축이 베이스에 접할 때까지 (축은 늘 목표점을 지난다).
 */
export function flamerSpot(from: { x: number; y: number }, r: number, at: { x: number; y: number }, skew = 0): { x: number; y: number; dir: number } {
  const wx = at.x - from.x
  const wy = at.y - from.y
  const d = Math.hypot(wx, wy)
  const base = Math.atan2(wy, wx)
  const s = Math.max(-1, Math.min(1, skew))
  if (d <= r + EPS || !s) return { x: from.x + Math.cos(base) * r, y: from.y + Math.sin(base) * r, dir: base }
  const dir = base + s * Math.asin(Math.min(1, r / d)) * 0.999
  const ux = Math.cos(dir)
  const uy = Math.sin(dir)
  // 목표점에서 축을 거꾸로 따라가다 베이스 가장자리에 닿는 첫 점
  const wu = wx * ux + wy * uy
  const t = wu - Math.sqrt(Math.max(0, wu * wu - (d * d - r * r)))
  return { x: at.x - ux * t, y: at.y - uy * t, dir }
}

/** 화염 템플릿: 공격 모형 베이스 가장자리에서 대상 모형(aim이 있으면 그 모형) 쪽으로 */
export function placeFlamer(game: Game, attacker: Unit, from: Model, target: Unit, groundOnly: boolean, aim?: number, skew = 0): { shape: TemplateShape; cover: { unit: Unit; n: number }[] } {
  let best: { shape: TemplateShape; cover: { unit: Unit; n: number }[]; main: number } | null = null
  for (const m of aimed(target, aim)) {
    const sp = flamerSpot(from, attacker.base.a, m, skew)
    const shape: TemplateShape = { kind: 'FT', x: sp.x, y: sp.y, dir: sp.dir, at: { x: m.x, y: m.y, air: isFlying(target) }, from: { x: from.x, y: from.y } }
    const cover = coverage(game, shape, groundOnly).filter((c) => c.unit.uid !== attacker.uid)
    const main = cover.find((c) => c.unit.uid === target.uid)?.n ?? 0
    if (!best || main > best.main) best = { shape, cover, main }
  }
  return { shape: best!.shape, cover: best!.cover }
}
