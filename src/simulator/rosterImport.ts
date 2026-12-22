import type { Roster, TacticalCard, UnitCard } from '../types'
import type { Side, UnitSetup } from '../engine'
import { decodeSharedRoster } from '../roster/rosterShare'
import { RACE_DATA, isSummon, supported } from './races'

/** 로스터 앱이 이 기기에 저장해 둔 로스터 (로그인했으면 동기화된 것도 여기 함께 있다) */
const STORAGE_KEY = 'tmg-roster-builder-state'

export function savedRosters(): Roster[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    const list: Roster[] = Array.isArray(parsed?.rosters) ? parsed.rosters : []
    return list
      .filter((r) => r && typeof r.raceId === 'string' && Array.isArray(r.units) && r.units.length > 0)
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  } catch {
    return []
  }
}

/**
 * 친구와 대전에서 가져간 임무·전장 카드를 이 기기에 저장된 같은 로스터에 적는다 (사용자 2026-12-22).
 * 다음에 그 로스터를 꺼내면 이 카드가 체크돼 있다. 로그인했으면 로스터 앱이 열릴 때 최신 updatedAt 쪽으로 클라우드에 올린다.
 * 같은 카드면 건드리지 않는다. 고친 로스터가 있으면 true
 */
export function saveRosterScenario(rosterId: string, missionCardIds: string[], battlefieldCardIds: string[]): boolean {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    const list: Roster[] | undefined = Array.isArray(parsed?.rosters) ? parsed.rosters : undefined
    const r = list?.find((x) => x?.id === rosterId)
    if (!list || !r) return false
    const same = (a: string[] | undefined, b: string[]) => (a ?? []).length === b.length && b.every((v) => (a ?? []).includes(v))
    if (same(r.missionCardIds, missionCardIds) && same(r.battlefieldCardIds, battlefieldCardIds)) return false
    const next = { ...r, missionCardIds, battlefieldCardIds, updatedAt: Date.now() }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...parsed, rosters: list.map((x) => (x === r ? next : x)) }))
    return true
  } catch {
    return false
  }
}

export interface ImportedRoster {
  name: string
  raceId: string
  units: UnitSetup[]
  /** 시뮬레이터가 아직 다루지 못해 빠진 유닛 (속도 없는 소환물: 포탑·수정탑 등) */
  skipped: UnitCard[]
  /** 팩션 카드 + 전술 카드 (자원·반응형 능력) */
  cards: TacticalCard[]
  /** 불러온 로스터 그대로 (게임 모드 화면, 광물 한도, 임무·전장 카드) */
  roster: Roster
  /** units와 같은 순서로, 각 유닛의 로스터 항목 id */
  entryIds: string[]
}

/** 로스터의 분대 단계 그대로: 모형 수 = 그 단계의 최대 모형 수 */
export function importRoster(roster: Roster, side: Side): ImportedRoster | null {
  const race = RACE_DATA.find((r) => r.id === roster.raceId)
  if (!race) return null
  const units: UnitSetup[] = []
  const entryIds: string[] = []
  const skipped: UnitCard[] = []
  for (const e of roster.units) {
    const card = race.units.find((u) => u.id === e.unitId)
    const tier = card?.squad[e.squadTierIndex]
    // 소환물은 로스터에 딸려 오지만 예비 병력이 아니다: 게임 중 능력·카드로 꺼낸다
    if (!card || !tier || isSummon(card)) continue
    if (!supported(card)) skipped.push(card)
    else {
      entryIds.push(e.id)
      units.push({
        side,
        card,
        models: tier.modelMax,
        upgrades: e.upgradeIndexes
          .map((i) => card.upgrades[i])
          .filter(Boolean)
          .map((u, j) => ({ ability: u.ability, forId: u.forId, perModel: u.perModel, count: e.upgradeCounts?.[String(e.upgradeIndexes[j])] ?? 1 })),
      })
    }
  }
  const faction = race.factionCards.find((c) => c.id === roster.factionCardId)
  const tactical = roster.tacticalCardIds.map((id) => race.tacticalCards.find((c) => c.id === id)).filter((c): c is TacticalCard => !!c)
  return { name: roster.name, raceId: race.id, units, skipped, cards: [...(faction ? [faction] : []), ...tactical], roster, entryIds }
}

/** 붙여 넣은 공유 링크(또는 링크 뒤쪽 값)를 로스터로 */
export async function rosterFromShareText(text: string): Promise<Roster | null> {
  const m = text.trim().match(/share=([A-Za-z0-9_-]+)/)
  const encoded = m ? m[1] : /^[A-Za-z0-9_-]{8,}$/.test(text.trim()) ? text.trim() : null
  if (!encoded) return null
  try {
    return await decodeSharedRoster(encoded, RACE_DATA)
  } catch {
    return null
  }
}
