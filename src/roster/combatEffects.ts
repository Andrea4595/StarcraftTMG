import type { Ability, Keyword, RaceData, Roster, Rule, RuleAbility, SurgeType, UnitCard, WeaponProfile } from '../types'
import { ATTACK_EFFECTS, effectAbilityId, effectSourceId, type AttackEffect, type CalcMods } from '../data/attackEffects'
import { findFactionCard, findUnit, unitActiveAbilities } from './rosterCalc'
import { clampTarget, parseTarget, type AttackInput, type SurgeRoll } from './combatCalc'
import { localizeTag } from '../components/card/tagLabels'

/** 계산기에서 고른 유닛 하나와, 그 유닛이 속한 로스터 (전체 카드에서 골랐으면 로스터 없음) */
export interface CalcUnit {
  unit: UnitCard
  /** 이 유닛이 쓸 수 있는 능력·무기 (로스터에서 고른 업그레이드 반영) */
  abilities: Ability[]
  entryId?: string
  roster?: { race: RaceData; roster: Roster }
  /** 이 유닛 종족의 능력 비용 단위 (CP, BM, PE) */
  resource: string
}

/** 능력 화면에 스위치 하나로 보이는 효과 */
export interface EffectOption {
  /** 스위치 상태를 기억하는 키 */
  id: string
  key: string
  effect: AttackEffect
  side: 'attack' | 'defend'
  sourceName: Rule
  abilityName: Rule
  ability: RuleAbility
  isTactical: boolean
  /** 능력 비용 단위 (CP, BM, PE) */
  resource: string
  /** reducePerModel 효과면 고를 수 있는 최대 모형 수 */
  perModelMax?: number
}

const isMelee = (w: WeaponProfile) => w.stat.rng === 'E'

function weaponMatches(e: AttackEffect, w: WeaponProfile): boolean {
  if (!e.weapons && !e.melee && !e.ranged) return true
  if (e.weapons?.includes(w.id)) return true
  if (e.melee && isMelee(w)) return true
  if (e.ranged && !isMelee(w)) return true
  return false
}

function unitMatches(e: AttackEffect, beneficiary: UnitCard): boolean {
  const tags = new Set(beneficiary.tags.map((t) => t.name))
  if (e.unitTags && !e.unitTags.every((t) => tags.has(t))) return false
  if (e.unitIds && !e.unitIds.includes(beneficiary.id)) return false
  if (e.unitSize) {
    const siz = beneficiary.stat.siz ?? 0
    if (e.unitSize.min !== undefined && siz < e.unitSize.min) return false
    if (e.unitSize.max !== undefined && siz > e.unitSize.max) return false
  }
  return true
}

/** 카드 하나(유닛 또는 전술)의 능력 목록에서 효과 표에 있는 것들을 찾는다 */
function effectsOf(sourceId: string, abilities: Ability[]): { key: string; ability: RuleAbility }[] {
  const out: { key: string; ability: RuleAbility }[] = []
  for (const key of Object.keys(ATTACK_EFFECTS)) {
    if (effectSourceId(key) !== sourceId) continue
    const ability = abilities.find((a): a is RuleAbility => a.kind === 'rule' && a.id === effectAbilityId(key))
    if (ability) out.push({ key, ability })
  }
  return out
}

/**
 * 공격(side 'attack')이면 공격하는 유닛과 그 로스터에서, 방어(side 'defend')면 대상 유닛과 그 로스터에서
 * 이번 공격에 쓸 수 있는 효과를 모은다. 분류·크기·무기 조건이 안 맞는 효과는 뺀다
 */
