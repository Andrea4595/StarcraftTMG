/**
 * 템플릿 무기 (기본 규칙서 8.7.6). 규칙서에 크기가 숫자로 없어 가정값을 쓴다:
 * 폭발 템플릿(BT) 지름 5″, 화염 템플릿(FT) 길이 8″ · 좁은 끝 폭 1″ · 넓은 끝 폭 3″.
 * 덮였는지는 베이스가 템플릿에 조금이라도 걸리면 (8.7.6 3단계).
 */
import { baseDist } from './shape'
import { alive, isFlying } from './geometry'
import type { Game, Model, Unit } from './types'

export const BT_RADIUS = 2.5
export const FT_LENGTH = 8
export const FT_NARROW = 0.5
export const FT_WIDE = 1.5

export interface TemplateShape {
  kind: 'BT' | 'FT'
  /** BT: 중심. FT: 좁은 끝 중심 */
  x: number
  y: number
  /** FT 방향 (라디안) */
  dir?: number
}

/** 이 모형의 베이스가 템플릿에 걸리는지 */
export function covers(t: TemplateShape, unit: Unit, m: Model): boolean {
  if (t.kind === 'BT') return baseDist(m, unit.base, { x: t.x, y: t.y }, { a: BT_RADIUS, b: BT_RADIUS }) <= 1e-6
  // FT: 축을 따라 커지는 원들의 합으로 근사 (사다리꼴)
  const dir = t.dir ?? 0
  for (let s = 0; s <= FT_LENGTH; s += 0.25) {
    const r = FT_NARROW + ((FT_WIDE - FT_NARROW) * s) / FT_LENGTH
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
    const n = u.models.filter((m) => covers(t, u, m)).length
    if (n) out.push({ unit: u, n })
  }
  return out
}

/** 폭발 템플릿: 대상 모형 베이스를 최대한 덮도록 그 중심에 놓는다. 대상 유닛을 가장 많이 덮는 모형을 고른다 */
export function placeBlast(game: Game, target: Unit, groundOnly: boolean): { shape: TemplateShape; cover: { unit: Unit; n: number }[] } {
  let best: { shape: TemplateShape; cover: { unit: Unit; n: number }[]; main: number; friendly: number } | null = null
  for (const m of target.models) {
    const shape: TemplateShape = { kind: 'BT', x: m.x, y: m.y }
    const cover = coverage(game, shape, groundOnly)
    const main = cover.find((c) => c.unit.uid === target.uid)?.n ?? 0
    const friendly = cover.filter((c) => c.unit.side !== target.side).reduce((n, c) => n + c.n, 0)
    if (!best || main > best.main || (main === best.main && friendly < best.friendly)) best = { shape, cover, main, friendly }
  }
  return { shape: best!.shape, cover: best!.cover }
}

/** 화염 템플릿: 공격 모형 베이스 가장자리에서 대상 모형 쪽으로 */
export function placeFlamer(game: Game, attacker: Unit, from: Model, target: Unit, groundOnly: boolean): { shape: TemplateShape; cover: { unit: Unit; n: number }[] } {
  let best: { shape: TemplateShape; cover: { unit: Unit; n: number }[]; main: number } | null = null
  for (const m of target.models) {
    const dir = Math.atan2(m.y - from.y, m.x - from.x)
    const edge = attacker.base.a
    const shape: TemplateShape = { kind: 'FT', x: from.x + Math.cos(dir) * edge, y: from.y + Math.sin(dir) * edge, dir }
    const cover = coverage(game, shape, groundOnly).filter((c) => c.unit.uid !== attacker.uid)
    const main = cover.find((c) => c.unit.uid === target.uid)?.n ?? 0
    if (!best || main > best.main) best = { shape, cover, main }
  }
  return { shape: best!.shape, cover: best!.cover }
}
