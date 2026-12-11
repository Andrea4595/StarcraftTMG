import type { CSSProperties } from 'react'
import type { RaceData, Roster, TacticalCard } from '../../types'
import {
  catalogSquadTierIndexes,
  findFactionCard,
  findUnit,
  groupedTacticalCards,
  resolveScaledCost,
  rosterGasCap,
  rosterGasTotal,
  rosterMineralTotal,
  rosterResourceTotal,
  unitEntryMineralCost,
  unitEquippedUpgrades,
} from '../rosterCalc'
import { TacticalCardView } from '../../components/card/TacticalCardView'
import { UnitCardView } from '../../components/card/UnitCardView'
import { useLocalize, useT } from '../../LangContext'
import { raceNameLabel } from '../../components/card/gameTerms'
import { BudgetGauge, gasGaugeSegments, mineralGaugeSegments } from './BudgetGauge'
import { cardImageFocus, cardImageUrl } from '../../components/card/cardImages'
import '../cardArtExport.css'

/** 간소화 출력 한 줄의 오른쪽에 까는 그림. 유닛은 사진(중심점 맞춰 자름), 카드는 오려낸 일러스트 */
function SimpleRowArt({ id, kind }: { id: string; kind: 'unit' | 'card' }) {
  const src = cardImageUrl(id)
  if (!src) return null
  return (
    <img
      className={`roster-export-simple-art roster-export-simple-art-${kind}`}
      src={src}
      alt=""
      style={kind === 'unit' ? ({ '--focus-y': cardImageFocus(id) } as CSSProperties) : undefined}
    />
  )
}

export type ExportMode = 'detailed' | 'simple'

function TotalPill({
  label,
  value,
  suffix,
  color,
}: {
  label: string
  value: string
  /** "/ 2000"처럼 값 뒤에 덧붙는 부분. 4자리 숫자끼리 붙어 줄바꿈되는 걸 막기 위해 본문보다 작고 흐리게 표시 */
  suffix?: string
  color: string
}) {
  return (
    <div className="roster-export-total-pill" style={{ '--pill-color': color } as CSSProperties}>
      <div className="roster-export-total-label">{label}</div>
      <div className="roster-export-total-value">
        {value}
        {suffix && <span className="roster-export-total-suffix">{suffix}</span>}
      </div>
    </div>
  )
}

export function RosterExportView({ race, roster, mode }: { race: RaceData; roster: Roster; mode: ExportMode }) {
  const mineralTotal = rosterMineralTotal(race, roster)
  const gasTotal = rosterGasTotal(race, roster)
  const gasCap = rosterGasCap(roster)
  const resourceTotal = rosterResourceTotal(race, roster)
  const factionCard = findFactionCard(race, roster)
  const tacticalCardGroups = groupedTacticalCards(race, roster)
  const localize = useLocalize()
  const t = useT()

  return (
    <div className={`roster-export-sheet ${mode === 'simple' ? 'roster-export-sheet-narrow' : ''}`}>
      <div className="roster-export-header">
        <div className="roster-export-title-group">
          <div className="roster-export-title">{roster.name}</div>
          <div className="roster-export-subtitle">
            {t(raceNameLabel(race.name, 'ko'), race.name)} · {mode === 'detailed' ? t('상세 로스터', 'Detailed Roster') : t('간소화 로스터', 'Simple Roster')}
          </div>
        </div>
        {mode === 'detailed' ? (
          <div className="roster-export-totals">
            <TotalPill label={t('광물', 'Minerals')} value={String(mineralTotal)} suffix={` / ${roster.mineralCap}`} color="#5b9dff" />
            <TotalPill label={t('가스', 'Gas')} value={String(gasTotal)} suffix={` / ${gasCap}`} color="#4ade80" />
            <TotalPill label={race.resourceLabel.abbr} value={String(resourceTotal)} color="#f0b429" />
          </div>
        ) : (
          /* 간소화 출력: 미네랄/가스는 항목별 칸이 보이는 게이지로, CP는 가스 게이지 옆 알약으로 */
          <div className="roster-export-gauges">
            <BudgetGauge
              label={t('광물', 'Minerals')}
              kind="mineral"
              total={mineralTotal}
              cap={roster.mineralCap}
              segments={mineralGaugeSegments(race, roster, localize)}
            />
            <div className="roster-export-gauge-row">
              <BudgetGauge
                label={t('가스', 'Gas')}
                kind="gas"
                total={gasTotal}
                cap={gasCap}
                segments={gasGaugeSegments(race, roster, localize)}
              />
              <TotalPill label={race.resourceLabel.abbr} value={String(resourceTotal)} color="#f0b429" />
            </div>
          </div>
        )}
      </div>

      {mode === 'detailed' ? (
        <DetailedBody race={race} roster={roster} factionCard={factionCard} tacticalCardGroups={tacticalCardGroups} />
      ) : (
        <SimpleBody race={race} roster={roster} factionCard={factionCard} tacticalCardGroups={tacticalCardGroups} />
      )}
    </div>
  )
}

