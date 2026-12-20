/**
 * 유닛 역할 (사용자 2026-12-17: 역할에 따라 위치를 달리 잡는다).
 * 카드의 스탯·능력에서 자동으로 정한다. AI 위치 평가와 자동 대전의 역할별 비교에 쓴다.
 * - support: 아군을 치유·보호하는 능력이 주 역할 (의무관 등). 보호할 유닛 곁, 적에게서 그 유닛 뒤
 * - tank: 체력·방어가 높아 앞에서 맞아 주는 유닛. 아군 맨 앞
 * - artillery: 사거리가 길어 멀리서 쏘는 유닛. 사거리 끝
 * - skirmisher: 사격형인데 회피·보호막이 없어 물렁한 유닛 (골리앗 등). 사거리 끝에서 거리를 조절하며 위험한 자리를 피한다
 */
import { parseTarget } from '../roster/combatCalc'
import type { UnitCard } from '../types'

export type Role = 'support' | 'tank' | 'artillery' | 'skirmisher' | 'line'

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
  // 부대 전체 체력 (가장 큰 편성 기준): 감염된 해병은 모형당 2지만 6모형 12에 장갑 4+라 단단하다 (사용자 2026-12-18: 경장갑 탱커)
  const totalHp = card.stat.hp * Math.max(1, ...(card.squad ?? []).map((q) => q.modelMax ?? 1))
  // 갑충탄을 부르는 유닛 (파괴자): 피해는 갑충탄이 내고 제 무기(기어넘기)는 약하다. 적에게서 갑충탄이 닿는 거리(소환 + 이동 3″ + 돌격)를 두고 물러서 있는다
  const summonsScarab = card.abilities.some((a) => a.kind === 'rule' && /SUMMON \((Scarab|Solarite Scarab|Phasing Scarab)\)/.test(a.rule.en))
  if (summonsScarab) out = { role: 'skirmisher', range: 8 }
  // 사이오닉 폭풍을 쓰는 고위 기사: 체력 3에 무기가 약한 시전자. 폭풍(사거리 안 적 무리)이 닿는 거리를 두고 물러선다
  else if ([...card.abilities, ...(card.upgrades ?? []).map((u) => u.ability)].some((a) => a.id === 'Psionic Storm') && card.stat.hp <= 3) out = { role: 'skirmisher', range: Math.max(8, longest) }
  else if (support.length && weapons.every((w) => w.kind !== 'weapon' || w.stat.rng === 'E' || (typeof w.stat.roa === 'number' && w.stat.roa <= 2))) out = { role: 'support', range: Math.min(...support), tag }
  else if (longest >= 18) out = { role: 'artillery', range: longest }
  // 탱커: 체력이 높고 실제로 버틴다 (장갑 3+ 이상, 또는 장갑 4+에 회피나 보호막). 회피·보호막 없는 장갑 4+는 대 중장갑 무기 한두 번에 쓰러진다 (사용자 2026-12-18: 골리앗)
  else if ((card.stat.hp >= 4 || totalHp >= 12) && (arm <= 3 || (arm <= 4 && (card.stat.eva !== '-' || !!card.stat.shld)))) out = { role: 'tank', range: 0 }
  else if (longest >= 8 && card.stat.eva === '-' && !card.stat.shld) out = { role: 'skirmisher', range: longest }
  cache.set(card, out)
  return out
}
