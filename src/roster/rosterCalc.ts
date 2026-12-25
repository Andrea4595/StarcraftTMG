import type {
  Ability,
  CardGroup,
  Phase,
  RaceData,
  Roster,
  RosterUnitEntry,
  Rule,
  RuleAbility,
  TacticalCard,
  UnitCard,
  UnitType,
  Upgrade,
  WeaponProfile,
} from '../types'
import { localize, type Lang } from '../LangContext'
import { UNIT_TYPES } from '../types'
import { formatScaledCost, resolveScaledCost } from '../components/card/costDisplay'
import { forLabelWithScope, isPartialWeaponUpgrade, isSpecialistUpgrade, upgradeSealsBaseWeapon } from '../components/card/upgradeRules'
import { makeId } from './makeId'
import type { AbilitySelectionRef, UpgradeToggleRef, WeaponSummaryEntry, WeaponTone } from './components/AbilityChipsRow'

export { resolveScaledCost }

export function findUnit(race: RaceData, unitId: string): UnitCard | undefined {
  return race.units.find((u) => u.id === unitId)
}

export function findFactionCard(race: RaceData, roster: Roster): TacticalCard | undefined {
  return race.factionCards.find((c) => c.id === roster.factionCardId)
}

/**
 * '레이너 특공대'/'칼라이'/'네라짐'/'케리건의 군단'/'자가라의 군단'/'노바 비밀 작전'/'기사 계급'/'탈다림'/
 * '스투코프 군대' 태그는
 * 동명의 팩션 카드가 로스터에 선택돼
 * 있어야만 그 유닛이나 택티컬 카드를 포함할 수 있다는 뜻이다. 태그 이름이 곧 해당 팩션 카드의 id와
 * 같다. 유닛(UnitCard.tags)과 택티컬 카드(TacticalCard.tags) 양쪽에서 공용으로 쓴다.
 */
const FACTION_LOCKED_TAGS = new Set([
  "Raynor's Raiders",
  'Khalai',
  'Nerazim',
  "Kerrigan's Swarm",
  "Zagara's Swarm",
  'Nova Covert Ops',
  'Templar Caste',
  "Tal'darim",
  "Stukov's Forces",
])

/** 이 유닛이 특정 팩션 카드를 요구한다면(태그로 표시) 그 팩션 카드 id를 돌려준다. 카드 이름을
 *  UNIQUE 배지 옆에 별도 배지로 보여줄 때, 그리고 unitFactionMismatch가 함께 쓴다 */
export function unitRequiredFactionCardId(unit: UnitCard): string | undefined {
  return unit.tags.map((t) => t.name).find((name) => FACTION_LOCKED_TAGS.has(name))
}

/**
 * 이 유닛이 특정 팩션 카드를 요구하는데 로스터에 지금 선택된 팩션 카드가 다르거나 아예 없으면
 * true. 유닛 선택 모달에서 고를 수 없게 막을 때, 이미 추가된 유닛이 나중에 팩션을 바꿔서 더 이상
 * 조건을 만족하지 못하게 됐다고 경고할 때 함께 쓴다.
 */
export function unitFactionMismatch(unit: UnitCard, roster: Roster): boolean {
  const required = unitRequiredFactionCardId(unit)
  return required !== undefined && required !== roster.factionCardId
}

/** unitRequiredFactionCardId의 택티컬 카드 버전. 예: 공허 추적기는 'Nerazim' 태그를 가져 네라짐
 *  팩션 카드가 선택돼 있어야만 포함할 수 있다 */
export function tacticalCardRequiredFactionCardId(card: TacticalCard): string | undefined {
  return card.tags?.map((t) => t.name).find((name) => FACTION_LOCKED_TAGS.has(name))
}

/**
 * 이 유닛과 함께 넣을 수 없는 유닛(UnitCard.excludesUnitIds) 중 로스터에 이미 들어 있는 유닛.
 * 없으면 undefined. 유닛 선택 모달에서 고를 수 없게 막을 때 쓴다.
 */
export function unitExclusionConflict(race: RaceData, unit: UnitCard, roster: Roster): UnitCard | undefined {
  const excluded = unit.excludesUnitIds ?? []
  const conflictId = roster.units.map((e) => e.unitId).find((id) => excluded.includes(id))
  return conflictId ? findUnit(race, conflictId) : undefined
}

/** unitFactionMismatch의 택티컬 카드 버전 */
export function tacticalCardFactionMismatch(card: TacticalCard, roster: Roster): boolean {
  const required = tacticalCardRequiredFactionCardId(card)
  return required !== undefined && required !== roster.factionCardId
}

/** 카드 묶음(CardGroup)의 화면 표시 이름 */
export const CARD_GROUP_LABELS: Record<CardGroup, Rule> = {
  Creep: { en: 'Creep Card', ko: '점막 카드' },
  Virus: { en: 'Virus Card', ko: '바이러스 카드' },
}

/**
 * 카드 묶음(점막/바이러스)에 속한 카드인데, 지금 선택된 팩션 카드가 그 묶음을 요구하지 않으면 true.
 * 팩션 카드를 아직 고르지 않았을 때도 true — 어느 묶음을 넣어야 하는지 팩션이 정하기 때문이다.
 */
export function tacticalCardGroupMismatch(race: RaceData, card: TacticalCard, roster: Roster): boolean {
  if (!card.cardGroup) return false
  return findFactionCard(race, roster)?.requiredCardGroup !== card.cardGroup
}

/** 로스터에 들어 있는 택티컬 카드 중 이 묶음에 속한 카드의 장 수 */
export function rosterCardGroupCount(race: RaceData, roster: Roster, group: CardGroup): number {
  return roster.tacticalCardIds.filter((id) => race.tacticalCards.find((c) => c.id === id)?.cardGroup === group).length
}

/**
 * 팩션 카드가 요구하는 묶음 카드(정확히 한 장)를 몇 장 넣었는지. 요구하는 묶음이 없는 팩션이면 undefined.
 * count가 1이 아니면 로스터 화면에 경고를 띄운다.
 */
export function rosterRequiredCardGroupStatus(
  race: RaceData,
  roster: Roster,
): { group: CardGroup; count: number } | undefined {
  const group = findFactionCard(race, roster)?.requiredCardGroup
  if (!group) return undefined
  return { group, count: rosterCardGroupCount(race, roster, group) }
}

