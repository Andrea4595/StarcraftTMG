import type { RaceData, Roster, Rule } from '../types'
import { unitTypeLabel } from '../components/card/gameTerms'
import {
  CARD_GROUP_LABELS,
  findFactionCard,
  findUnit,
  rosterCardGroupMismatchedCards,
  rosterExclusionViolations,
  rosterGasCap,
  rosterGasTotal,
  rosterMineralTotal,
  rosterRequiredCardGroupStatus,
  rosterSlotUsage,
  rosterUniqueViolations,
  tacticalCardFactionMismatch,
  unitFactionMismatch,
} from './rosterCalc'
import { rosterTarget } from './rosterTargets'

/**
 * 로스터가 기본 규칙서 9.1 병력 편성 규칙(또는 카드 문구)을 어긴 항목 하나.
 * label은 무엇이 어긋났는지(예: '광물 한도 초과'), detail은 수치나 카드 이름, ref는 근거가 되는 규칙서 항목 번호다.
 */
export interface RosterViolation {
  id: string
  label: Rule
  detail?: Rule
  ref?: string
  /**
   * 경고를 눌렀을 때 스크롤해서 강조할 로스터 화면 요소들 (data-roster-target 값, rosterTargets.ts 참고).
   * 앞에 있는 것부터 찾아 처음 찾은 곳으로 스크롤한다
   */
  targets?: string[]
}

const fmt = (n: number) => n.toLocaleString('en-US')
const same = (text: string): Rule => ({ en: text, ko: text })
const joinRules = (rules: Rule[], sep = ', '): Rule => ({
  en: rules.map((r) => r.en).join(sep),
  ko: rules.map((r) => r.ko).join(sep),
})

/** 두 번 이상 나오는 값들 (처음 나온 순서대로 한 번씩) */
function duplicates(ids: string[]): string[] {
  return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))]
}

/** 로스터 안에서 서로 함께 넣을 수 없는 유닛 쌍에 걸린 유닛 id들 (rosterExclusionViolations와 같은 기준) */
function excludedUnitIds(race: RaceData, roster: Roster): string[] {
  const unitIds = [...new Set(roster.units.map((e) => e.unitId))]
  const hit = new Set<string>()
  for (const id of unitIds) {
    const excludes = findUnit(race, id)?.excludesUnitIds ?? []
    for (const other of unitIds) {
      if (excludes.includes(other)) {
        hit.add(id)
        hit.add(other)
      }
    }
  }
  return unitIds.filter((id) => hit.has(id))
}