function DetailedBody({
  race,
  roster,
  factionCard,
  tacticalCardGroups,
}: {
  race: RaceData
  roster: Roster
  factionCard: TacticalCard | undefined
  tacticalCardGroups: { card: TacticalCard; count: number }[]
}) {
  const t = useT()
  return (
    <>
      {(factionCard || tacticalCardGroups.length > 0) && (
        <>
          <div className="roster-export-section-title">{t('전술 카드', 'Tactical Cards')}</div>
          <div className="roster-export-cards-grid">
            {factionCard && <TacticalCardView card={factionCard} resourceLabel={race.resourceLabel} isFactionCard />}
            {tacticalCardGroups.map(({ card, count }) => (
              <TacticalCardView card={card} resourceLabel={race.resourceLabel} count={count} key={card.id} />
            ))}
          </div>
        </>
      )}

      {roster.units.length > 0 && (
        <>
          <div className="roster-export-section-title">
            {t('유닛', 'Units')} ({roster.units.length})
          </div>
          {/* 유닛은 카드를 나란히 배열하지 않고 한 행을 다 채워, 가로로 넓게 정보를 한눈에 볼 수 있도록 한다 */}
          <div className="roster-export-units-list">
            {roster.units.map((entry) => {
              const unit = findUnit(race, entry.unitId)
              if (!unit) return null
              return (
                <UnitCardView
                  key={entry.id}
                  unit={unit}
                  resourceLabel={race.resourceLabel.abbr}
                  finalCost={unitEntryMineralCost(unit, entry)}
                  upgradeToggle={{
                    squadTierIndex: entry.squadTierIndex,
                    activeIndexes: entry.upgradeIndexes,
                    onToggle: () => {},
                  }}
                  squadSelection={{
                    activeIndex: entry.squadTierIndex,
                    selectableIndexes: catalogSquadTierIndexes(unit),
                    onSelect: () => {},
                  }}
                />
              )
            })}
          </div>
        </>
      )}
    </>
  )
}

function SimpleBody({
  race,
  roster,
  factionCard,
  tacticalCardGroups,
}: {
  race: RaceData
  roster: Roster
  factionCard: TacticalCard | undefined
  tacticalCardGroups: { card: TacticalCard; count: number }[]
}) {
  const localize = useLocalize()
  const t = useT()

  return (
    <>
      <div className="roster-export-section-title">{t('전술 카드', 'Tactical Cards')}</div>
      <ul className="roster-export-simple-list">
        {factionCard && (
          <li className="roster-export-simple-item roster-export-simple-item-has-art">
            <SimpleRowArt id={factionCard.id} kind="card" />
            <div className="roster-export-simple-item-row">
              <span className="roster-export-simple-item-name">{localize(factionCard.name)}</span>
              <span className="roster-export-simple-item-upgrades">{t('진영 카드', 'Faction Card')}</span>
              {factionCard.resource > 0 && (
                <span className="roster-export-resource-badge">
                  +{factionCard.resource} {race.resourceLabel.abbr}
                </span>
              )}
            </div>
          </li>
        )}
        {tacticalCardGroups.map(({ card, count }) => (
          <li className="roster-export-simple-item roster-export-simple-item-has-art" key={card.id}>
            <SimpleRowArt id={card.id} kind="card" />
            <div className="roster-export-simple-item-row">
              <span className="roster-export-simple-item-name">{localize(card.name)}</span>
              {count > 1 && <span className="roster-export-simple-item-upgrades">x{count}</span>}
              {card.resource > 0 && (
                <span className="roster-export-resource-badge">
                  +{card.resource} {race.resourceLabel.abbr}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>

      <div className="roster-export-section-title">
            {t('유닛', 'Units')} ({roster.units.length})
          </div>
      <ul className="roster-export-simple-list">
        {roster.units.map((entry) => {
          const unit = findUnit(race, entry.unitId)
          if (!unit) return null
          const tier = unit.squad[entry.squadTierIndex]
          const upgrades = unitEquippedUpgrades(unit, entry)
          return (
            <li className="roster-export-simple-item roster-export-simple-item-has-art" key={entry.id}>
              <SimpleRowArt id={unit.id} kind="unit" />
              <div className="roster-export-simple-item-row">
                <span className="roster-export-supply">
                  {Array.from({ length: tier?.supply ?? 0 }).map((_, i) => (
                    <span className="roster-export-supply-square" key={i} />
                  ))}
                </span>
                <span className="roster-export-simple-item-name">{localize(unit.name)}</span>
                {tier && <span className="roster-export-simple-item-squad">{tier.modelMax} Models</span>}
                <span className="roster-export-simple-item-cost">{unitEntryMineralCost(unit, entry)}</span>
              </div>
              {upgrades.length > 0 && (
                <div className="roster-export-simple-upgrades-row">
                  {upgrades.map((upgrade, i) => (
                    <span className="roster-export-upgrade-chip" key={i}>
                      {localize(upgrade.ability.name)} (+{resolveScaledCost(upgrade.pts, entry.squadTierIndex)})
                    </span>
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}
