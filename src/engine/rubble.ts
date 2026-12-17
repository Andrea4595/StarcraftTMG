/**
 * 잔해 부수기 (마 사라 폐허 테마). 규칙서에는 부술 수 있는 지형이 없어 이 앱이 정한 규칙이다 (사용자 아이디어 2026-12-17: 크기 2, 체력 1인 장애물).
 * - 잔해는 크기 2 지형이다: 지나갈 수 없고 시야를 막는다.
 * - 공세 단계에 교전 중이 아닌 유닛이 일반 행동 대신 잔해 하나를 공격할 수 있다. 원거리 무기는 사거리 안에서 잔해가 보이는 모형, 근접 무기는 잔해 1″ 안 모형이 굴린다.
 * - 명중 굴림만 한다 (방어·회피 없음). 하나라도 명중하면 피해 1로 체력 1을 잃어 잔해가 없어진다.
 */
import type { Rule, WeaponProfile } from '../types'
import { parseTarget } from '../roster/combatCalc'
import { maxRange, hasKeyword } from './attack'
import { addLog, d6, weaponsFor } from './game'
import { alive, isEngaged, isFlying, ENGAGE } from './geometry'
import { hasStatus } from './abilities'
import { engineRng } from './rng'
import { blocksMove, edgeDist, polyDist, removeTerrain, segPolyDist, standOn, terrainOf, pointInPoly, type Pt, type Terrain } from './terrain'
import type { Game, Model, Rng, Unit } from './types'

export interface RubbleShot {
  terrain: Terrain
  weapon: WeaponProfile
  /** 굴리는 주사위 수 */
  dice: number
  hit: number
}

/** 다각형 테두리에서 p에 가장 가까운 점 */
function nearestOn(p: Pt, poly: Pt[]): Pt {
  let best = poly[0]
  let bd = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]
    const b = poly[i]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const L = dx * dx + dy * dy
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0
    const c = { x: a.x + dx * t, y: a.y + dy * t }
    const d = Math.hypot(c.x - p.x, c.y - p.y)
    if (d < bd) {
      bd = d
      best = c
    }
  }
  return best
}

/** 모형에서 잔해가 보이는지: 잔해의 가장 가까운 점까지 선이 다른 시야를 막는 지형(크기 2 이상·부쉬)을 지나지 않는다 */
function seesRubble(g: Game, u: Unit, m: Model, t: Terrain): boolean {
  if (isFlying(u)) return true
  const q = nearestOn(m, t.poly)
  const on = standOn(g, m)
  return terrainOf(g).every((o) => o === t || o === on || (o.size < 2 && o.kind !== 'grass') || segPolyDist(m, q, o.poly) > 1e-6)
}

const perModel = (w: WeaponProfile) => (typeof w.stat.roa === 'number' ? w.stat.roa : Number(/\d+/.exec(w.stat.roa)?.[0] ?? 1) || 1)

/** 이 유닛이 부술 수 있는 잔해와 쓸 무기 (잔해마다 기대 명중이 가장 큰 무기) */
export function rubbleShots(g: Game, u: Unit): RubbleShot[] {
  if (g.phase !== 'assault' || !u.onField || !alive(u) || isEngaged(g, u) || hasStatus(u, 'BURROWED')) return []
  const rubble = terrainOf(g).filter((t) => t.kind === 'rubble')
  if (!rubble.length) return []
  const out: RubbleShot[] = []
  const ws = [...weaponsFor(u, 'Assault'), ...weaponsFor(u, 'Combat')].filter((w) => w.stat.tgt !== 'Flying')
  for (const t of rubble) {
    let best: RubbleShot | null = null
    for (const w of ws) {
      const melee = w.stat.rng === 'E'
      const reach = melee ? ENGAGE : maxRange(w)
      const models = u.models.filter((m) => polyDist(m, t.poly) - u.r <= reach + 1e-6 && (melee || hasKeyword(w, 'INDIRECT FIRE') || seesRubble(g, u, m, t)))
      if (!models.length) continue
      const hit = parseTarget(w.stat.hit) ?? 4
      const dice = models.length * perModel(w)
      const p = 1 - ((hit - 1) / 6) ** dice
      if (!best || p > 1 - ((best.hit - 1) / 6) ** best.dice) best = { terrain: t, weapon: w, dice, hit }
    }
    if (best) out.push(best)
  }
  return out
}

