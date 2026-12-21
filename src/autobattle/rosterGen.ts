/**
 * 자동 대전용 무작위 로스터. 로스터 화면과 같은 편성 규칙(rosterViolations)을 지키면서 광물 한도에 가깝게 채운다.
 * 진영 카드 → (필요하면) 묶음 카드 → 가스 안에서 전술 카드 → 슬롯·광물 안에서 유닛 순서로 고른다.
 */
import type { RaceData, Roster, RosterUnitEntry } from '../types'
import { rosterViolations } from '../roster/rosterValidation'
import { catalogSquadTierIndexes, cardGroupOptions, rosterGasCap, rosterGasTotal, rosterMineralTotal, syncSummonedUnits, isAutoSummonedUnitId } from '../roster/rosterCalc'
import { supported } from '../simulator/races'
import { withUpgradeNeeds } from '../roster/upgradeNeeds'
import { pick, shuffle } from './rng'

/** 이 조건에서 지금 남는 위반 (진영 카드를 아직 안 골랐을 때의 경고 등은 신경 쓰지 않는다) */
const broken = (race: RaceData, r: Roster) => rosterViolations(race, r).filter((v) => v.id !== 'card-group')

let seq = 0

export interface RosterGenOptions {
  mineralCap?: number
  /** 이 진영 카드로 (없으면 무작위) */
  factionCardId?: string
  /** 이 유닛들은 꼭 넣는다 (유닛 id) */
  include?: string[]
  /** 이 유닛들은 넣지 않는다 */
  exclude?: string[]
  /** 더 지켜야 할 조건 (예: 보유 모형 안에서만). 유닛·전술 카드를 넣을 때마다 본다 */
  fits?: (r: Roster) => boolean
  /** 광물을 이만큼(한도 비율) 이상 쓸 때까지 다시 짠다 (기본 0.95). 못 채우면 가장 많이 쓴 로스터 */
  minFill?: number
  /** 다시 짜 볼 최대 횟수 (기본 16) */
  tries?: number
}

/**
 * 무작위 로스터. 한 번 짜면 비싼 유닛이 슬롯을 막아 광물이 많이 남을 때가 있다 (사용자 2026-12-20: 시험지 로스터 31%가 900/1000 미만):
 * 광물을 minFill 이상 쓸 때까지 다시 짜고, 끝내 못 채우면 가장 많이 쓴 것을 쓴다.
 */
export function randomRoster(race: RaceData, rng: () => number, opts: RosterGenOptions = {}): Roster {
  const cap = opts.mineralCap ?? 1000
  const want = (opts.minFill ?? 0.95) * cap
  let best: Roster | null = null
  let bestTotal = -1
  for (let i = 0; i < (opts.tries ?? 16); i++) {
    const r = randomRosterOnce(race, rng, opts)
    const t = rosterMineralTotal(race, r)
    if (t > bestTotal) {
      best = r
      bestTotal = t
    }
    if (t >= want) break
  }
  return best!
}

function randomRosterOnce(race: RaceData, rng: () => number, opts: RosterGenOptions): Roster {
  const mineralCap = opts.mineralCap ?? 1000
  let r: Roster = {
    id: `auto-${race.id}-${++seq}`,
    name: `auto ${race.id}`,
    raceId: race.id,
    factionCardId: opts.factionCardId ?? pick(rng, race.factionCards).id,
    mineralCap,
    tacticalCardIds: [],
    units: [],
  }
  // 묶음 카드 (점막·바이러스 등): 진영 카드가 요구하면 한 장
  const faction = race.factionCards.find((c) => c.id === r.factionCardId)
  if (faction?.requiredCardGroup) {
    const opt = cardGroupOptions(race, faction.requiredCardGroup).filter((c) => !broken(race, syncSummonedUnits(race, { ...r, tacticalCardIds: [c.id] })).length)
    if (opt.length) r = { ...r, tacticalCardIds: [pick(rng, opt).id] }
  }
  // 전술 카드: 가스 한도 안에서
  for (const c of shuffle(rng, race.tacticalCards.filter((c) => !c.cardGroup))) {
    const next = { ...r, tacticalCardIds: [...r.tacticalCardIds, c.id] }
    if (rosterGasTotal(race, next) > rosterGasCap(next)) continue
    if (broken(race, syncSummonedUnits(race, next)).length) continue
    if (opts.fits && !opts.fits(syncSummonedUnits(race, next))) continue
    r = next
    if (rng() < 0.25) break
  }
  r = syncSummonedUnits(race, r)
  // 유닛: 슬롯·광물 안에서 무작위로, 더 들어갈 게 없을 때까지
  const pool = race.units.filter((u) => supported(u) && !isAutoSummonedUnitId(race, u.id) && !(opts.exclude ?? []).includes(u.id))
  const tryAdd = (unitId: string): boolean => {
    const card = race.units.find((u) => u.id === unitId)
    if (!card) return false
    // 편성에서 고를 수 있는 등급만 (같은 값에 더 많은 모형이 되는 등급이 있으면 그 칸은 손실 표시일 뿐, 9.1.6)
    for (const tier of shuffle(rng, catalogSquadTierIndexes(card))) {
      const entry: RosterUnitEntry = { id: `e${++seq}`, unitId, squadTierIndex: tier, upgradeIndexes: [] }
      // 업그레이드는 반쯤 확률로 하나. 선행 업그레이드가 있어야 쓸모 있으면 함께 (예: 공성전차 성형작약탄 → 모드 변환)
      if (card.upgrades.length && rng() < 0.5) entry.upgradeIndexes = withUpgradeNeeds(card, [Math.floor(rng() * card.upgrades.length)])
      for (const e of entry.upgradeIndexes.length ? [entry, { ...entry, upgradeIndexes: [] }] : [entry]) {
        const next = syncSummonedUnits(race, { ...r, units: [...r.units, e] })
        if (rosterMineralTotal(race, next) > mineralCap) continue
        if (broken(race, next).length) continue
        if (opts.fits && !opts.fits(next)) continue
        r = next
        return true
      }
    }
    return false
  }
  for (const id of opts.include ?? []) tryAdd(id)
  for (let guard = 0; guard < 40; guard++) {
    const added = shuffle(rng, pool).some((u) => tryAdd(u.id))
    if (!added) break
  }
  return r
}