export function collectEffectOptions(
  side: 'attack' | 'defend',
  holder: CalcUnit,
  weapon: WeaponProfile,
  attackTarget: UnitCard,
): EffectOption[] {
  const out = new Map<string, EffectOption>()
  const consider = (
    key: string,
    ability: RuleAbility,
    sourceName: Rule,
    isTactical: boolean,
    fromSelf: boolean,
    perModelMax?: number,
  ) => {
    const e = ATTACK_EFFECTS[key]
    if (e.side !== side) return
    if (fromSelf ? e.scope === 'ally' && !e.includeSelf : e.scope === 'self') return
    if (!weaponMatches(e, weapon)) return
    if (!unitMatches(e, holder.unit)) return
    if (e.targetMinSize !== undefined && (attackTarget.stat.siz ?? 0) < e.targetMinSize) return
    const id = `${side}|${key}`
    const prev = out.get(id)
    if (prev) {
      if (perModelMax !== undefined) prev.perModelMax = Math.max(prev.perModelMax ?? 0, perModelMax)
      return
    }
    out.set(id, { id, key, effect: e, side, sourceName, abilityName: ability.name, ability, isTactical, resource: holder.resource, perModelMax })
  }

  for (const { key, ability } of effectsOf(holder.unit.id, holder.abilities)) {
    consider(key, ability, holder.unit.name, false, true, holder.unit.squad.at(-1)?.modelMax)
  }
  const ctx = holder.roster
  if (ctx) {
    for (const entry of ctx.roster.units) {
      if (entry.id === holder.entryId || entry.dead) continue
      const unit = findUnit(ctx.race, entry.unitId)
      if (!unit) continue
      const tier = unit.squad[entry.spawnedTierIndex ?? entry.squadTierIndex]
      for (const { key, ability } of effectsOf(unit.id, unitActiveAbilities(unit, entry))) {
        consider(key, ability, unit.name, false, false, tier?.modelMax)
      }
    }
    const faction = findFactionCard(ctx.race, ctx.roster)
    const cards = [
      ...(faction ? [faction] : []),
      ...ctx.roster.tacticalCardIds
        .map((id) => ctx.race.tacticalCards.find((c) => c.id === id))
        .filter((c) => c !== undefined),
    ]
    for (const card of cards) {
      for (const { key, ability } of effectsOf(card.id, card.cardAbilities)) consider(key, ability, card.name, true, false)
    }
  }
  return [...out.values()]
}

