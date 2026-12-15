import { UNIT_TYPES, type RaceData, type Roster, type Rule, type UnitCard } from '../types'

/** 모형 종류 id → 가진 수 (보유 모형). 키가 없으면 0으로 본다 */
export type OwnedCounts = Record<string, number>

/**
 * 같은 모형을 쓰는 카드들. 'Raynor's Raider (Marine)'처럼 이름 끝 괄호에 기본 유닛을 적은 카드는 그 기본 유닛의
 * 모형을 쓴다. 괄호로 드러나지 않는 것만 여기 적는다
 */
const MODEL_KIND_OVERRIDES: Record<string, string> = {
  'Nova Assault Mode': 'Nova',
  'Nova Stealth Mode': 'Nova',
  'Infested Trooper': 'Infested Marine',
  'Solarite Scarab': 'Scarab',
  'Phasing Scarab': 'Scarab',
  // 저그 감염된 골리앗·공성전차는 테란 골리앗·공성전차 모형을 그대로 쓴다. 모형 종류 id가 같아 두 종족이 보유 수를 함께 쓴다
  'Infested Goliath': 'Goliath',
  'Infested Siege Tank': 'Siege Tank',
}

/** 다른 종족과 함께 쓰는 모형 종류. 한 종족에서 적은 수만으로 다른 종족까지 '보유 모형을 적었다'고 보지 않게 한다 */
const SHARED_ACROSS_RACES_KINDS = new Set(['Goliath', 'Siege Tank'])

/**
 * 소환한 유닛 하나가 한 번에 하나씩만 올려 두는 모형 종류. 파괴자는 업그레이드로 갑충탄 3종을 모두 가져도
 * 지도 위에는 하나만 올라오므로, 같은 유닛이 소환하는 이 모형은 합치지 않고 가장 많은 쪽 하나로 센다
 */
const ONE_PER_SUMMONER_KINDS = new Set(['Scarab'])

/** 어떤 카드에도 그 이름 그대로 없는 모형 종류의 이름 */
const MODEL_KIND_LABELS: Record<string, Rule> = {
  Nova: { ko: '노바', en: 'Nova' },
  Goliath: { ko: '골리앗', en: 'Goliath' },
  'Siege Tank': { ko: '공성전차', en: 'Siege Tank' },
}

/** 이 유닛 카드가 쓰는 모형 종류 id */
export function modelKindOf(unitId: string): string {
  const override = MODEL_KIND_OVERRIDES[unitId]
  if (override) return override
  const base = /\(([^()]+)\)\s*$/.exec(unitId)
  return base ? base[1] : unitId
}

export interface ModelKind {
  id: string
  name: Rule
  /** 이 모형을 쓰는 카드들 (기본 유닛이 먼저) */
  units: UnitCard[]
}

/** 종족의 모형 종류 목록. 유닛 종류(영웅·핵심·정예·지원·기타) 순서 */
export function raceModelKinds(race: RaceData): ModelKind[] {
  const byId = new Map<string, ModelKind>()
  for (const unit of race.units) {
    const id = modelKindOf(unit.id)
    let kind = byId.get(id)
    if (!kind) {
      kind = { id, name: MODEL_KIND_LABELS[id] ?? unit.name, units: [] }
      byId.set(id, kind)
    }
    if (unit.id === id) {
      kind.name = unit.name
      kind.units.unshift(unit)
    } else {
      kind.units.push(unit)
    }
  }
  const typeRank = (k: ModelKind) => Math.min(...k.units.map((u) => UNIT_TYPES.indexOf(u.type)))
  return [...byId.values()]
    .map((k, i) => ({ k, i }))
    .sort((a, b) => typeRank(a.k) - typeRank(b.k) || a.i - b.i)
    .map(({ k }) => k)
}

/** 로스터에 필요한 모형 수 (모형 종류 id → 수). 유닛마다 고른 스쿼드 등급의 최대 모델 수를 더한다 */
export function rosterModelNeeds(race: RaceData, roster: Roster): Map<string, number> {
  const needs = new Map<string, number>()
  /** 소환한 유닛별로 한 번에 하나만 올리는 모형 (ONE_PER_SUMMONER_KINDS) */
  const perSummoner = new Map<string, { kind: string; count: number }>()
  for (const entry of roster.units) {
    const unit = race.units.find((u) => u.id === entry.unitId)
    if (!unit || unit.squad.length === 0) continue
    const tier = unit.squad[Math.min(Math.max(entry.squadTierIndex, 0), unit.squad.length - 1)]
    const kind = modelKindOf(unit.id)
    if (entry.summonedBy && ONE_PER_SUMMONER_KINDS.has(kind)) {
      const key = `${entry.summonedBy}::${kind}`
      perSummoner.set(key, { kind, count: Math.max(perSummoner.get(key)?.count ?? 0, tier.modelMax) })
      continue
    }
    needs.set(kind, (needs.get(kind) ?? 0) + tier.modelMax)
  }
  for (const { kind, count } of perSummoner.values()) needs.set(kind, (needs.get(kind) ?? 0) + count)
  return needs
}

/** 이 종족의 보유 모형을 한 번이라도 적었는지. 적기 전에는 부족 여부를 따지지 않는다 */
export function raceHasOwnedCounts(race: RaceData, counts: OwnedCounts): boolean {
  return race.units.some((u) => {
    const kind = modelKindOf(u.id)
    return !SHARED_ACROSS_RACES_KINDS.has(kind) && kind in counts
  })
}

export interface ModelShortage {
  kind: ModelKind
  need: number
  owned: number
}

/** 가진 모형보다 로스터가 더 많이 필요로 하는 모형 종류들 */
export function rosterModelShortages(race: RaceData, roster: Roster, counts: OwnedCounts): ModelShortage[] {
  const needs = rosterModelNeeds(race, roster)
  return raceModelKinds(race).flatMap((kind) => {
    const need = needs.get(kind.id) ?? 0
    const owned = counts[kind.id] ?? 0
    return need > owned ? [{ kind, need, owned }] : []
  })
}

