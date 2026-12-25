/**
 * 라운드 계획 (사용자 2026-12-25: AI가 사람처럼 '이번 라운드에 무엇을 할지'부터 정한다).
 * 계획 후보마다 AI 손잡이 배율(PlanOverlay)을 정해 두고, flow.ts chooseRoundPlan이 후보마다 판 복사본을
 * 라운드 끝(득점 뒤)까지 실제로 돌려 판세로 견준 뒤 가장 나은 계획을 이번 라운드에 쓴다.
 * (gamePlan.ts는 로스터 비율로 정한 배율을 한 번 얹는 방식이었고 효과가 없었다: 이번 것은 돌려 보고 고른다)
 *
 * - 그대로 (base): 배율 없음
 * - 마커 지키기 (hold): 마커 자리 ↑, 돌격 ↓, 맞을 자리 ↓
 * - 몰아치기 (push): 돌격·근접 접근·사거리 자리 ↑, 마커 ↓, 노출 덜 신경
 * - 핵심 적 잡기 (focus): 위협이 큰 적 하나(전장에 있는 적 중 상위 둘)를 치는 행동·자리 ↑
 */
import { firepower } from './ai'
import { aiParam, type PlanOverlay } from './aiParams'
import { currentSupply } from './game'
import { alive } from './geometry'
import type { Game, Side, Unit } from './types'

export const PLAN_BASE: PlanOverlay = { id: 'base', mult: {} }

/** 적 유닛 위협: 남은 화력 × 남은 체력 비율 + 인구수 (전장에 있는 것만) */
const threatOf = (u: Unit) => {
  const left = u.models.length - u.damage / Math.max(1, u.card.stat.hp)
  return Math.max(firepower(u, 'Assault'), firepower(u, 'Combat')) * (left / Math.max(1, u.models.length)) + 0.5 * currentSupply(u)
}

/** 이번 라운드에 견줘 볼 계획들 (첫째는 늘 그대로) */
export function roundPlanCandidates(g: Game, side: Side): PlanOverlay[] {
  const out: PlanOverlay[] = [
    PLAN_BASE,
    { id: 'hold', mult: { marker: 1.8, charge: 0.7, exposure: 1.5 } },
    { id: 'push', mult: { charge: 1.5, meleePos: 1.4, rangedPos: 1.3, marker: 0.7, exposure: 0.6 } },
  ]
  const foes = g.units
    .filter((u) => u.side !== side && u.onField && alive(u) && !u.flags?.some((f) => f.startsWith('parent:')))
    .map((u) => ({ u, t: threatOf(u) }))
    .filter((x) => x.t > 0)
    .sort((a, b) => b.t - a.t)
    .slice(0, 2)
  for (const { u } of foes) out.push({ id: `focus:${u.uid}`, mult: {}, focus: u.uid })
  return out
}

/** 라운드 계획을 쓸지 (표본 수, 0이면 끔) */
export const roundPlanSamples = (side: Side) => Math.round(aiParam(side, 'roundPlan'))

/** 계획 이름 (생각 표시·기록용) */
export function planLabel(g: Game, p: PlanOverlay): { ko: string; en: string } {
  if (p.focus) {
    const n = g.units.find((x) => x.uid === p.focus)?.card.name
    return { ko: `${n?.ko ?? p.focus} 잡기`, en: `Kill ${n?.en ?? p.focus}` }
  }
  return p.id === 'hold' ? { ko: '마커 지키기', en: 'Hold markers' } : p.id === 'push' ? { ko: '몰아치기', en: 'Push' } : { ko: '그대로', en: 'As usual' }
}