/** 로스터 화면 맨 위에 경고로 띄울 편성 규칙 위반 목록. 위반이 없으면 빈 배열 */
export function rosterViolations(race: RaceData, roster: Roster): RosterViolation[] {
  const out: RosterViolation[] = []
  const factionCard = findFactionCard(race, roster)

  // 5.4: 모든 병력은 진영 카드를 정확히 한 장 포함해야 한다. 아무것도 안 넣은 새 로스터는 선택 칸이 이미 안내하므로 경고하지 않는다
  if (!factionCard && (roster.units.length > 0 || roster.tacticalCardIds.length > 0)) {
    out.push({
      id: 'faction-card',
      label: { ko: '진영 카드 없음', en: 'No Faction Card' },
      ref: '5.4',
      targets: [rosterTarget.faction],
    })
  }

  // 9.1.3: 광물 비용의 총합은 교전 규모의 광물 한도를 넘을 수 없다
  const mineralTotal = rosterMineralTotal(race, roster)
  if (mineralTotal > roster.mineralCap) {
    out.push({
      id: 'mineral',
      label: { ko: '광물 한도 초과', en: 'Mineral limit exceeded' },
      detail: same(`${fmt(mineralTotal)} / ${fmt(roster.mineralCap)}`),
      ref: '9.1.3',
      targets: [rosterTarget.mineral],
    })
  }

  // 9.1.1, 9.1.4: 베스핀 가스 한도는 광물 한도의 10%
  const gasTotal = rosterGasTotal(race, roster)
  const gasCap = rosterGasCap(roster)
  if (gasTotal > gasCap) {
    out.push({
      id: 'gas',
      label: { ko: '베스핀 가스 한도 초과', en: 'Vespene Gas limit exceeded' },
      detail: same(`${fmt(gasTotal)} / ${fmt(gasCap)}`),
      ref: '9.1.4',
      targets: [rosterTarget.gas],
    })
  }

  // 9.1.6: 각 유닛은 시작 인구수만큼 편성 슬롯을 차지한다. 진영 카드가 없으면 위 경고로 충분하다
  if (factionCard) {
    const overSlots = rosterSlotUsage(race, roster).filter((s) => s.used > s.budget)
    if (overSlots.length > 0) {
      out.push({
        id: 'slots',
        label: { ko: '편성 슬롯 초과', en: 'Army Slots exceeded' },
        detail: joinRules(
          overSlots.map((s) => ({
            ko: `${unitTypeLabel(s.unitType, 'ko')} ${s.used}/${s.budget}`,
            en: `${unitTypeLabel(s.unitType, 'en')} ${s.used}/${s.budget}`,
          })),
        ),
        ref: '9.1.6',
        targets: [...overSlots.map((s) => rosterTarget.unitType(s.unitType)), rosterTarget.slots],
      })
    }
  }

  // 9.1.5 등: 유일 표시가 있는 카드는 병력에 한 장만
  const uniques = rosterUniqueViolations(race, roster)
  if (uniques.length > 0) {
    const dupUnitIds = duplicates(roster.units.map((e) => e.unitId)).filter((id) => findUnit(race, id)?.isUnique)
    const dupCardIds = duplicates(roster.tacticalCardIds).filter(
      (id) => race.tacticalCards.find((c) => c.id === id)?.isUnique,
    )
    out.push({
      id: 'unique',
      label: { ko: '유일 중복', en: 'Duplicate Unique' },
      detail: joinRules(uniques),
      ref: '9.1.5',
      targets: [...dupUnitIds.map(rosterTarget.unit), ...dupCardIds.map(rosterTarget.card)],
    })
  }

  // 9.1.2: 카드의 진영 분류가 모두 진영 카드에 있어야 한다 (진영 카드를 바꾼 뒤 남은 유닛/전술 카드)
  if (factionCard) {
    const mismatchedUnits = [...new Set(roster.units.map((e) => e.unitId))]
      .map((id) => findUnit(race, id))
      .filter((u) => u !== undefined && unitFactionMismatch(u, roster))
      .map((u) => u!)
    const mismatchedCards = [...new Set(roster.tacticalCardIds)]
      .map((id) => race.tacticalCards.find((c) => c.id === id))
      .filter((c) => c !== undefined && tacticalCardFactionMismatch(c, roster))
      .map((c) => c!)
    const names = [...mismatchedUnits, ...mismatchedCards].map((x) => x.name)
    if (names.length > 0) {
      out.push({
        id: 'faction-tags',
        label: { ko: '진영 분류 불일치', en: 'Faction Tags do not match' },
        detail: joinRules(names),
        ref: '9.1.2',
        targets: [
          ...mismatchedUnits.map((u) => rosterTarget.unit(u.id)),
          ...mismatchedCards.map((c) => rosterTarget.card(c.id)),
        ],
      })
    }
  }

  // 아래는 규칙서 항목이 아니라 카드 문구에서 오는 제한이다
  const exclusions = rosterExclusionViolations(race, roster)
  if (exclusions.length > 0) {
    out.push({
      id: 'exclusion',
      label: { ko: '동시 편성 불가', en: 'Cannot be fielded together' },
      detail: joinRules(exclusions.map(([a, b]) => joinRules([a, b], ' ↔ '))),
      targets: excludedUnitIds(race, roster).map(rosterTarget.unit),
    })
  }

  const groupStatus = rosterRequiredCardGroupStatus(race, roster)
  if (groupStatus && groupStatus.count !== 1) {
    const g = CARD_GROUP_LABELS[groupStatus.group]
    out.push({
      id: 'card-group',
      label: { ko: `${g.ko}는 정확히 1장`, en: `Exactly 1 ${g.en}` },
      detail: { ko: `현재 ${groupStatus.count}장`, en: `currently ${groupStatus.count}` },
      targets: [rosterTarget.group],
    })
  }

  const groupMismatched = rosterCardGroupMismatchedCards(race, roster)
  if (groupMismatched.length > 0) {
    out.push({
      id: 'card-group-mismatch',
      label: { ko: '현재 진영에서 쓸 수 없는 카드', en: 'Cards not usable with the current faction' },
      detail: joinRules(groupMismatched.map((c) => c.name)),
      targets: groupMismatched.map((c) => rosterTarget.card(c.id)),
    })
  }

  return out
}