/** 지금 선택된 진영 카드가 요구하는 카드 묶음(점막/바이러스). 요구하지 않거나 진영 카드가 없으면 undefined */
export function requiredCardGroupOf(race: RaceData, roster: Roster): CardGroup | undefined {
  return findFactionCard(race, roster)?.requiredCardGroup
}

/** 이 묶음에 속한 카드 후보들 (종족 카드 목록 순서 그대로) */
export function cardGroupOptions(race: RaceData, group: CardGroup): TacticalCard[] {
  return race.tacticalCards.filter((c) => c.cardGroup === group)
}

/** 로스터에 들어 있는, 지금 진영 카드가 요구하는 묶음 카드 (아직 안 골랐으면 undefined) */
export function rosterGroupCard(race: RaceData, roster: Roster): TacticalCard | undefined {
  const group = requiredCardGroupOf(race, roster)
  if (!group) return undefined
  return groupedTacticalCards(race, roster).find(({ card }) => card.cardGroup === group)?.card
}

/** 로스터에 들어 있지만 지금 팩션에서 쓸 수 없는 묶음 카드들 (예: 스투코프 군대로 바꿨는데 남아 있는 점막 카드) */
export function rosterCardGroupMismatchedCards(race: RaceData, roster: Roster): TacticalCard[] {
  return groupedTacticalCards(race, roster)
    .map(({ card }) => card)
    .filter((card) => tacticalCardGroupMismatch(race, card, roster))
}

/** 카드/유닛 하나가 로스터에 있을 때 자동으로 추가돼야 하는 유닛 id들 (summonsUnitId를 가진 능력들) */
function summonedUnitIdsOf(abilities: Ability[]): string[] {
  return abilities
    .filter((a): a is RuleAbility => a.kind === 'rule' && a.summonsUnitId !== undefined)
    .map((a) => a.summonsUnitId as string)
}

/** 유닛의 기본 능력과 모든 업그레이드 능력 (업그레이드로 얻는 소환 능력도 찾을 수 있게) */
function unitAllAbilities(unit: UnitCard): Ability[] {
  return [...unit.abilities, ...unit.upgrades.map((u) => u.ability)]
}

/** 이 종족 데이터 안에서, 어떤 카드/유닛의 능력으로든 자동 소환되는 유닛인지 (수동 추가 목록에서 숨기는 데 쓴다) */
export function isAutoSummonedUnitId(race: RaceData, unitId: string): boolean {
  const fromUnits = race.units.some((u) => summonedUnitIdsOf(unitAllAbilities(u)).includes(unitId))
  const fromCards = [...race.factionCards, ...race.tacticalCards].some((c) =>
    summonedUnitIdsOf(c.cardAbilities).includes(unitId),
  )
  return fromUnits || fromCards
}

/**
 * entry.summonedBy(출처 카드/유닛 id)와 소환된 유닛 id를 "출처 이름 - 어빌리티 이름" 형태로 바꾼다.
 * 무엇이 왜 소환됐는지 한눈에 보이게 하려는 것. 출처를 찾을 수 없으면 id를, 능력을 찾을 수 없으면
 * 출처 이름만 돌려준다.
 */
export function summonSourceLabel(
  race: RaceData,
  sourceId: string,
  summonedUnitId: string,
  localize: (rule: Rule) => string,
): string {
  const unit = findUnit(race, sourceId)
  const card = unit ? undefined : [...race.factionCards, ...race.tacticalCards].find((c) => c.id === sourceId)
  const sourceName = unit ? localize(unit.name) : card ? localize(card.name) : sourceId

  const abilities: Ability[] = unit ? unitAllAbilities(unit) : (card?.cardAbilities ?? [])
  const ability = abilities.find((a) => a.kind === 'rule' && a.summonsUnitId === summonedUnitId)

  return ability ? `${sourceName} - ${localize(ability.name)}` : sourceName
}

/**
 * 로스터 유닛을 화면에 보여줄 순서로 정렬한다: 유닛 타입(Hero → Core → Elite → Support → Other) 순,
 * 같은 타입 안에서는 추가한 순서를 유지한다. 다른 유닛이 소환한 유닛은 그 소환 유닛 바로 아래에 붙인다
 * — 같은 소환 유닛이 여러 개면 실제로 소환 능력을 가진 항목들에 하나씩 차례로 나눠 붙이고, 남는 건
 * 마지막 항목 아래로 보낸다. 카드(팩션/택티컬)가 소환한 유닛이나 소환 유닛이 로스터에 없는 경우는
 * 자기 타입 자리에 일반 유닛처럼 섞는다. 저장된 순서는 바꾸지 않고 보여줄 때만 쓴다.
 */