/** 잔해 부수기를 굴린다. 하나라도 명중하면 잔해가 없어진다 */
export function smashRubble(g: Game, u: Unit, shot: RubbleShot, rng: Rng = engineRng): Game {
  const dice = Array.from({ length: shot.dice }, () => d6(rng))
  const hits = dice.filter((v) => v >= shot.hit).length
  const w = shot.weapon.name
  if (hits > 0)
    return addLog(
      removeTerrain(g, [shot.terrain.id]),
      u.side,
      `${u.card.name.ko} ${w.ko}(으)로 잔해 부수기: 명중 ${hits}/${shot.dice} (${shot.hit}+) → 잔해가 무너졌다`,
      `${u.card.name.en} smashes rubble with ${w.en}: ${hits}/${shot.dice} hits (${shot.hit}+) → rubble destroyed`,
    )
  return addLog(g, u.side, `${u.card.name.ko} ${w.ko}(으)로 잔해 부수기: 명중 0/${shot.dice} (${shot.hit}+) → 잔해가 버텼다`, `${u.card.name.en} tries to smash rubble with ${w.en}: 0/${shot.dice} hits (${shot.hit}+), rubble holds`)
}

/** 화면에 쓸 잔해 위치 설명: 유닛에서 거리 */
export function rubbleLabel(u: Unit, shot: RubbleShot): Rule {
  const d = Math.max(0, Math.min(...u.models.map((m) => polyDist(m, shot.terrain.poly) - u.r)))
  const p = 1 - ((shot.hit - 1) / 6) ** shot.dice
  return {
    ko: `${d.toFixed(1)}″ 거리 · ${shot.weapon.name.ko} ${shot.dice}개 ${shot.hit}+ · 부술 확률 ${Math.round(p * 100)}%`,
    en: `${d.toFixed(1)}″ away · ${shot.weapon.name.en} ${shot.dice} dice ${shot.hit}+ · ${Math.round(p * 100)}% to destroy`,
  }
}

/**
 * 자동 상대가 잔해를 부술 만한지: 잔해가 막고 있는 적이 사거리 안에 있거나, 유닛에서 가장 가까운 남의 마커로 가는 길을 막으면.
 * 쏠 대상이 있으면 사격 쪽이 더 크게 쳐진다
 */
export function rubbleWeight(g: Game, u: Unit, shot: RubbleShot): number {
  const t = shot.terrain
  const p = 1 - ((shot.hit - 1) / 6) ** shot.dice
  const at = u.models[0]
  const foes = g.units.filter((e) => e.side !== u.side && e.onField && alive(e))
  // 잔해 너머 적: 사거리 안인데 잔해가 그 사이를 막는다
  const range = Math.max(0, ...weaponsFor(u, 'Assault').map((w) => maxRange(w)))
  const screened = foes.some((e) => e.models.some((m) => Math.hypot(m.x - at.x, m.y - at.y) <= range + 2 && segPolyDist(at, m, t.poly) < 1e-6))
  // 가는 길: 우리 편이 갖지 않은 가장 가까운 마커
  const goals = g.config.markers.filter((mk) => g.markerControl[mk.n] !== u.side)
  const goal = goals.length ? goals.reduce((a, b) => (Math.hypot(b.x - at.x, b.y - at.y) < Math.hypot(a.x - at.x, a.y - at.y) ? b : a)) : null
  const inWay = !!goal && segPolyDist(at, goal, t.poly) < 1 && !pointInPoly(goal, t.poly) && edgeDist(at, t.poly) < 8
  const blocking = blocksMove(t)
  return p * ((screened ? 2.5 : 0) + (inWay && blocking ? 1.2 : 0))
}
