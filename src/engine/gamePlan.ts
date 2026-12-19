/**
 * 게임 플랜 (사용자 2026-12-20: 특정 전략을 염두에 두고 로스터 전체를 짠다). 두 로스터를 견줘 이 쪽이 어떻게 이길지 정하고,
 * 그에 맞춰 AI 손잡이(마커·돌격·사격 자리·노출)를 쪽 전체와 유닛마다 조금씩 바꾼다.
 *
 * - 마커 장악형 (hold): 인구수·버티는 힘이 상대보다 크다 → 마커 점수 ↑, 무리한 돌격 ↓, 맞을 자리 ↓
 * - 섬멸형 (kill): 화력이 상대보다 크다 → 근접 위주면 돌격 ↑, 사격 위주면 사격 자리 ↑, 마커 조금 ↓
 * - 하늘 장악 (air): 공중 유닛 화력이 크고 상대는 대공이 약하다 → 공중 유닛은 노출을 덜 신경 쓰고 앞으로
 * - 균형 (balanced): 뚜렷한 우위가 없으면 그대로
 * 유닛마다 맡을 일: 마커 지킴 (인구수 많고 단단한 유닛, 마커 수만큼) 마커 점수 ×1.5, 물렁한 사격 유닛은 마커 ×0.6
 *
 * 처음 부를 때의 로스터(예비 병력 포함)로 정하고 판 설정마다 기억한다. aiParam 'plan'이 0이면 쓰지 않는다.
 */
import { firepower, pAtLeast, prefersRanged } from './ai'
import { aiParam, type AiParams } from './aiParams'
import { contestsMarkers, currentSupply, weaponsFor } from './game'
import { alive, isFlying } from './geometry'
import { roleOf } from './roles'
import { parseTarget } from '../roster/combatCalc'
import type { Game, Side, Unit } from './types'
import type { Rule } from '../types'

export type PlanKind = 'hold' | 'kill' | 'air' | 'balanced'
type Knob = 'marker' | 'charge' | 'chargeThreat' | 'rangedPos' | 'meleePos' | 'exposure'

export interface GamePlan {
  kind: PlanKind
  /** 쪽 전체 배율 */
  mult: Partial<Record<Knob, number>>
  /** 유닛마다 배율 (uid → 손잡이 → 배율) */
  unit: Map<string, Partial<Record<Knob, number>>>
  /** 판단 근거 (기록·디버그용) */
  why: Rule
  /** 견준 수치 (이 쪽 ÷ 상대) */
  ratios: { firepower: number; supply: number; durability: number; airFp: number; enemyAA: number }
}

/** 버티는 힘: 체력 × 모형 ÷ 방어에 안 막힐 확률 (보호막 더함) */
function durability(u: Unit): number {
  const save = pAtLeast(parseTarget(u.card.stat.arm) ?? 7)
  const hp = u.card.stat.hp * u.models.length + (u.card.stat.shld ?? 0) * u.models.length
  return hp / Math.max(0.2, 1 - save)
}

const fpOf = (u: Unit) => Math.max(firepower(u, 'Assault'), firepower(u, 'Combat'))
/** 이 유닛의 무기 중 공중을 칠 수 있는 화력 */
const aaFp = (u: Unit) => (weaponsFor(u, 'Assault').some((w) => w.stat.tgt === 'All' || w.stat.tgt === 'Flying') ? firepower(u, 'Assault') : 0)

const summoned = (u: Unit) => !!u.flags?.some((f) => f.startsWith('parent:'))

const cache = new WeakMap<object, Partial<Record<Side, GamePlan>>>()

