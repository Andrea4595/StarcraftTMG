/**
 * 다중 대상 돌격의 충격 나누기 (기본 규칙서 8.7.7 예시, 11장 IMPACT).
 * 대상 하나와만 교전 중인 모형은 그 대상에게 충격을 주고, 여러 대상과 교전 중인 모형은 플레이어가 나눈다.
 * 사람에게는 반응형 능력과 같은 선택 카드로 묻는다 (기록·친구와 대전도 반응 답 한 줄로 남는다).
 */
import type { RuleAbility } from '../types'
import { parseTarget } from '../roster/combatCalc'
import { armourBonus, impactImmune } from './abilities'
import { damageValue } from './ai'
import { getUnit } from './game'
import { impactReach, modOf } from './geometry'
import { extraImpactDice } from './protoss'
import { impactBonus } from './zerg'
import { cardImpactBonus } from './cards'
import type { ReactionOption } from './reactions'
import type { Game, ImpactAbility, Side } from './types'

/** 대상 uid → 충격을 줄 모형 수 */
export type ImpactSplit = Record<string, number>

const SPLIT_ABILITY: RuleAbility = {
  kind: 'rule',
  id: 'Impact Split',
  name: { ko: '충격 나누기', en: 'Split IMPACT' },
  phase: 'Assault',
  type: 'Active',
  cost: 0,
  rule: {
    ko: '여러 유닛과 교전한 모형의 충격을 어느 대상에게 줄지 정해요. 한 유닛과만 교전한 모형은 그 유닛에게 충격을 줘요 (8.7.7).',
    en: 'Choose which target receives the IMPACT hits of models Engaged with more than one target. Models Engaged with only one Unit must use their IMPACT against that Unit (8.7.7).',
  },
}

/** 나눌 수 있는 모든 몫 (대상마다 모형 수). 나눌 모형이 없으면 하나뿐 */
export function impactSplits(game: Game, uid: string, targetIds: string[]): ImpactSplit[] {
  const unit = getUnit(game, uid)
  const targets = targetIds.map((t) => getUnit(game, t)).filter((t) => t.onField && t.models.length)
  const reach = impactReach(unit, targets)
  const base: ImpactSplit = Object.fromEntries(targetIds.map((t) => [t, 0]))
  const shared: string[][] = []
  for (const r of reach) {
    if (r.length === 1) base[r[0]]++
    else if (r.length > 1) shared.push(r)
  }
  // 모형마다 갈 수 있는 대상 중 하나씩: 같은 몫은 한 번만
  let states = new Map<string, ImpactSplit>([[JSON.stringify(base), base]])
  for (const r of shared) {
    const next = new Map<string, ImpactSplit>()
    for (const s of states.values())
      for (const t of r) {
        const n = { ...s, [t]: s[t] + 1 }
        next.set(JSON.stringify(n), n)
      }
    states = next
    if (states.size > 400) break
  }
  return [...states.values()]
}

/** 이 몫으로 줄 충격의 기대 가치 (자동 상대가 고르는 기준) */
export function impactSplitValue(game: Game, uid: string, split: ImpactSplit, impacts: ImpactAbility[]): number {
  const unit = getUnit(game, uid)
  const extra = extraImpactDice(game, unit)
  let v = 0
  let flatUsed = false
  for (const [tid, n] of Object.entries(split)) {
    const t = getUnit(game, tid)
    if (!n || impactImmune(game, t)) continue
    const arm = parseTarget(t.card.stat.arm) ?? 7
    const armT = arm >= 7 ? 7 : Math.max(2, Math.min(6, arm - modOf(t, 'arm') - armourBonus(game, t).x))
    const pFail = (armT - 1) / 6
    let dmg = 0
    for (const imp of impacts) {
      const hitT = Math.max(2, imp.y - impactBonus(unit) - cardImpactBonus(game, unit))
      const dice = n * (imp.x + extra.perModel) + (flatUsed ? 0 : extra.flat)
      dmg += dice * ((7 - hitT) / 6) * pFail
    }
    flatUsed = true
    v += damageValue(t, dmg)
  }
  return v
}

const label = (game: Game, split: ImpactSplit, lang: 'ko' | 'en') =>
  Object.entries(split)
    .map(([t, n]) => `${getUnit(game, t).card.name[lang]} ${n}${lang === 'ko' ? '기' : ''}`)
    .join(' · ')

/**
 * 사람에게 보여 줄 선택지. 몫이 많으면 대상마다 '가장 많이' 몫, 고르게 나눈 몫, 자동 상대가 고를 몫만 남긴다.
 * 하나뿐이면 묻지 않는다 (빈 목록).
 */
export function impactSplitOptions(game: Game, side: Side, uid: string, targetIds: string[], impacts: ImpactAbility[]): ReactionOption[] {
  const all = impactSplits(game, uid, targetIds)
  if (all.length <= 1) return []
  const scored = all.map((s) => ({ s, v: impactSplitValue(game, uid, s, impacts) }))
  let pick = scored
  if (scored.length > 7) {
    const keep = new Set<(typeof scored)[number]>()
    for (const t of targetIds) keep.add(scored.reduce((a, b) => (b.s[t] > a.s[t] ? b : a)))
    const spread = (s: ImpactSplit) => Math.max(...Object.values(s)) - Math.min(...Object.values(s))
    keep.add(scored.reduce((a, b) => (spread(b.s) < spread(a.s) ? b : a)))
    keep.add(scored.reduce((a, b) => (b.v > a.v ? b : a)))
    pick = [...keep]
  }
  const first = targetIds[0]
  pick.sort((a, b) => b.s[first] - a.s[first])
  const unit = getUnit(game, uid)
  return pick.map(({ s, v }) => ({
    id: `split:${targetIds.map((t) => s[t]).join('-')}`,
    side,
    ability: SPLIT_ABILITY,
    unit: uid,
    sourceName: unit.card.name,
    cost: 0,
    about: uid,
    summary: { ko: label(game, s, 'ko'), en: label(game, s, 'en') },
    effect: { impactSplit: s },
    weight: v,
  }))
}

/** 자동 상대가 고르는 몫: 기대 가치가 가장 큰 몫 */
export function bestImpactSplit(game: Game, uid: string, targetIds: string[], impacts: ImpactAbility[]): ImpactSplit {
  const all = impactSplits(game, uid, targetIds)
  let best = all[0]
  let bestV = -Infinity
  for (const s of all) {
    const v = impactSplitValue(game, uid, s, impacts)
    if (v > bestV + 1e-9) {
      best = s
      bestV = v
    }
  }
  return best
}