/** 'CRITICAL HIT (2)', 'BURST FIRE 6" (2)'처럼 키워드 뒤 괄호 안 숫자 */
function keywordValue(k: Keyword): number {
  const m = /\((\d+)"?\)\s*$/.exec(k.suffix ?? '')
  return m ? Number(m[1]) : 0
}

/** 'BURST FIRE 6" (2)'의 거리 6 */
function burstRange(k: Keyword): number | null {
  const m = /^(\d+)"/.exec(k.suffix?.trim() ?? '')
  return m ? Number(m[1]) : null
}

export function weaponKeyword(w: WeaponProfile, name: string): Keyword | undefined {
  return w.stat.keyword.find((k) => k.name === name)
}

/** 폭발 템플릿(BT) 무기면 'BT+4'의 4 (타격 횟수 수정치). 아니면 null */
export function templateBonus(w: WeaponProfile): number | null {
  if (typeof w.stat.roa !== 'string') return null
  const m = /^BT\+?(\d*)$/.exec(w.stat.roa.trim())
  return m ? Number(m[1] || 0) : null
}

/** 보정 칸 하나에 값을 넣은 출처 (능력, 무기 키워드 등) */
export interface Source {
  label: Rule
  value: number
}

/** 보정 칸 키. 'damage'는 무기 피해 특성 */
export type ModField = Exclude<keyof CalcMods, 'evade'> | 'damage'

/** 사용자가 직접 넣은 보정. null이면 손대지 않음 */
export type ManualMods = Partial<Record<ModField, number>> & { evade?: boolean }

/** 키워드 값(가장 높은 값만)인지, 수정치(더함)인지 */
export const KEYWORD_FIELDS: ReadonlySet<ModField> = new Set(['precision', 'crit', 'dodge', 'tough', 'antiEvade', 'concentrated'])

export interface FieldState {
  /** 계산에 쓰는 최종 값 */
  value: number
  /** 능력·키워드가 넣은 값 (키워드 칸은 그중 가장 높은 값, 수정치 칸은 합) */
  auto: number
  sources: Source[]
}

export interface Situation {
  /** 집중 포화 거리 이내 */
  burst: boolean
  /** 대상이 정지한 상태 (정지 사격) */
  lockedIn: boolean
  /** 장거리 사격 구간(기본 사거리 밖)에서 쏘는 모형 수 */
  longRangeModels: number
  /** 폭발 템플릿에 덮인 대상 모형 수 */
  templateModels: number
}

export interface CalcSetup {
  attacker: UnitCard
  weapon: WeaponProfile
  attackers: number
  target: UnitCard
  visible: number
  marker: number
  shielded: boolean
  situation: Situation
  /** 켠 효과와 (모형 수마다 효과면) 고른 모형 수 */
  active: { option: EffectOption; count: number }[]
  manual: ManualMods
}

export interface CalcBuild {
  input: AttackInput
  fields: Record<ModField, FieldState>
  evade: { on: boolean; auto: boolean; sources: Rule[]; fixed: number | null; possible: boolean }
  surge: { applies: boolean; types: SurgeType[]; die: string; overridden: boolean }
  hitTarget: number | null
  armourTarget: number | null
  evadeTarget: number | null
}

const FIELDS: ModField[] = ['hitMod', 'roa', 'precision', 'crit', 'dodge', 'armourMod', 'tough', 'evadeMod', 'antiEvade', 'reduce', 'concentrated', 'damage']

function parseSurgeDie(die: string, templateModels: number): SurgeRoll {
  if (die === 'BT') return { kind: 'fixed', value: templateModels }
  const m = /^D(\d)(?:\+(\d))?$/.exec(die.trim())
  if (m) return { kind: 'die', faces: Number(m[1]), plus: Number(m[2] ?? 0) }
  const n = Number(die)
  return Number.isFinite(n) && n > 0 ? { kind: 'fixed', value: n } : { kind: 'none' }
}

const kwLabel = (ko: string, en: string, w: WeaponProfile): Rule => ({ ko: `${w.name.ko || w.name.en} ${ko}`, en: `${w.name.en} ${en}` })

export function buildAttack(s: CalcSetup): CalcBuild {
  const sources: Record<ModField, Source[]> = Object.fromEntries(FIELDS.map((f) => [f, [] as Source[]])) as Record<ModField, Source[]>
  const evadeSources: Rule[] = []
  let evadeFixed: number | null = null
  let reduceMin1 = false
  let damageMax: number | null = null
  let surgeOverride: { types: SurgeType[]; die: string } | null = null
  const w = s.weapon
  const targetTags = new Set(s.target.tags.map((t) => t.name))

  // 무기 키워드
  const crit = weaponKeyword(w, 'CRITICAL HIT')
  if (crit) sources.crit.push({ label: kwLabel(`치명타(${keywordValue(crit)})`, `CRITICAL HIT (${keywordValue(crit)})`, w), value: keywordValue(crit) })
  const anti = weaponKeyword(w, 'ANTI-EVADE')
  if (anti) sources.antiEvade.push({ label: kwLabel(`회피 억제(${keywordValue(anti)})`, `ANTI-EVADE (${keywordValue(anti)})`, w), value: keywordValue(anti) })
  const conc = weaponKeyword(w, 'CONCENTRATED FIRE')
  if (conc) sources.concentrated.push({ label: kwLabel(`점사(${keywordValue(conc)})`, `CONCENTRATED FIRE (${keywordValue(conc)})`, w), value: keywordValue(conc) })
  for (const k of w.stat.keyword.filter((k) => k.name === 'PIERCE')) {
    const tag = (k.suffix ?? '').replace(/\(.*$/, '').trim()
    if (targetTags.has(tag)) sources.damage.push({ label: kwLabel(`${localizeTag(tag, 'ko')}(${keywordValue(k)}) 관통`, `PIERCE ${tag} (${keywordValue(k)})`, w), value: keywordValue(k) })
  }
  const burst = weaponKeyword(w, 'BURST FIRE')
  if (burst && s.situation.burst) {
    sources.roa.push({ label: kwLabel(`집중 포화 ${burstRange(burst) ?? ''}"`, `BURST FIRE ${burstRange(burst) ?? ''}"`, w), value: keywordValue(burst) })
  }
  const locked = weaponKeyword(w, 'LOCKED IN')
  if (locked && s.situation.lockedIn && !isMelee(w)) {
    sources.roa.push({ label: kwLabel('정지 사격', 'LOCKED IN', w), value: keywordValue(locked) })
  }

  // 켠 능력
  for (const { option, count } of s.active) {
    const e = option.effect
    const label: Rule = {
      ko: `${option.sourceName.ko || option.sourceName.en} ${option.abilityName.ko || option.abilityName.en}`,
      en: `${option.sourceName.en} ${option.abilityName.en}`,
    }
    for (const [field, v] of Object.entries(e.mods ?? {}) as [keyof CalcMods, number | boolean][]) {
      if (field === 'evade') {
        if (v) evadeSources.push(label)
        continue
      }
      const value = field === 'reduce' && e.reducePerModel ? (v as number) * count : (v as number)
      sources[field].push({ label, value })
    }
    if (e.damage !== undefined) sources.damage.push({ label, value: e.damage })
    if (e.damageFromTargetSize) sources.damage.push({ label, value: Math.max(1, s.target.stat.siz ?? 1) })
    if (e.pierce && targetTags.has(e.pierce.tag)) sources.damage.push({ label, value: e.pierce.value })
    if (e.damageMax !== undefined) damageMax = Math.min(damageMax ?? Infinity, e.damageMax)
    if (e.surge) surgeOverride = e.surge
    if (e.reduceMin1) reduceMin1 = true
    if (e.evadeFixed !== undefined) {
      evadeFixed = e.evadeFixed
      if (!e.mods?.evade) evadeSources.push(label)
    }
  }

  const fields = {} as Record<ModField, FieldState>
  for (const f of FIELDS) {
    const list = sources[f]
    if (f === 'damage') {
      const auto = list.length > 0 ? Math.max(...list.map((x) => x.value)) : w.stat.dmg
      let value = s.manual.damage ?? auto
      if (damageMax !== null) value = Math.min(value, damageMax)
      fields[f] = { value, auto, sources: list }
      continue
    }
    const keyword = KEYWORD_FIELDS.has(f)
    const auto = keyword ? Math.max(0, ...list.map((x) => x.value)) : list.reduce((sum, x) => sum + x.value, 0)
    const manual = s.manual[f]
    const value = manual === undefined ? auto : keyword ? Math.max(auto, manual) : auto + manual
    fields[f] = { value, auto, sources: list }
  }

  // 상성: 무기(또는 능력이 바꾼) 상성 유형이 대상 분류와 맞을 때만 (8.7.4 2단계)
  const surgeTypes = surgeOverride?.types ?? w.stat.surge
  const surgeDie = surgeOverride?.die ?? w.stat.sDie
  const surgeApplies = surgeTypes.some((t) => targetTags.has(t)) && surgeDie !== '-'

  // 명중 주사위 묶음
  const template = templateBonus(w)
  const baseHit = parseTarget(w.stat.hit)
  const hitTarget = baseHit === null ? null : clampTarget(baseHit - fields.hitMod.value)
  let hitGroups: AttackInput['hitGroups'] = []
  if (baseHit !== null) {
    if (template !== null) {
      hitGroups = [{ dice: Math.max(0, s.situation.templateModels + template), target: clampTarget(baseHit - fields.hitMod.value) }]
    } else {
      const perModel = Math.max(0, (typeof w.stat.roa === 'number' ? w.stat.roa : Number(w.stat.roa) || 0) + fields.roa.value)
      const far = Math.min(s.attackers, weaponKeyword(w, 'LONG RANGE') ? s.situation.longRangeModels : 0)
      hitGroups = [
        { dice: (s.attackers - far) * perModel, target: clampTarget(baseHit - fields.hitMod.value) },
        { dice: far * perModel, target: clampTarget(baseHit - fields.hitMod.value + 1) },
      ]
    }
  }

  const arm = parseTarget(s.target.stat.arm)
  const armourTarget = arm === null ? null : clampTarget(arm - fields.armourMod.value)
  const eva = parseTarget(s.target.stat.eva)
  const evadeAuto = evadeSources.length > 0
  const evadeOn = (s.manual.evade ?? false) || evadeAuto
  const evadePossible = eva !== null || evadeFixed !== null
  const evadeTarget = !evadeOn || !evadePossible
    ? null
    : evadeFixed ?? clampTarget((eva as number) - fields.evadeMod.value + fields.antiEvade.value)

  const shield = s.shielded ? s.target.stat.shld ?? 0 : 0
  const input: AttackInput = {
    hitGroups,
    precision: fields.precision.value,
    surge: surgeApplies ? parseSurgeDie(surgeDie, s.situation.templateModels) : { kind: 'none' },
    crit: fields.crit.value,
    dodge: fields.dodge.value,
    armourTarget,
    tough: fields.tough.value,
    evadeTarget,
    damage: fields.damage.value,
    reduce: fields.reduce.value,
    reduceMin1,
    hp: s.target.stat.hp,
    shield,
    models: Math.max(0, s.visible),
    marker: Math.max(0, s.marker),
    concentrated: fields.concentrated.value,
  }
  return {
    input,
    fields,
    evade: { on: evadeOn && evadePossible, auto: evadeAuto, sources: evadeSources, fixed: evadeFixed, possible: evadePossible },
    surge: { applies: surgeApplies, types: surgeTypes, die: surgeDie, overridden: surgeOverride !== null },
    hitTarget,
    armourTarget,
    evadeTarget,
  }
}

/** 고를 수 있는 무기 (능력 목록의 무기 프로필) */
export function unitWeapons(abilities: Ability[]): WeaponProfile[] {
  return abilities.filter((a): a is WeaponProfile => a.kind === 'weapon')
}
