import type { RaceData, Roster, RosterUnitEntry, UnitCard } from '../types'
import { MISSION_CARDS, findMissionCard, scaleForMineralCap, supplyLimitForRound, type MissionSide } from '../data/scenario'
import { findUnit, sortedUnitEntries } from './rosterCalc'

/** 전개 계획에 올리는 유닛 한 줄 */
export interface PlanUnit {
  entry: RosterUnitEntry
  unit: UnitCard
  /** 로스터에서 정한 등급의 인구수 */
  supply: number
  /** 같은 유닛이 여러 개면 몇 번째인지 (1부터). 하나뿐이면 undefined */
  ordinal?: number
}

/**
 * 계획에 올릴 유닛들 (로스터 순서). 다른 카드·유닛의 능력으로 소환되는 유닛은 예비 병력에서 전개하지 않으므로 뺀다
 */
export function planUnits(race: RaceData, roster: Roster): PlanUnit[] {
  const rows: PlanUnit[] = []
  for (const entry of sortedUnitEntries(race, roster.units)) {
    if (entry.summonedBy) continue
    const unit = findUnit(race, entry.unitId)
    if (!unit) continue
    rows.push({ entry, unit, supply: unit.squad[entry.squadTierIndex]?.supply ?? 0 })
  }
  const counts = new Map<string, number>()
  for (const r of rows) counts.set(r.unit.id, (counts.get(r.unit.id) ?? 0) + 1)
  const seen = new Map<string, number>()
  for (const r of rows) {
    if ((counts.get(r.unit.id) ?? 0) < 2) continue
    const n = (seen.get(r.unit.id) ?? 0) + 1
    seen.set(r.unit.id, n)
    r.ordinal = n
  }
  return rows
}

/** 이 로스터의 교전 규모에 맞는 임무 카드 면 */
export function missionSideFor(roster: Roster, missionId: string): MissionSide | undefined {
  return findMissionCard(missionId)?.sides[scaleForMineralCap(roster.mineralCap)]
}

/**
 * 계획 창에서 고를 수 있는 임무: 이번 게임에 정한 임무, 로스터에 가져가는 임무 카드, 이미 계획을 세운 임무 순.
 * 하나도 없으면 모든 임무
 */
export function planMissionIds(roster: Roster): string[] {
  const ids = [
    ...(roster.scenario ? [roster.scenario.missionId] : []),
    ...(roster.missionCardIds ?? []),
    ...Object.keys(roster.deployPlans ?? {}),
  ].filter((id, i, all) => all.indexOf(id) === i && findMissionCard(id))
  return ids.length > 0 ? ids : MISSION_CARDS.map((c) => c.id)
}

/** 계획된 라운드. 계획이 없거나 게임 길이를 넘으면(임무가 바뀐 경우 등) undefined */
export function plannedRound(roster: Roster, missionId: string, entryId: string, length: number): number | undefined {
  const n = roster.deployPlans?.[missionId]?.[entryId]
  return n !== undefined && n >= 1 && n <= length ? n : undefined
}

/** 라운드 한 칸의 현황 */
export interface PlanRound {
  round: number
  /** 보급품 한도. 최종 라운드는 무제한이라 null */
  limit: number | null
  /** 이 라운드까지 전개한 유닛의 인구수 합 (손실 없이 계산) */
  used: number
  /** 이 라운드에 새로 전개하는 유닛 */
  deploying: PlanUnit[]
}

/**
 * 라운드마다 전장의 인구수 합과 보급품 한도 (기본 규칙서 6.2, 8.3.1). 한 번 전개한 유닛은 계속 전장에 있다고 보고,
 * 계획에 없는 유닛은 최종 라운드에 전개한다
 */
export function planRounds(roster: Roster, missionId: string, side: MissionSide, units: PlanUnit[]): PlanRound[] {
  const rounds: PlanRound[] = []
  let used = 0
  for (let round = 1; round <= side.length; round++) {
    const deploying = units.filter(
      (u) => (plannedRound(roster, missionId, u.entry.id, side.length) ?? side.length) === round,
    )
    used += deploying.reduce((n, u) => n + u.supply, 0)
    rounds.push({ round, limit: supplyLimitForRound(side, round), used, deploying })
  }
  return rounds
}

export function isOverLimit(r: PlanRound): boolean {
  return r.limit !== null && r.used > r.limit
}
