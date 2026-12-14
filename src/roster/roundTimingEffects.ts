import type { RaceData, Roster, Rule } from '../types'
import { findMissionCard, scaleForMineralCap } from '../data/scenario'
import { findUnit, referenceCardSlots, unitEquippedUpgrades } from './rosterCalc'

/** 라운드 시작·종료 시, 이동 단계 종료 시, 공세 단계 종료 시 */
export type RoundTiming = 'start' | 'end' | 'movementEnd' | 'assaultEnd'

/**
 * '라운드 시작 시' / '라운드 종료 시'에 처리하는 문장인지 (기본 규칙서 8.4, 8.9.4).
 * '라운드 종료 시까지'(Until the End of the Round)는 지속 시간이라 정리 및 갱신 때 끝나는 것이므로 뺀다.
 * 단계 종료: '공세 단계 종료 시'(추적 미사일, 부식성 담즙 등)와 '각 단계 종료 시'(사이오닉 폭풍).
 * '이 단계가 끝날 때까지'(테란의 끈기), '활성화가 끝날 때'(칼라이)는 단계 종료 효과가 아니라서 맞지 않는다.
 * 전투 단계 종료 시 효과는 카드에 없다(사이오닉 폭풍도 전투 단계 효과는 정해져 있지 않다).
 */
const TIMING_PATTERN: Record<RoundTiming, { ko: RegExp; en: RegExp }> = {
  start: { ko: /라운드 시작 ?시(?!까지)/, en: /start of (the |each )?round/i },
  end: { ko: /라운드 종료 ?시(?!까지)/, en: /(?<!until )(?<!until the )end of (the |each )?round/i },
  movementEnd: { ko: /(이동|각) 단계 종료 ?시(?!까지)/, en: /(?<!until )(?<!until the )end of (the movement|each) phase/i },
  assaultEnd: { ko: /(공세|각) 단계 종료 ?시(?!까지)/, en: /(?<!until )(?<!until the )end of (the assault|each) phase/i },
}

function matchesTiming(text: Rule, timing: RoundTiming): boolean {
  const p = TIMING_PATTERN[timing]
  return p.ko.test(text.ko) || p.en.test(text.en)
}

/** 안내에 보여 줄 문장 하나. hit이면 그 시점(라운드 시작·종료 시)을 말하는 문장이라 굵게 보여 준다 */
export interface TimingSentence {
  text: string
  hit: boolean
}

/**
 * 문단을 문장(또는 줄) 단위로 나눈다. 줄바꿈은 문장 끝에 붙여 둬서 화면에서 그대로 줄이 바뀌게 한다.
 * 숫자 앞의 마침표('8.9.4 항목')는 문장 끝이 아니다
 */
function sentences(text: string, pattern: RegExp): TimingSentence[] {
  const parts = text.match(/(?:[^.!?\n]|\.(?=\d))+(?:[.!?]+|$)\s*\n?|\n/g) ?? [text]
  return parts.filter((p) => p.trim()).map((p) => ({ text: p, hit: pattern.test(p) }))
}

/** 어디서 온 효과인지: 임무 카드 규칙 / 진영·전술 카드 능력 / 유닛 능력 */
export type TimingSourceKind = 'mission' | 'card' | 'unit'

/** 라운드 시작·종료 시(또는 단계 종료 시)에 처리할 것 한 줄 */
export interface RoundTimingEffect {
  key: string
  kind: TimingSourceKind
  /** kind가 mission이면 임무 카드 id (아이콘용) */
  missionId?: string
  /** 출처: 유닛·카드·임무 이름 */
  source: Rule
  /** 능력 이름. 임무 규칙이면 없다 */
  ability?: Rule
  /**
   * 능력은 전체 문장을 보여 주고 그 시점을 말하는 문장만 굵게 한다('이 유닛'이 무엇인지 앞 문장에 나오기 때문).
   * 임무 규칙은 줄마다 따로인 규칙이라 그 시점을 말하는 줄만 남긴다
   */
  sentences: { ko: TimingSentence[]; en: TimingSentence[] }
  /** 같은 유닛이 여러 분대면 분대 수 */
  count: number
}

function effectFrom(
  key: string,
  kind: TimingSourceKind,
  source: Rule,
  text: Rule,
  timing: RoundTiming,
  ability?: Rule,
): RoundTimingEffect {
  const p = TIMING_PATTERN[timing]
  const pick = (list: TimingSentence[]) => (kind === 'mission' ? list.filter((x) => x.hit) : list)
  return {
    key,
    kind,
    source,
    ability,
    sentences: { ko: pick(sentences(text.ko, p.ko)), en: pick(sentences(text.en, p.en)) },
    count: 1,
  }
}

/**
 * 이번 게임에서 라운드 시작 시 / 종료 시(또는 이동·공세 단계 종료 시)에 처리하는 능력·임무 규칙을 모은다. 임무 → 카드 → 유닛 순.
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
    add({ ...effectFrom(`mission:${mission.id}`, 'mission', mission.name, side.rules, timing), missionId: mission.id })
  }

  const seenCards = new Set<string>()
  for (const { card } of referenceCardSlots(race, roster)) {
    if (seenCards.has(card.id)) continue
    seenCards.add(card.id)
    for (const a of card.cardAbilities) {
      if (matchesTiming(a.rule, timing)) add(effectFrom(`card:${card.id}:${a.id}`, 'card', card.name, a.rule, timing, a.name))
    }
  }

  for (const entry of roster.units) {
    if (entry.dead) continue
    const unit = findUnit(race, entry.unitId)
    if (!unit) continue
    const abilities = [...unit.abilities, ...unitEquippedUpgrades(unit, entry).map((u) => u.ability)]
    for (const a of abilities) {
      if (a.kind !== 'rule') continue
      if (matchesTiming(a.rule, timing)) add(effectFrom(`unit:${unit.id}:${a.id}`, 'unit', unit.name, a.rule, timing, a.name))
    }
  }
  return [...out.values()]
}
