import type { Game, Side } from '../engine'
import type { RaceData, Roster, RosterUnitEntry } from '../types'
import { UnitCardView } from '../components/card/UnitCardView'
import { findUnit, referenceCardSlots, unitActiveAbilities } from '../roster/rosterCalc'
import { RACE_DATA } from './races'
import type { SetupState } from './SetupScreen'

const tierOf = (squad: { modelMin: number; modelMax: number }[], n: number) => squad.findIndex((q) => n >= q.modelMin && n <= q.modelMax)

/**
 * 시뮬레이터 게임 상태를 로스터 앱 '게임 모드' 화면에 쓰는 로스터 모양으로 옮긴다:
 * 전장의 유닛은 전개(지금 분대 칸), 예비 병력은 대기(모형을 잃었으면 줄어든 칸), 모형이 없으면 파괴. 소모한 카드는 소모.
 */
function simRoster(g: Game, setup: SetupState, side: Side): { race: RaceData; roster: Roster; uidOf: Record<string, string> } | null {
  const race = RACE_DATA.find((r) => r.id === setup.races[side])
  if (!race) return null
  const imp = setup.rosters?.[side]
  const mine = setup.units.filter((u) => u.side === side)
  const base: Roster = imp?.roster ?? {
    id: `sim-${side}`,
    name: g.config.players[side].name,
    raceId: race.id,
    factionCardId: null,
    mineralCap: 0,
    tacticalCardIds: [],
    units: mine.map((u, i) => ({ id: `e${i}`, unitId: u.card.id, squadTierIndex: Math.max(0, tierOf(u.card.squad, u.models)), upgradeIndexes: [] })),
  }
  const entryIds = imp?.entryIds ?? mine.map((_, i) => `e${i}`)
  // 게임의 유닛 id는 같은 쪽 같은 카드가 몇 번째인지로 붙는다 (newGame)
  const count: Record<string, number> = {}
  const uids = setup.units.map((u) => {
    const key = `${u.side}-${u.card.id}`
    count[key] = (count[key] ?? 0) + 1
    return count[key] > 1 ? `${key}-${count[key]}` : key
  })
  const mineUids = setup.units.flatMap((u, i) => (u.side === side ? [uids[i]] : []))
  const uidOf: Record<string, string> = {}
  const units: RosterUnitEntry[] = base.units.map((e) => {
    const clean: RosterUnitEntry = { id: e.id, unitId: e.unitId, squadTierIndex: e.squadTierIndex, upgradeIndexes: e.upgradeIndexes, upgradeCounts: e.upgradeCounts, summonedBy: e.summonedBy }
    const i = entryIds.indexOf(e.id)
    const unit = i >= 0 ? g.units.find((u) => u.uid === mineUids[i]) : undefined
    if (!unit) return clean
    uidOf[e.id] = unit.uid
    const n = unit.models.length
    if (n === 0) return { ...clean, dead: true }
    const ti = tierOf(unit.card.squad, n)
    if (unit.onField) return { ...clean, spawnedTierIndex: ti }
    return ti >= 0 && ti !== e.squadTierIndex ? { ...clean, reserveTierIndex: ti } : clean
  })
  const roster: Roster = { ...base, units, consumedCardKeys: [] }
  // 같은 카드가 여러 장이면 몇 번째 장끼리 맞춘다
  const seen: Record<string, number> = {}
  for (const slot of referenceCardSlots(race, roster)) {
    const k = (seen[slot.card.id] = (seen[slot.card.id] ?? -1) + 1)
    const state = (g.cards?.[side] ?? []).filter((c) => c.card.id === slot.card.id)[k]
    if (state && !state.ready) roster.consumedCardKeys!.push(slot.key)
  }
  return { race, roster, uidOf }
}

/** 판에서 누른 유닛의 카드 상세: 로스터에 있는 유닛이면 고른 업그레이드·분대 칸까지, 소환한 유닛은 카드 그대로 */
export function SimUnitCard({ game, setup, uid }: { game: Game; setup: SetupState; uid: string }) {
  const u = game.units.find((x) => x.uid === uid)
  if (!u) return null
  const r = simRoster(game, setup, u.side)
  const race = r?.race ?? RACE_DATA.find((x) => x.id === setup.races[u.side])
  if (!race) return null
  const entryId = r ? Object.keys(r.uidOf).find((k) => r.uidOf[k] === uid) : undefined
  const entry = entryId ? r?.roster.units.find((e) => e.id === entryId) : undefined
  const unit = findUnit(race, u.card.id) ?? u.card
  const tier = tierOf(unit.squad, u.models.length)
  return (
    <UnitCardView
      unit={unit}
      resourceLabel={race.resourceLabel.abbr}
      abilitiesOverride={entry ? unitActiveAbilities(unit, entry) : undefined}
      squadHighlightIndex={tier >= 0 ? tier : entry?.squadTierIndex}
    />
  )
}
