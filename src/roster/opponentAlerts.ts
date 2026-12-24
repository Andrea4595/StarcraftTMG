import type { Phase, RaceData, Roster, Rule, RuleAbility } from '../types'
import { PHASES } from '../types'
import { findUnit, referenceCardSlots, unitEquippedUpgrades } from './rosterCalc'
import { roundTimingEffects, type RoundTiming, type RoundTimingEffect } from './roundTimingEffects'

/** 상대의 반응형 능력 한 줄. 같은 유닛의 같은 능력은 묶고 분대 수를 센다 */
export interface OpponentReaction {
  key: string
  kind: 'card' | 'unit'
  source: Rule
  ability: RuleAbility
  count: number
}

/** 은신·잠복을 얻을 수 있는 유닛 (공중은 베이스만 봐도 알 수 있어 넣지 않는다) */
export interface OpponentStealthUnit {
  key: string
  source: Rule
  /** 은신이나 잠복 상태를 얻게 하는 능력 이름들 */
  stealthAbilities: Rule[]
  count: number
}

export interface OpponentAlerts {
  reactions: { phase: Phase; items: OpponentReaction[] }[]
  timing: { timing: RoundTiming; items: RoundTimingEffect[] }[]
  stealth: OpponentStealthUnit[]
  total: number
}

/**
 * 능력 문장이 이 유닛에게 은신(HIDDEN)이나 잠복(BURROWED) 상태를 주는지.
 * '잠복 상태를 얻을 수 없다'(담즙 발사기)나 '적이 은신 상태를 잃는다'(탐지)는 맞지 않는다
 */
const STEALTH_PATTERN = /(?<!cannot )\bgains?\b( or loses)?( the)? (hidden|burrowed) status/i

/** 시점 효과를 보여 줄 순서: 라운드 흐름대로 */
const TIMINGS: RoundTiming[] = ['start', 'movementEnd', 'assaultEnd', 'end']

/** 파괴되지 않은 유닛마다 그 유닛과 지금 지닌 능력(장착한 업그레이드 포함) */
function liveUnits(race: RaceData, roster: Roster) {
  return roster.units.flatMap((entry) => {
    if (entry.dead) return []
    const unit = findUnit(race, entry.unitId)
    if (!unit) return []
    const abilities = [...unit.abilities, ...unitEquippedUpgrades(unit, entry).map((u) => u.ability)].filter(
      (a): a is RuleAbility => a.kind === 'rule',
    )
    return [{ unit, abilities }]
  })
}

/**
 * 상대 로스터에서 내가 알아 둘 것만 모은다.
 * - 반응형 능력: 내 차례에 끼어들 수 있는 것 (진영·전술 카드, 파괴되지 않은 유닛). 단계별로 묶는다
 * - 시점 효과: 라운드 시작·종료 시, 이동·공세 단계 종료 시 상대가 처리하는 것. 임무 규칙은 양쪽이 같이 보므로 뺀다
 * - 은신·잠복: 원거리 공격 대상으로 고르기 어려운 유닛
 *
 * withTiming=false면 시점 효과를 빼고 센다. 내 로스터의 시점 효과는 라운드 진행 안내(?)에서 보므로
 * 주의 포인트의 '내 로스터' 탭에는 넣지 않는다 (사용자 2026-12-24)
 */
export function opponentAlerts(race: RaceData, roster: Roster, withTiming = true): OpponentAlerts {
  const reactions = new Map<string, OpponentReaction>()
  const addReaction = (r: Omit<OpponentReaction, 'count'>) => {
    const prev = reactions.get(r.key)
    if (prev) prev.count += 1
    else reactions.set(r.key, { ...r, count: 1 })
  }

  const seenCards = new Set<string>()
  for (const { card } of referenceCardSlots(race, roster)) {
    if (seenCards.has(card.id)) continue
    seenCards.add(card.id)
    for (const a of card.cardAbilities) {
      if (a.type === 'Reaction') addReaction({ key: `card:${card.id}:${a.id}`, kind: 'card', source: card.name, ability: a })
    }
  }

  const stealth = new Map<string, OpponentStealthUnit>()
  for (const { unit, abilities } of liveUnits(race, roster)) {
    for (const a of abilities) {
      if (a.type === 'Reaction') addReaction({ key: `unit:${unit.id}:${a.id}`, kind: 'unit', source: unit.name, ability: a })
    }
    const stealthAbilities = abilities.filter((a) => STEALTH_PATTERN.test(a.rule.en)).map((a) => a.name)
    if (stealthAbilities.length > 0) {
      // 업그레이드가 분대마다 다를 수 있어 능력 목록까지 같은 것끼리만 묶는다
      const key = `${unit.id}:${stealthAbilities.map((n) => n.en).join('|')}`
      const prev = stealth.get(key)
      if (prev) prev.count += 1
      else stealth.set(key, { key, source: unit.name, stealthAbilities, count: 1 })
    }
  }

  const reactionList = [...reactions.values()]
  const byPhase = PHASES.map((phase) => ({ phase, items: reactionList.filter((r) => r.ability.phase === phase) })).filter(
    (g) => g.items.length > 0,
  )
  // 상대 로스터에 임무를 정해 뒀더라도 임무 규칙은 빼고, 상대 카드·유닛 능력만 본다
  const timing = (withTiming ? TIMINGS : []).map((t) => ({
    timing: t,
    items: roundTimingEffects(race, { ...roster, scenario: undefined }, t).filter((e) => e.kind !== 'mission'),
  })).filter((g) => g.items.length > 0)
  const stealthList = [...stealth.values()]

  return {
    reactions: byPhase,
    timing,
    stealth: stealthList,
    total: reactionList.length + timing.reduce((n, g) => n + g.items.length, 0) + stealthList.length,
  }
}