export function gamePlan(g: Game, side: Side): GamePlan {
  let bySide = cache.get(g.config)
  if (!bySide) cache.set(g.config, (bySide = {}))
  const hit = bySide[side]
  if (hit) return hit
  const mine = g.units.filter((u) => u.side === side && alive(u) && !summoned(u))
  const theirs = g.units.filter((u) => u.side !== side && alive(u) && !summoned(u))
  const sum = (us: Unit[], f: (u: Unit) => number) => us.reduce((a, u) => a + f(u), 0)
  const ratio = (a: number, b: number) => a / Math.max(1e-6, b)
  const fp = ratio(sum(mine, fpOf), sum(theirs, fpOf))
  const supply = ratio(sum(mine, (u) => currentSupply(u)), sum(theirs, (u) => currentSupply(u)))
  const dur = ratio(sum(mine, durability), sum(theirs, durability))
  const myFp = sum(mine, fpOf)
  const airFp = ratio(sum(mine.filter(isFlying), fpOf), myFp)
  const enemyAA = ratio(sum(theirs, aaFp), sum(theirs, fpOf))
  const meleeHeavy = sum(mine.filter((u) => !prefersRanged(u)), fpOf) > 0.5 * myFp

  let kind: PlanKind = 'balanced'
  const mult: GamePlan['mult'] = {}
  let why: Rule = { ko: '뚜렷한 우위가 없어 균형', en: 'No clear edge: balanced' }
  if (airFp >= 0.3 && enemyAA <= 0.25) {
    kind = 'air'
    why = { ko: `공중 화력 ${Math.round(airFp * 100)}%, 상대 대공 ${Math.round(enemyAA * 100)}%: 하늘 장악`, en: `Air firepower ${Math.round(airFp * 100)}%, enemy AA ${Math.round(enemyAA * 100)}%: air control` }
  } else if (fp >= 1.25 && fp >= supply) {
    kind = 'kill'
    Object.assign(mult, meleeHeavy ? { charge: 1.25, meleePos: 1.2, marker: 0.85 } : { rangedPos: 1.2, chargeThreat: 1.2, marker: 0.85 })
    why = { ko: `화력 ${fp.toFixed(2)}배: 섬멸`, en: `Firepower ×${fp.toFixed(2)}: attrition` }
  } else if (supply >= 1.15 || (dur >= 1.2 && fp < 1)) {
    kind = 'hold'
    Object.assign(mult, { marker: 1.35, charge: 0.85, exposure: 1.2 })
    why = { ko: `인구수 ${supply.toFixed(2)}배, 버티는 힘 ${dur.toFixed(2)}배: 마커 장악`, en: `Supply ×${supply.toFixed(2)}, durability ×${dur.toFixed(2)}: hold markers` }
  }

  // 유닛마다 맡을 일
  const unit: GamePlan['unit'] = new Map()
  const add = (uid: string, k: Knob, x: number) => unit.set(uid, { ...unit.get(uid), [k]: (unit.get(uid)?.[k] ?? 1) * x })
  const markers = Math.max(1, g.config.markers.length)
  const anchors = mine
    .filter((u) => contestsMarkers(u) && !isFlying(u))
    .sort((a, b) => currentSupply(b) * durability(b) - currentSupply(a) * durability(a))
    .slice(0, Math.ceil(markers / 2))
  for (const u of anchors) add(u.uid, 'marker', 1.5)
  for (const u of mine) {
    const role = roleOf(u.card).role
    if ((role === 'artillery' || role === 'skirmisher') && !anchors.includes(u)) add(u.uid, 'marker', 0.6)
    if (kind === 'air' && isFlying(u)) {
      add(u.uid, 'exposure', 0.6)
      add(u.uid, 'rangedPos', 1.3)
    }
  }
  const plan: GamePlan = { kind, mult, unit, why, ratios: { firepower: fp, supply, durability: dur, airFp, enemyAA } }
  bySide[side] = plan
  return plan
}

/**
 * 손잡이 값 = aiParam × (플랜을 켰으면) 쪽 배율 × 유닛 배율.
 * ai.ts의 마커·돌격·사격 자리·노출 가중치가 aiParam 대신 부른다
 */
export function planParam(g: Game, unit: Unit, k: Knob & keyof AiParams): number {
  const base = aiParam(unit.side, k)
  if (!aiParam(unit.side, 'plan')) return base
  const p = gamePlan(g, unit.side)
  return base * (p.mult[k] ?? 1) * (p.unit.get(unit.uid)?.[k] ?? 1)
}
