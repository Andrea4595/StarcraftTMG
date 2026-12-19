import type { RaceData, Roster } from '../types'
import { localize, type Lang } from '../LangContext'
import { raceNameLabel } from '../components/card/gameTerms'
import {
  findFactionCard,
  findUnit,
  groupedTacticalCards,
  resolveScaledCost,
  rosterGasCap,
  rosterGasTotal,
  rosterMineralTotal,
  rosterSupplyTotal,
  sortedUnitEntries,
  unitEntryMineralCost,
  unitEquippedUpgrades,
  unitUpgradeCount,
} from './rosterCalc'

/**
 * 메신저나 디스코드에 그대로 붙여 넣을 수 있는 평문 로스터. 이미지와 달리 글자로 검색·인용할 수 있어
 * 대회 제출이나 단체방 공유에 쓴다.
 */
export function buildRosterText(race: RaceData, roster: Roster, lang: Lang): string {
  const t = (ko: string, en: string) => (lang === 'en' ? en : ko)
  const loc = (text: Parameters<typeof localize>[0]) => localize(text, lang)
  const lines: string[] = []

  const factionCard = findFactionCard(race, roster)
  const raceName = lang === 'en' ? race.name : raceNameLabel(race.name, 'ko')
  lines.push(roster.name)
  lines.push(
    [
      raceName,
      factionCard ? loc(factionCard.name) : null,
      `${t('광물', 'Minerals')} ${rosterMineralTotal(race, roster)}/${roster.mineralCap}`,
      `${t('가스', 'Gas')} ${rosterGasTotal(race, roster)}/${rosterGasCap(roster)}`,
    ]
      .filter(Boolean)
      .join(' · '),
  )

  const cards = groupedTacticalCards(race, roster)
  if (factionCard || cards.length > 0) {
    lines.push('', `[${t('전술 카드', 'Tactical Cards')}]`)
    if (factionCard) lines.push(`- ${loc(factionCard.name)} (${t('진영 카드', 'Faction Card')})`)
    for (const { card, count } of cards) {
      const gas = card.gasPts ? ` (${t('가스', 'gas')} ${card.gasPts * count})` : ''
      lines.push(`- ${loc(card.name)}${count > 1 ? ` x${count}` : ''}${gas}`)
    }
  }

  const entries = sortedUnitEntries(race, roster.units)
  if (entries.length > 0) {
    lines.push(
      '',
      `[${t('유닛', 'Units')} ${entries.length} · ${t('인구수', 'Supply')} ${rosterSupplyTotal(race, roster)}]`,
    )
    for (const entry of entries) {
      const unit = findUnit(race, entry.unitId)
      if (!unit) continue
      const tier = unit.squad[entry.squadTierIndex]
      const detail = tier
        ? ` (${t(`모형 ${tier.modelMax}`, `${tier.modelMax} models`)}, ${t('인구수', 'supply')} ${tier.supply})`
        : ''
      lines.push(`- ${loc(unit.name)}${detail} ${unitEntryMineralCost(unit, entry)}`)
      for (const upgrade of unitEquippedUpgrades(unit, entry)) {
        const count = unitUpgradeCount(unit, entry, unit.upgrades.indexOf(upgrade))
        const cost = resolveScaledCost(upgrade.pts, entry.squadTierIndex) * count
        const times = upgrade.perModel ? ` ×${count}` : ''
        lines.push(`  · ${loc(upgrade.ability.name)}${times}${cost ? ` +${cost}` : ''}`)
      }
    }
  }

  return lines.join('\n')
}
