import type { RaceData, Roster, Rule } from '../types'
import { findMissionCard, scaleForMineralCap } from '../data/scenario'
import { findUnit, referenceCardSlots, unitEquippedUpgrades } from './rosterCalc'

export type RoundTiming = 'start' | 'end'

/**
 * '라운드 시작 시' / '라운드 종료 시'에 처리하는 문장인지 (기본 규칙서 8.4, 8.9.4).
 * '라운드 종료 시까지'(Until the End of the Round)는 지속 시간이라 정리 및 갱신 때 끝나는 것이므로 뺀다.
 */
const TIMING_PATTERN: Record<RoundTiming, { ko: RegExp; en: RegExp }> = {
  start: { ko: /라운드 시작 ?시(?!까지)/, en: /start of (the |each )?round/i },
  end: { ko: /라운드 종료 ?시(?!까지)/, en: /(?<!until )(?<!until the )end of (the |each )?round/i },
}

function matchesTiming(text: Rule, timing: RoundTiming): boolean {
  const p = TIMING_PATTERN[timing]
  return p.ko.test(text.ko) || p.en.test(text.en)
}

/** 문단을 문장(또는 줄) 단위로 나눠, 그 시점을 말하는 문장만 남긴다. 못 찾으면 원문 전체 */
function timingSentences(text: string, pattern: RegExp): string {
  const parts = text
    .split(/\n|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const hits = parts.filter((s) => pattern.test(s))
  return hits.length > 0 ? hits.join('\n') : text
}

/** 내 로스터에서 라운드 시작·종료 시에 처리할 것 한 줄 */
export interface RoundTimingEffect {
  key: string
  /** 출처: 유닛·카드·임무 이름 */
  source: Rule
  /** 능력 이름. 임무 규칙이면 없다 */
  ability?: Rule
  /** 해당 시점을 말하는 문장만 뽑은 것 */
  text: Rule
  /** 같은 유닛이 여러 분대면 분대 수 */
  count: number
}

function effectFrom(key: string, source: Rule, text: Rule, timing: RoundTiming, ability?: Rule): RoundTimingEffect {
  const p = TIMING_PATTERN[timing]
  return {
    key,
    source,
    ability,
    text: { ko: timingSentences(text.ko, p.ko), en: timingSentences(text.en, p.en) },
    count: 1,
  }
}

/**
 * 로스터에서 라운드 시작 시 / 종료 시에 처리하는 능력·임무 규칙을 모은다.
 * 진영·전술 카드, 파괴되지 않은 유닛(장착한 업그레이드 포함), 이번 게임의 임무 카드 규칙을 본다.
 * 같은 유닛의 같은 능력은 한 줄로 묶고 분대 수를 센다.
 */
export function roundTimingEffects(race: RaceData, roster: Roster, timing: RoundTiming): RoundTimingEffect[] {
  const out = new Map<string, RoundTimingEffect>()
  const add = (e: RoundTimingEffect) => {
    const prev = out.get(e.key)
    if (prev) prev.count += 1
    else out.set(e.key, e)
  }

  const mission = roster.scenario ? findMissionCard(roster.scenario.missionId) : undefined
  const side = mission?.sides[scaleForMineralCap(roster.mineralCap)]
  if (mission && side && matchesTiming(side.rules, timing)) {
    add(effectFrom(`mission:${mission.id}`, mission.name, side.rules, timing))
  }

  const seenCards = new Set<string>()
  for (const { card } of referenceCardSlots(race, roster)) {
    if (seenCards.has(card.id)) continue
    seenCards.add(card.id)
    for (const a of card.cardAbilities) {
      if (matchesTiming(a.rule, timing)) add(effectFrom(`card:${card.id}:${a.id}`, card.name, a.rule, timing, a.name))
    }
  }

  for (const entry of roster.units) {
    if (entry.dead) continue
    const unit = findUnit(race, entry.unitId)
    if (!unit) continue
    const abilities = [...unit.abilities, ...unitEquippedUpgrades(unit, entry).map((u) => u.ability)]
    for (const a of abilities) {
      if (a.kind !== 'rule') continue
      if (matchesTiming(a.rule, timing)) add(effectFrom(`unit:${unit.id}:${a.id}`, unit.name, a.rule, timing, a.name))
    }
  }
  return [...out.values()]
}