export function sortedUnitEntries(race: RaceData, units: RosterUnitEntry[]): RosterUnitEntry[] {
  const typeRank = (entry: RosterUnitEntry) => {
    const unit = findUnit(race, entry.unitId)
    return unit ? UNIT_TYPES.indexOf(unit.type) : UNIT_TYPES.length
  }
  const sourceUnitIds = new Set(units.filter((e) => !e.summonedBy).map((e) => e.unitId))
  const attached = units.filter((e) => e.summonedBy && sourceUnitIds.has(e.summonedBy))
  const main = units
    .filter((e) => !attached.includes(e))
    .map((entry, i) => ({ entry, i, rank: typeRank(entry) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.entry)

  // 소환된 항목을 붙일 소환 유닛 항목 id → 그 아래에 붙을 소환 항목들
  const children = new Map<string, RosterUnitEntry[]>()
  const pending = new Map<string, RosterUnitEntry[]>()
  for (const e of attached) {
    const key = `${e.summonedBy}::${e.unitId}`
    pending.set(key, [...(pending.get(key) ?? []), e])
  }
  for (const [key, summoned] of pending) {
    const [sourceId, summonedUnitId] = key.split('::')
    const sources = main.filter((e) => e.unitId === sourceId && !e.summonedBy)
    const unit = findUnit(race, sourceId)
    const summoning = unit
      ? sources.filter((e) => summonedUnitIdsOf(unitActiveAbilities(unit, e)).includes(summonedUnitId))
      : []
    const targets = summoning.length > 0 ? summoning : sources
    summoned.forEach((e, i) => {
      const target = targets[Math.min(i, targets.length - 1)]
      children.set(target.id, [...(children.get(target.id) ?? []), e])
    })
  }

  return main.flatMap((e) => [e, ...(children.get(e.id) ?? [])])
}

interface SummonRequirement {
  /** 이 소환을 발생시키는 카드/유닛의 id. summonedBy 값이자, 화면에 보여줄 출처 이름을 찾는 키 */
  sourceId: string
  /** 자동으로 추가돼야 하는 유닛의 id */
  unitId: string
  /** 로스터 안에 이 출처가 몇 번 포함됐는지(=자동으로 있어야 할 개수) */
  count: number
}

/**
 * 지금 로스터 구성(팩션 카드/택티컬 카드/유닛)을 기준으로, 자동으로 존재해야 하는 소환 유닛과
 * 그 개수를 계산한다. 모든 소환 유닛은 스쿼드 tier가 하나뿐이고 미네랄/서플라이가 0이라 개수만
 * 맞으면 충분하고, 어떤 특정 항목이 어떤 소환자 '한 장'에 대응하는지는 구분할 필요가 없다.
 */
function collectSummonRequirements(race: RaceData, roster: Roster): SummonRequirement[] {
  const requirements: SummonRequirement[] = []

  const factionCard = findFactionCard(race, roster)
  if (factionCard) {
    for (const unitId of summonedUnitIdsOf(factionCard.cardAbilities)) {
      requirements.push({ sourceId: factionCard.id, unitId, count: 1 })
    }
  }

  const tacticalCounts = new Map<string, number>()
  for (const id of roster.tacticalCardIds) tacticalCounts.set(id, (tacticalCounts.get(id) ?? 0) + 1)
  for (const [id, count] of tacticalCounts) {
    const card = race.tacticalCards.find((c) => c.id === id)
    if (!card) continue
    for (const unitId of summonedUnitIdsOf(card.cardAbilities)) {
      requirements.push({ sourceId: card.id, unitId, count })
    }
  }

  // 유닛은 엔트리마다 장착한 업그레이드가 다를 수 있어(예: 리버의 '태양석 스캐럽' 업그레이드) 엔트리
  // 단위로 실제 적용 능력을 훑는다. 같은 출처/유닛 쌍은 syncSummonedUnits에서 개수가 합쳐진다.
  for (const entry of roster.units) {
    if (entry.summonedBy) continue
    const unit = findUnit(race, entry.unitId)
    if (!unit) continue
    for (const unitId of summonedUnitIdsOf(unitActiveAbilities(unit, entry))) {
      requirements.push({ sourceId: unit.id, unitId, count: 1 })
    }
  }

  return requirements
}

/**
 * 로스터의 자동 소환 유닛(RosterUnitEntry.summonedBy가 있는 항목) 개수를 지금 구성에 맞게 맞춘다.
 * 부족하면 추가하고, 출처가 사라졌거나 개수가 줄었으면 초과분을 제거한다. 맞춰야 할 게 없으면
 * 원래 roster 객체를 그대로 돌려줘 참조가 유지되게 한다(불필요한 재렌더/업로드 방지).
 */
export function syncSummonedUnits(race: RaceData, roster: Roster): Roster {
  const requirements = collectSummonRequirements(race, roster)
  const requiredByKey = new Map<string, SummonRequirement>()
  for (const req of requirements) {
    const key = `${req.sourceId}::${req.unitId}`
    const existing = requiredByKey.get(key)
    requiredByKey.set(key, existing ? { ...existing, count: existing.count + req.count } : req)
  }

  const existingByKey = new Map<string, RosterUnitEntry[]>()
  for (const entry of roster.units) {
    if (!entry.summonedBy) continue
    const key = `${entry.summonedBy}::${entry.unitId}`
    const list = existingByKey.get(key) ?? []
    list.push(entry)
    existingByKey.set(key, list)
  }

  const toRemove = new Set<string>()
  const toAdd: RosterUnitEntry[] = []

  for (const [key, list] of existingByKey) {
    const requiredCount = requiredByKey.get(key)?.count ?? 0
    for (const extra of list.slice(requiredCount)) toRemove.add(extra.id)
  }
  for (const [key, req] of requiredByKey) {
    const already = existingByKey.get(key)?.length ?? 0
    for (let i = already; i < req.count; i++) {
      toAdd.push({ id: makeId(), unitId: req.unitId, squadTierIndex: 0, upgradeIndexes: [], summonedBy: req.sourceId })
    }
  }

  if (toRemove.size === 0 && toAdd.length === 0) return roster
  return { ...roster, units: [...roster.units.filter((e) => !toRemove.has(e.id)), ...toAdd] }
}

/**
 * 카탈로그에서 고를 수 있는 스쿼드 tier 인덱스들.
 * 뒤에 나오는(더 많은 인원의) tier와 PTS가 완전히 같은 tier는 "더 적은 인원에 같은 값"이라
 * 고를 이유가 없어(dominated) 목록에서 제외한다 (예: Zealot 1인/160pt는 2-3인/160pt와 같은 값이라
 * 제외되지만, Stalker 1인/170pt는 2인/270pt와 값이 달라 그대로 남는다). tier가 하나뿐이면 그게
 * 유일한 선택지이므로 그대로 노출한다.
 */
export function catalogSquadTierIndexes(unit: UnitCard): number[] {
  if (unit.squad.length <= 1) return unit.squad.map((_, i) => i)
  return unit.squad
    .map((_, i) => i)
    .filter((i) => !unit.squad.slice(i + 1).some((later) => later.pts === unit.squad[i].pts))
}

/**
 * 편성에서 고를 수 없는(dominated) 등급 칸을 눌렀을 때 띄우는 안내(줄 목록). 고를 수 있는 칸이면 null.
 * 이런 칸은 구성 선택지가 아니라(규칙서 9.1.6) 게임 중 모형을 잃어 인구수가 내려갈 때(6.1) 쓰는 칸이다.
 * 글 속 'N 항목'/'Part N'은 화면에서 규칙서 링크가 된다(splitRuleRefs).
 */
export function squadTierUnavailableNotice(unit: UnitCard, index: number): { ko: string[]; en: string[] } | null {
  const selectable = catalogSquadTierIndexes(unit)
  const tier = unit.squad[index]
  if (!tier || selectable.includes(index)) return null
  const range = (t: { modelMin: number; modelMax: number }, dash: string) =>
    t.modelMin === t.modelMax ? `${t.modelMax}` : `${t.modelMin}${dash}${t.modelMax}`
  // 숫자 끝소리에 맞춘 주격 조사: 2(이)·4(사)·5(오)·9(구)는 받침이 없어 '가'
  const subj = (n: number) => ('2459'.includes(String(n).slice(-1)) ? '가' : '이')
  const lossLine = {
    ko: `${range(tier, '~')}기 칸은 게임 중 손실로 줄었을 때 인구수 ${tier.supply}${subj(tier.supply)} 된다는 표시예요 (6.1 항목).`,
    en: `The ${range(tier, '–')} box only shows that a squad reduced to that size by losses has Supply ${tier.supply} (Part 6.1).`,
  }
  const first = selectable[0]
  if (first !== undefined && first > index) {
    const counts = selectable.map((i) => unit.squad[i].modelMax)
    const koList = counts.length > 1 ? `${counts.slice(0, -1).join('기, ')}기 또는 ${counts[counts.length - 1]}기` : `${counts[0]}기`
    const enList = counts.length > 1 ? `${counts.slice(0, -1).join(', ')} or ${counts[counts.length - 1]}` : `${counts[0]}`
    return {
      ko: [`편성은 ${koList}만 가능해요 (규칙서 9.1.6 항목).`, lossLine.ko],
      en: [`This unit can only be fielded at ${enList} models (Part 9.1.6).`, lossLine.en],
    }
  }
  const better = selectable.find((i) => i > index && unit.squad[i].pts === tier.pts)
  const max = better !== undefined ? unit.squad[better].modelMax : undefined
  return {
    ko: [
      max !== undefined
        ? `${range(tier, '~')}기로는 편성할 수 없어요. ${max}기와 비용이 같아 구성 선택지에 없어요 (규칙서 9.1.6 항목).`
        : `${range(tier, '~')}기로는 편성할 수 없어요 (규칙서 9.1.6 항목).`,
      lossLine.ko,
    ],
    en: [
      max !== undefined
        ? `${range(tier, '–')} models isn't a composition option: it costs the same as ${max} (Part 9.1.6).`
        : `${range(tier, '–')} models isn't a composition option (Part 9.1.6).`,
      lossLine.en,
    ],
  }
}

/**
 * 유닛에 장착된 업그레이드 목록. entry.upgradeIndexes는 사용자가 켠 순서라 그대로 쓰면 화면마다
 * 활성화 순서로 뒤죽박죽 보이므로, 유닛 카드에 나열된 순서(index 오름차순)로 정렬해 돌려준다.
 */
export function unitEquippedUpgrades(unit: UnitCard, entry: RosterUnitEntry): Upgrade[] {
  return [...entry.upgradeIndexes]
    .sort((a, b) => a - b)
    .map((i) => unit.upgrades[i])
    .filter((u): u is NonNullable<typeof u> => u !== undefined)
}

/**
 * 이 업그레이드와 같은 무기(forId)를 대체하는 다른 무기 업그레이드들의 인덱스. 하나를 켜면 이들은
 * 자동으로 꺼져야 한다 — 같은 기본 무기를 두 번 대체할 수는 없다.
 * 단, 일부 모델만 쓰는 무기 업그레이드(SPECIALIST, 원하는 모델만)끼리는 서로 배타적이지 않다. 서로 다른
 * 모델에게 하나씩 쥐여줄 수 있기 때문이다 (예: 감염된 해병의 감염된 미사일 발사기 2종과 야생 변이).
 */
export function upgradeExclusiveWith(unit: UnitCard, index: number): number[] {
  const target = unit.upgrades[index]
  if (!target || target.ability.kind !== 'weapon' || !target.forId) return []
  return unit.upgrades
    .map((_, i) => i)
    .filter((i) => {
      const other = unit.upgrades[i]
      if (i === index || other.ability.kind !== 'weapon' || other.forId !== target.forId) return false
      return !(isPartialWeaponUpgrade(target) && isPartialWeaponUpgrade(other))
    })
}

/**
 * '원하는 모형만'(perModel) 업그레이드를 고를 수 있는 최대 모형 수. 스페셜리스트 무기를 든 모형은 빼고
 * 나머지 모형마다 하나씩 고를 수 있다 (예: 감염된 해병 6기 + 미사일 발사기 2종 → 야생 변이 최대 4)
 */
export function perModelUpgradeMax(unit: UnitCard, entry: UpgradePick): number {
  const tier = unit.squad[Math.min(Math.max(entry.squadTierIndex, 0), unit.squad.length - 1)]
  if (!tier) return 1
  const specialists = entry.upgradeIndexes.filter((i) => {
    const u = unit.upgrades[i]
    return u !== undefined && isSpecialistUpgrade(u)
  }).length
  return Math.max(1, tier.modelMax - specialists)
}

/** 켜진 업그레이드를 몇 모형이 골랐는지. perModel이 아닌 업그레이드는 늘 1 */
export function unitUpgradeCount(unit: UnitCard, entry: UpgradePick, index: number): number {
  if (!unit.upgrades[index]?.perModel) return 1
  const stored = entry.upgradeCounts?.[String(index)] ?? 1
  return Math.min(Math.max(stored, 1), perModelUpgradeMax(unit, entry))
}

/** 업그레이드 선택만 보는 함수들이 받는 로스터 항목의 일부 */
export type UpgradePick = Pick<RosterUnitEntry, 'upgradeIndexes' | 'squadTierIndex' | 'upgradeCounts'>

/**
 * 원래 무기(weaponId)를 아직 든 모형 수. 일부 모형만 쓰는 무기 업그레이드(전문가 무기는 1기, 원하는 모형만은
 * 고른 수)가 그 무기를 대신한 모형을 뺀다. 그런 업그레이드가 없으면 undefined (모두 든다).
 * 예: 감염된 해병 6기 + 야생 변이 3기 → 감염된 가우스 소총 3기, 야생 변이 6기 → 0기 (아무도 못 쏜다)
 */
export function baseWeaponCarriers(unit: UnitCard, entry: UpgradePick, weaponId: string): number | undefined {
  const tier = unit.squad[Math.min(Math.max(entry.squadTierIndex, 0), unit.squad.length - 1)]
  if (!tier) return undefined
  let taken = 0
  let any = false
  for (const i of entry.upgradeIndexes) {
    const u = unit.upgrades[i]
    if (!u || u.forId !== weaponId || !isPartialWeaponUpgrade(u)) continue
    any = true
    taken += unitUpgradeCount(unit, entry, i)
  }
  return any ? Math.max(0, tier.modelMax - taken) : undefined
}

/**
 * 이 무기를 든 모형 수. 전문가 무기는 1기, 원하는 모형만 무기는 고른 수, 일부 모형이 바꿔 든 기본 무기는 남은 수.
 * 그 밖의 무기는 undefined (유닛의 모든 모형이 든다)
 */
export function weaponModelCount(unit: UnitCard, entry: UpgradePick, weaponId: string): number | undefined {
  const index = unit.upgrades.findIndex((u) => u.ability.id === weaponId)
  if (index >= 0 && entry.upgradeIndexes.includes(index)) {
    const u = unit.upgrades[index]
    if (isSpecialistUpgrade(u)) return 1
    if (u.perModel) return unitUpgradeCount(unit, entry, index)
    return undefined
  }
  return baseWeaponCarriers(unit, entry, weaponId)
}

export function unitEntryMineralCost(unit: UnitCard, entry: RosterUnitEntry): number {
  const tier = unit.squad[entry.squadTierIndex]
  if (!tier) return 0
  const upgradesCost = entry.upgradeIndexes.reduce((sum, idx) => {
    const upgrade = unit.upgrades[idx]
    if (!upgrade) return sum
    return sum + resolveScaledCost(upgrade.pts, entry.squadTierIndex) * unitUpgradeCount(unit, entry, idx)
  }, 0)
  return tier.pts + upgradesCost
}

export function rosterMineralTotal(race: RaceData, roster: Roster): number {
  return roster.units.reduce((sum, entry) => {
    const unit = findUnit(race, entry.unitId)
    if (!unit) return sum
    return sum + unitEntryMineralCost(unit, entry)
  }, 0)
}

/** 모든 유닛 항목의(현재 선택된 스쿼드 등급 기준) 서플라이 합. 슬롯 예산과 달리 유닛 타입 구분 없이 전체 총합 하나만 필요할 때 쓴다 */
export function rosterSupplyTotal(race: RaceData, roster: Roster): number {
  return roster.units.reduce((sum, entry) => {
    const unit = findUnit(race, entry.unitId)
    const tier = unit?.squad[entry.squadTierIndex]
    return sum + (tier?.supply ?? 0)
  }, 0)
}

/** tacticalCardIds는 멀티셋(중복 id = 여러 장)이므로 id마다 race.tacticalCards에서 다시 찾아 개수만큼 나열한다 */
function includedTacticalCards(race: RaceData, roster: Roster): TacticalCard[] {
  const factionCard = findFactionCard(race, roster)
  const picked = roster.tacticalCardIds
    .map((id) => race.tacticalCards.find((c) => c.id === id))
    .filter((c): c is TacticalCard => c !== undefined)
  return [...(factionCard ? [factionCard] : []), ...picked]
}

/** 로스터에 포함된 택티컬 카드(팩션 카드 제외)를 id별로 묶어 카드 원본과 개수를 함께 반환한다 */
export function groupedTacticalCards(race: RaceData, roster: Roster): { card: TacticalCard; count: number }[] {
  const counts = new Map<string, number>()
  for (const id of roster.tacticalCardIds) {
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([id, count]) => {
      const card = race.tacticalCards.find((c) => c.id === id)
      return card ? { card, count } : null
    })
    .filter((v): v is { card: TacticalCard; count: number } => v !== null)
    // 점막/바이러스 카드는 진영 카드에 딸린 필수 카드라, 어디서 보여주든 다른 택티컬 카드보다 앞에 둔다
    .sort((a, b) => Number(b.card.cardGroup !== undefined) - Number(a.card.cardGroup !== undefined))
}

/** 플레이 모드 화면에 나열하는 팩션/택티컬 카드 한 장. 같은 택티컬 카드를 여러 장 채용했으면 장마다 별도 항목이 된다 */
export interface ReferenceCardSlot {
  card: TacticalCard
  isFactionCard: boolean
  /** 소모 상태(Roster.consumedCardKeys)를 식별하는 키. 택티컬 카드는 같은 카드 중 몇 번째 장인지까지 붙는다 */
  key: string
}

/** 팩션 카드를 맨 앞에, 그 뒤로 택티컬 카드를 장 단위로 펼쳐 나열한다 (같은 카드끼리는 붙어 있다) */
export function referenceCardSlots(race: RaceData, roster: Roster): ReferenceCardSlot[] {
  const slots: ReferenceCardSlot[] = []
  const factionCard = findFactionCard(race, roster)
  if (factionCard) slots.push({ card: factionCard, isFactionCard: true, key: `faction:${factionCard.id}` })
  for (const { card, count } of groupedTacticalCards(race, roster)) {
    for (let i = 0; i < count; i++) slots.push({ card, isFactionCard: false, key: `tactical:${card.id}#${i}` })
  }
  return slots
}

export function isCardConsumed(roster: Roster, key: string): boolean {
  return roster.consumedCardKeys?.includes(key) ?? false
}

/**
 * 로스터에서 빠진 카드(장 수가 줄었거나 팩션 카드를 바꾼 경우)의 소모 기록을 지운다. 그대로 두면 나중에
 * 같은 카드를 다시 넣었을 때 처음부터 소모된 상태로 보인다. 지울 게 없으면 원래 객체를 그대로 돌려준다.
 */
export function pruneConsumedCards(race: RaceData, roster: Roster): Roster {
  const keys = roster.consumedCardKeys
  if (!keys || keys.length === 0) return roster
  const valid = new Set(referenceCardSlots(race, roster).map((s) => s.key))
  const kept = keys.filter((k) => valid.has(k))
  return kept.length === keys.length ? roster : { ...roster, consumedCardKeys: kept }
}

export function rosterGasTotal(race: RaceData, roster: Roster): number {
  return roster.tacticalCardIds.reduce((sum, id) => {
    const card = race.tacticalCards.find((c) => c.id === id)
    return sum + (card?.gasPts ?? 0)
  }, 0)
}

/** 가스 예산은 미네랄 예산의 1/10로 고정 */
export function rosterGasCap(roster: Roster): number {
  return Math.floor(roster.mineralCap / 10)
}

export function rosterResourceTotal(race: RaceData, roster: Roster): number {
  return includedTacticalCards(race, roster).reduce((sum, c) => sum + c.resource, 0)
}

export interface SlotUsage {
  unitType: UnitType
  budget: number
  used: number
}

/** 카드에서 슬롯을 부여받는 타입들. 'Other'는 어떤 카드도 슬롯을 부여하지 않아 예산 개념이 없다 */
export const TRACKED_UNIT_TYPES: UnitType[] = UNIT_TYPES.filter((t) => t !== 'Other')

/** 슬롯 수치는 '해당 타입 유닛의 Supply 합이 이 값을 넘을 수 없다'는 예산으로 해석함 */
export function rosterSlotUsage(race: RaceData, roster: Roster): SlotUsage[] {
  const budget = new Map<UnitType, number>()
  for (const card of includedTacticalCards(race, roster)) {
    for (const slot of card.slot) {
      budget.set(slot.unitType, (budget.get(slot.unitType) ?? 0) + slot.count)
    }
  }

  const used = new Map<UnitType, number>()
  for (const entry of roster.units) {
    const unit = findUnit(race, entry.unitId)
    const tier = unit?.squad[entry.squadTierIndex]
    if (!unit || !tier) continue
    used.set(unit.type, (used.get(unit.type) ?? 0) + tier.supply)
  }

  return TRACKED_UNIT_TYPES.filter((t) => budget.has(t) || used.has(t)).map((unitType) => ({
    unitType,
    budget: budget.get(unitType) ?? 0,
    used: used.get(unitType) ?? 0,
  }))
}

/** isUnique 유닛/택티컬 카드가 중복 포함됐는지 검사 (id 기준). 화면에 표시할 이름은 호출부에서 localize한다 */
export function rosterUniqueViolations(race: RaceData, roster: Roster): Rule[] {
  const violations: Rule[] = []

  const unitIdCounts = new Map<string, number>()
  for (const entry of roster.units) {
    unitIdCounts.set(entry.unitId, (unitIdCounts.get(entry.unitId) ?? 0) + 1)
  }
  for (const [id, count] of unitIdCounts) {
    const unit = findUnit(race, id)
    if (unit?.isUnique && count > 1) violations.push(unit.name)
  }

  const tacticalCardIdCounts = new Map<string, number>()
  for (const id of roster.tacticalCardIds) {
    tacticalCardIdCounts.set(id, (tacticalCardIdCounts.get(id) ?? 0) + 1)
  }
  for (const [id, count] of tacticalCardIdCounts) {
    const card = race.tacticalCards.find((c) => c.id === id)
    if (card?.isUnique && count > 1) violations.push(card.name)
  }

  return violations
}

/** 함께 넣을 수 없는 유닛 쌍(UnitCard.excludesUnitIds)이 로스터에 같이 들어 있는지 검사. 쌍마다 한 번만 담는다 */
export function rosterExclusionViolations(race: RaceData, roster: Roster): [Rule, Rule][] {
  const violations: [Rule, Rule][] = []
  const unitIds = [...new Set(roster.units.map((e) => e.unitId))]
  for (const [i, id] of unitIds.entries()) {
    const unit = findUnit(race, id)
    if (!unit?.excludesUnitIds) continue
    for (const otherId of unitIds.slice(i + 1)) {
      const other = findUnit(race, otherId)
      if (other && unit.excludesUnitIds.includes(otherId)) violations.push([unit.name, other.name])
    }
  }
  return violations
}

/**
 * 이 유닛 엔트리에 실제로 적용된 능력만 반환한다: 기본 능력 중 활성 업그레이드로 대체(봉인)된 것은 빼고,
 * 활성 업그레이드가 제공하는 능력을 더한다. AbilitiesSection의 sealedWeaponNames 계산과 동일한 규칙
 * (SPECIALIST 키워드가 붙은 무기 업그레이드는 원본을 대체하지 않고 같이 쓰인다)을 따른다.
 */
/** 이 유닛의 실제 적용 능력을, 업그레이드로 얻은 것인지 표시(isUpgrade)와 함께 돌려준다 */
function unitActiveAbilitiesTagged(unit: UnitCard, entry: RosterUnitEntry): { ability: Ability; isUpgrade: boolean }[] {
  const activeUpgrades = entry.upgradeIndexes
    .map((i) => unit.upgrades[i])
    .filter((u): u is UnitCard['upgrades'][number] => u !== undefined)

  const sealedIds = sealedWeaponIds(unit, entry.upgradeIndexes, entry)

  const baseAbilities = unit.abilities.filter((a) => !sealedIds.has(a.id)).map((ability) => ({ ability, isUpgrade: false }))
  const upgradeAbilities = activeUpgrades.map((u) => ({ ability: u.ability, isUpgrade: true }))
  return [...baseAbilities, ...upgradeAbilities]
}

export function unitActiveAbilities(unit: UnitCard, entry: RosterUnitEntry): Ability[] {
  return unitActiveAbilitiesTagged(unit, entry).map((a) => a.ability)
}

/**
 * 보급품 한도를 계산할 때 이 유닛의 인구수를 대신할 값 (예: 의무관 '고급 의무관 시설' → 0).
 * 그런 능력이 없으면 undefined. 인구수 자체(점령·목표 등)는 바뀌지 않는다
 */
export function supplyPoolOverride(unit: UnitCard, entry: RosterUnitEntry): number | undefined {
  for (const a of unitActiveAbilities(unit, entry)) {
    if (a.kind === 'rule' && a.supplyOverride !== undefined) return a.supplyOverride
  }
  return undefined
}

/**
 * 이 유닛의 업그레이드 능력이 대체(FOR)하는 원본 능력의 로컬라이즈된 이름을 조회하는 함수를 만든다.
 * 업그레이드가 아니거나 forId가 없으면 undefined를 돌려준다. AbilityChipsRow처럼 능력 하나만 아는
 * 문맥(칩, 단독 상세 모달)에서 AbilitiesSection.resolveForName과 동등한 정보를 얻기 위해 쓴다.
 */
export function unitForLabelResolver(
  unit: UnitCard,
  localize: (rule: Rule) => string,
): (ability: Ability) => string | undefined {
  const upgradeByAbility = new Map<Ability, Upgrade>()
  for (const upgrade of unit.upgrades) {
    if (upgrade.forId) upgradeByAbility.set(upgrade.ability, upgrade)
  }
  return (ability) => {
    const upgrade = upgradeByAbility.get(ability)
    if (!upgrade?.forId) return undefined
    const found = unit.abilities.find((a) => a.id === upgrade.forId)
    return forLabelWithScope(found ? localize(found.name) : upgrade.forId, upgrade, localize)
  }
}

/**
 * 이름 직접 언급으로 찾은 연관 어빌리티/무기(ability)를 눌렀을 때 열 상세 모달의 참조를 만든다.
 * 무기면 그 무기가 속한 페이즈의 종합 모달(사격/근접 공격)로, 룰 어빌리티면 단독 상세 모달로
 * 이동한다. entryId가 없으면(로스터 항목을 확정할 수 없을 때) 무기 참조의 entryId는 빈 문자열로 채워지므로, 호출부가 entryId 유무로 클릭 가능 여부를
 * 미리 걸러야 한다.
 */
export function abilitySelectionRefFor(
  unit: UnitCard,
  ability: Ability,
  ctx: {
    sourceId: string
    sourceLabel: string
    unitType?: UnitType
    entryId?: string
    localize: (rule: Rule) => string
    /** true면(로스터 편집 화면) 대상이 업그레이드 능력일 때 PTS 토글 버튼 정보를 함께 채운다 */
    interactive?: boolean
  },
): AbilitySelectionRef {
  if (ability.kind === 'weapon') {
    return {
      kind: 'weapon-summary',
      sourceLabel: ctx.sourceLabel,
      sourceId: ctx.sourceId,
      unitType: ctx.unitType,
      label: ability.phase === 'Assault' ? FIRE_LABEL : MELEE_LABEL,
      entryId: ctx.entryId ?? '',
      phase: ability.phase,
    }
  }
  const upgradeIndex = unit.upgrades.findIndex((u) => u.ability.id === ability.id)
  const upgrade = upgradeIndex >= 0 ? unit.upgrades[upgradeIndex] : undefined
  return {
    kind: 'ability',
    ability,
    sourceLabel: ctx.sourceLabel,
    sourceId: ctx.sourceId,
    unitType: ctx.unitType,
    entryId: ctx.entryId,
    forLabel: unitForLabelResolver(unit, ctx.localize)(ability),
    upgradeToggle:
      ctx.interactive && upgrade && ctx.entryId
        ? { entryId: ctx.entryId, upgradeIndex, pts: upgrade.pts, exclusiveWith: upgradeExclusiveWith(unit, upgradeIndex) }
        : undefined,
  }
}

/**
 * 이름 직접 언급으로 찾은 연관 어빌리티/무기(ability)가 지금 활성인지, 업그레이드라면 비용이 얼마인지
 * 알려준다. 기본 능력(업그레이드가 아님)은 항상 활성으로, 비용 없이 취급한다.
 *
 * activeIndexes를 지정하지 않으면(로스터 항목을 확정할 수 없을 때) 항상 활성으로 본다 — 플레이 모드 화면의 유닛 상세 카드처럼 애초에 활성인 것만 골라
 * 넘긴 목록에서도 이 함수를 그대로 쓸 수 있도록 하기 위해서다.
 */
/**
 * 지금 활성화된 업그레이드가 대체(봉인)하는 기본 무기 id들. 일부 모델만 쓰는 무기 업그레이드
 * (SPECIALIST, 원하는 모델만)는 나머지 모델이 여전히 원래 무기를 쓰므로 원본을 봉인하지 않는다.
 */
function sealedWeaponIds(unit: UnitCard, activeIndexes: number[], pick?: Omit<UpgradePick, 'upgradeIndexes'>): Set<string> {
  const sealed = new Set<string>()
  for (const i of activeIndexes) {
    const upgrade = unit.upgrades[i]
    if (upgrade?.forId && upgradeSealsBaseWeapon(upgrade)) sealed.add(upgrade.forId)
    // 일부 모형만 쓰는 업그레이드가 모든 모형을 가져가면 원래 무기를 든 모형이 없다 (야생 변이 6기 → 소총 없음)
    else if (pick && upgrade?.forId && baseWeaponCarriers(unit, { ...pick, upgradeIndexes: activeIndexes }, upgrade.forId) === 0)
      sealed.add(upgrade.forId)
  }
  return sealed
}

export function abilityActiveState(
  unit: UnitCard,
  ability: Ability,
  ctx: { activeIndexes?: number[]; squadTierIndex?: number; upgradeCounts?: Record<string, number> },
): { active: boolean; cost?: string } {
  const upgradeIndex = unit.upgrades.findIndex((u) => u.ability.id === ability.id)
  if (upgradeIndex === -1) {
    /** 기본 능력: 활성 업그레이드가 대체(봉인)하고 있으면 비활성으로 취급한다 */
    const pick = ctx.squadTierIndex !== undefined ? { squadTierIndex: ctx.squadTierIndex, upgradeCounts: ctx.upgradeCounts } : undefined
    const sealed = ctx.activeIndexes ? sealedWeaponIds(unit, ctx.activeIndexes, pick).has(ability.id) : false
    return { active: !sealed }
  }
  const upgrade = unit.upgrades[upgradeIndex]
  return {
    active: ctx.activeIndexes ? ctx.activeIndexes.includes(upgradeIndex) : true,
    cost:
      ctx.squadTierIndex !== undefined
        ? String(resolveScaledCost(upgrade.pts, ctx.squadTierIndex))
        : formatScaledCost(upgrade.pts),
  }
}

/** unitAbilityChipEntries가 돌려주는 능력 하나. 기본 능력이면 upgradeActive가 undefined다 */
export interface AbilityChipEntry {
  ability: Ability
  /** 업그레이드에서 나온 능력일 때만 지정: 로스터에서 지금 이 업그레이드가 켜져 있는지 */
  upgradeActive?: boolean
  /** 업그레이드에서 나온 능력일 때만 지정: 현재 스쿼드 등급 기준 비용 */
  upgradePts?: number
}

/**
 * 로스터 편집 화면 전용: unitActiveAbilities와 달리 꺼진 업그레이드의 능력도 함께 반환한다(대신
 * upgradeActive: false로 표시). 활성 업그레이드에 봉인된 기본 능력도 빼지 않고 그대로 남기되,
 * 마찬가지로 upgradeActive: false를 줘서 꺼진 업그레이드와 같은 톤(어둡게)으로 보이게 한다 — 칩이
 * 통째로 사라지면 이 유닛에 그 무기/능력이 원래 있었다는 사실 자체를 잊기 쉽다.
 */
export function unitAbilityChipEntries(unit: UnitCard, entry: RosterUnitEntry): AbilityChipEntry[] {
  const activeIndexes = new Set(entry.upgradeIndexes)
  const sealedIds = sealedWeaponIds(unit, entry.upgradeIndexes, entry)

  const baseEntries: AbilityChipEntry[] = unit.abilities.map((ability) => ({
    ability,
    upgradeActive: sealedIds.has(ability.id) ? false : undefined,
  }))

  const upgradeEntries: AbilityChipEntry[] = unit.upgrades.map((u, i) => ({
    ability: u.ability,
    upgradeActive: activeIndexes.has(i),
    upgradePts: resolveScaledCost(u.pts, entry.squadTierIndex),
  }))

  return [...baseEntries, ...upgradeEntries]
}

/** 무기 종합 칩의 이름 앞에 붙는 라벨 */
export const FIRE_LABEL: Rule = { en: 'Fire', ko: '원거리전' }
export const MELEE_LABEL: Rule = { en: 'Melee', ko: '근접전' }

/**
 * 이 유닛이 가진 특정 phase의 무기 프로필을 모두 모아 '사격'/'근접 공격' 종합 칩에 쓸 형태로
 * 정리한다. 대체되지 않은 기본 무기는 'base', 활성 업그레이드로 얻은 무기는 'active', 업그레이드가
 * 있지만 켜지지 않았거나(미선택) 다른 활성 업그레이드에 봉인된 기본 무기는 'inactive'로 분류한다 —
 * unitAbilityChipEntries가 이미 이 세 가지를 upgradeActive(undefined/true/false)로 구분해주므로
 * 그대로 물려받는다. 업그레이드로 나온 무기는 상세 모달의 켜기/끄기 버튼에 쓸 upgradeToggle도 함께
 * 채운다 — 실제로 그 버튼을 누를 수 있게 할지는 호출부(모달)가 따로 결정한다(플레이 모드는 읽기 전용).
 */
export function unitWeaponSummaryEntries(
  unit: UnitCard,
  entry: RosterUnitEntry,
  phase: Phase,
  localize: (rule: Rule) => string,
): WeaponSummaryEntry[] {
  const forFor = unitForLabelResolver(unit, localize)
  const upgradeIndexByAbility = new Map<Ability, number>(unit.upgrades.map((u, i) => [u.ability, i]))
  return unitAbilityChipEntries(unit, entry)
    .filter((e) => e.ability.kind === 'weapon' && e.ability.phase === phase)
    .map((e) => {
      const tone: WeaponTone = e.upgradeActive === undefined ? 'base' : e.upgradeActive ? 'active' : 'inactive'
      const i = upgradeIndexByAbility.get(e.ability)
      const upgradeToggle: UpgradeToggleRef | undefined =
        i === undefined
          ? undefined
          : { entryId: entry.id, upgradeIndex: i, pts: unit.upgrades[i].pts, exclusiveWith: upgradeExclusiveWith(unit, i) }
      return { ability: e.ability as WeaponProfile, tone, forLabel: forFor(e.ability), upgradeToggle }
    })
}

/** 이 유닛의 어썰트 페이즈(원거리) 무기 프로필을 '사격' 종합 칩에 쓸 형태로 정리한다 */
export function unitRangedWeaponEntries(
  unit: UnitCard,
  entry: RosterUnitEntry,
  localize: (rule: Rule) => string,
): WeaponSummaryEntry[] {
  return unitWeaponSummaryEntries(unit, entry, 'Assault', localize)
}

/** 이 유닛의 컴뱃 페이즈(근접) 무기 프로필을 '근접 공격' 종합 칩에 쓸 형태로 정리한다 */
export function unitMeleeWeaponEntries(
  unit: UnitCard,
  entry: RosterUnitEntry,
  localize: (rule: Rule) => string,
): WeaponSummaryEntry[] {
  return unitWeaponSummaryEntries(unit, entry, 'Combat', localize)
}

export interface PhaseAbilityGroup {
  /** 화면에 보여줄 이름. 같은 유닛이 로스터에 여러 장이면 "해병 #2"처럼 번호가 붙는다 */
  sourceLabel: string
  /**
   * 안정적인 id(유닛/카드 원본 id). sourceLabel과 달리 로스터에 같은 유닛이 몇 장 있든 항상 같은 값이다.
   */
  sourceId: string
  /** 유닛에서 나온 그룹일 때만 지정 (색상 강조용) */
  unitType?: UnitType
  abilities: Ability[]
}

/** 로스터에 포함된 모든 카드/유닛의 능력을 출처별로 묶는다 (페이즈 필터는 호출부에서 따로 적용) */
function rosterAbilitySources(race: RaceData, roster: Roster, lang: Lang): PhaseAbilityGroup[] {
  const groups: PhaseAbilityGroup[] = []

  const factionCard = findFactionCard(race, roster)
  if (factionCard) {
    groups.push({
      sourceLabel: localize(factionCard.name, lang),
      sourceId: factionCard.id,
      abilities: factionCard.cardAbilities,
    })
  }

  for (const { card } of groupedTacticalCards(race, roster)) {
    groups.push({ sourceLabel: localize(card.name, lang), sourceId: card.id, abilities: card.cardAbilities })
  }

  const idTotal = new Map<string, number>()
  for (const entry of roster.units) idTotal.set(entry.unitId, (idTotal.get(entry.unitId) ?? 0) + 1)
  const idSeen = new Map<string, number>()

  for (const entry of roster.units) {
    const unit = findUnit(race, entry.unitId)
    if (!unit) continue
    const seen = (idSeen.get(entry.unitId) ?? 0) + 1
    idSeen.set(entry.unitId, seen)
    const unitLabel = localize(unit.name, lang)
    const sourceLabel = (idTotal.get(entry.unitId) ?? 0) > 1 ? `${unitLabel} #${seen}` : unitLabel

    groups.push({ sourceLabel, sourceId: unit.id, unitType: unit.type, abilities: unitActiveAbilities(unit, entry) })
  }

  return groups
}

function byPhase(ability: Ability, phase: Phase): boolean {
  return ability.phase === phase || ability.phase === 'Any'
}

/** 로스터에 포함된 모든 카드/유닛 중, 지정한 페이즈(+Any)에 실제로 쓸 수 있는 능력만 출처별로 묶어 반환한다 */
export function rosterAbilitiesByPhase(race: RaceData, roster: Roster, phase: Phase, lang: Lang): PhaseAbilityGroup[] {
  return rosterAbilitySources(race, roster, lang)
    .map((g) => ({ ...g, abilities: g.abilities.filter((a) => byPhase(a, phase)) }))
    .filter((g) => g.abilities.length > 0)
}
