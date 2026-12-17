/**
 * 유닛 역할 (사용자 2026-12-17: 역할에 따라 위치를 달리 잡는다).
 * 카드의 스탯·능력에서 자동으로 정한다. AI 위치 평가와 자동 대전의 역할별 비교에 쓴다.
 * - support: 아군을 치유·보호하는 능력이 주 역할 (의무관 등). 보호할 유닛 곁, 적에게서 그 유닛 뒤
 * - tank: 체력·방어가 높아 앞에서 맞아 주는 유닛. 아군 맨 앞
 * - artillery: 사거리가 길어 멀리서 쏘는 유닛. 사거리 끝
 */
import { parseTarget } from '../roster/combatCalc'
import type { UnitCard } from '../types'

export type Role = 'support' | 'tank' | 'artillery' | 'line'

const SUPPORT = /(HEAL|Reduce the Total Damage|Remove all DEBUFF)/i

const cache = new WeakMap<UnitCard, { role: Role; range: number; tag?: string }>()

/** 역할과 (지원형이면) 지원 사거리 */
/** 역할, (지원형이면) 지원 사거리와 지원 대상 태그 (예: 의무관은 Biological) */
export function roleOf(card: UnitCard): { role: Role; range: number; tag?: string } {
  const hit = cache.get(card)
  if (hit) return hit
  let out: { role: Role; range: number; tag?: string } = { role: 'line', range: 0 }
  const weapons = card.abilities.filter((a) => a.kind === 'weapon')
  const rules = card.abilities.filter((a) => a.kind === 'rule' && SUPPORT.test(a.rule.en) && /Friendly/.test(a.rule.en))
  const support = rules.map((a) => (a.kind === 'rule' ? Number(/Within (\d+)"/.exec(a.rule.en)?.[1] ?? 4) : 4))
  const tag = rules.map((a) => (a.kind === 'rule' ? /Friendly (Biological|Mechanical|Ground|Light|Armoured|Armored) Unit/i.exec(a.rule.en)?.[1] : undefined)).find(Boolean)
  const longest = Math.max(0, ...weapons.map((w) => (w.kind === 'weapon' && typeof w.stat.rng === 'number' ? w.stat.rng : 0)))
  const arm = parseTarget(card.stat.arm) ?? 7
  if (support.length && weapons.every((w) => w.kind !== 'weapon' || w.stat.rng === 'E' || (typeof w.stat.roa === 'number' && w.stat.roa <= 2))) out = { role: 'support', range: Math.min(...support), tag }
  else if (longest >= 18) out = { role: 'artillery', range: longest }
  else if (card.stat.hp >= 4 && arm <= 4) out = { role: 'tank', range: 0 }
  cache.set(card, out)
  return out
}
