import type { Lang } from '../../LangContext'
import type { AbilityType, Phase, UnitType } from '../../types'

/**
 * 카드에 영문 상수로 적힌 게임 용어(능력 유형, 단계, 편성 슬롯, 종족, 스탯·무기 표 머리글 등)의
 * 한국어 표기. 한국어 기본 규칙서와 진영별 P2P 한국어 카드 시트의 표기를 그대로 따른다.
 * En 모드에서는 원래 영문(카드 표기)을 그대로 쓴다.
 */

const ABILITY_TYPE_KO: Record<AbilityType, string> = {
  Active: '발동형',
  Passive: '지속형',
  Reaction: '반응형',
}

/** 능력 유형 배지 문구. En은 카드처럼 대문자(ACTIVE), Ko는 규칙서 용어(발동형) */
export function abilityTypeLabel(type: AbilityType, lang: Lang): string {
  return lang === 'en' ? type.toUpperCase() : ABILITY_TYPE_KO[type]
}

const PHASE_KO: Record<Phase, string> = {
  Any: '모든 단계',
  Movement: '이동 단계',
  Assault: '공세 단계',
  Combat: '전투 단계',
}

/** 단계 머리글 문구. En은 'MOVEMENT PHASE', Ko는 '이동 단계' */
export function phaseLabel(phase: Phase, lang: Lang): string {
  return lang === 'en' ? `${phase.toUpperCase()} PHASE` : PHASE_KO[phase]
}

const UNIT_TYPE_KO: Record<UnitType, string> = {
  Hero: '영웅',
  Core: '기본',
  Elite: '정예',
  Support: '지원',
  Other: '기타',
}

/** 편성 슬롯 유형 이름 (Hero/Core/Elite/Support/Other) */
export function unitTypeLabel(type: UnitType, lang: Lang): string {
  return lang === 'en' ? type : UNIT_TYPE_KO[type]
}

const RACE_KO: Record<string, string> = {
  Terran: '테란',
  Zerg: '저그',
  Protoss: '프로토스',
}

/** 종족 이름 (RaceData.name은 영문) */
export function raceNameLabel(name: string, lang: Lang): string {
  return lang === 'en' ? name : (RACE_KO[name] ?? name)
}

const STAT_KO: Record<string, string> = {
  SHLD: '보호막',
  SPD: '속도',
  EVA: '회피',
  ARM: '방어',
  HP: '체력',
  SIZ: '크기',
}

/** 유닛 스탯 약어 (SHLD/SPD/EVA/ARM/HP/SIZ) */
export function statLabel(abbr: string, lang: Lang): string {
  return lang === 'en' ? abbr : (STAT_KO[abbr] ?? abbr)
}

/** 무기 표 머리글. 한국어 카드 시트의 '명칭 사거리 대상 타수 명중 상성 유형 S주사위 피해 키워드' 순서 */
export const WEAPON_HEADERS: Record<'name' | 'rng' | 'tgt' | 'roa' | 'hit' | 'surge' | 'sdie' | 'dmg' | 'keyword', { en: string; ko: string }> = {
  name: { en: 'NAME', ko: '명칭' },
  rng: { en: 'RNG', ko: '사거리' },
  tgt: { en: 'TGT', ko: '대상' },
  roa: { en: 'RoA', ko: '타수' },
  hit: { en: 'HIT', ko: '명중' },
  surge: { en: 'SURGE', ko: '상성 유형' },
  sdie: { en: 'S.DIE', ko: 'S주사위' },
  dmg: { en: 'DMG', ko: '피해' },
  keyword: { en: 'KEYWORD', ko: '키워드' },
}

/**
 * 업그레이드가 교체하는 원래 무기/능력 표기. En은 카드처럼 'FOR 이름', Ko는 한국어 카드처럼 '이름에서'.
 * label 끝에 붙은 범위 표기('(원하는 모형만)')는 '에서' 뒤로 옮긴다.
 */
export function forLine(label: string, lang: Lang): string {
  if (lang === 'en') return `FOR ${label}`
  const m = label.match(/^(.*)( \(원하는 모형만\))$/)
  return m ? `${m[1]}에서${m[2]}` : `${label}에서`
}
