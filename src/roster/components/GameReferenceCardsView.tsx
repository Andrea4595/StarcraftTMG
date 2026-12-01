import type { RaceData, Roster } from '../../types'
import { findUnit, isCardConsumed, referenceCardSlots, sortedUnitEntries } from '../rosterCalc'
import { useRosterStore } from '../RosterContext'
import { useLocalize } from '../../LangContext'
import { AbilityChipsRow, type AbilitySelectionRef } from './AbilityChipsRow'
import { UnitEntryRow } from './UnitEntryRow'
import { SpawnSupplyBar, spawnAnchorId } from './SpawnSupplyBar'
import type { ReferenceDetailTarget, ReferenceTab } from './GameReferencePage'

export function GameReferenceCardsView({
  race,
  roster,
  tab,
  onSelect,
  onSelectAbility,
}: {
  race: RaceData
  roster: Roster
  tab: ReferenceTab
  onSelect: (target: ReferenceDetailTarget) => void
  onSelectAbility: (ref: AbilitySelectionRef) => void
}) {
  const store = useRosterStore()
  const localize = useLocalize()
  /** 같은 택티컬 카드를 여러 장 채용했으면 장마다 따로 소모 처리할 수 있도록 'x2'로 묶지 않고 한 장씩 나열한다 */
  const cardSlots = referenceCardSlots(race, roster)
  const isEmpty = cardSlots.length === 0 && roster.units.length === 0

  if (isEmpty) {
    return <div className="game-ref-empty">아직 선택한 카드/유닛이 없습니다.</div>
  }

  const hasCards = cardSlots.length > 0
  const consumedCount = cardSlots.filter(({ key }) => isCardConsumed(roster, key)).length
  const hasUnits = roster.units.length > 0
  /** 좁은 화면에서는 선택한 탭의 열만 보인다. 넓은 화면에서는 탭과 관계없이 둘 다 보인다 */
  const columnClass = (forTab: ReferenceTab) => `game-ref-column ${tab === forTab ? '' : 'game-ref-column-inactive'}`

  return (
    <div className={`game-ref-cards ${hasCards && hasUnits ? 'game-ref-cards-split' : ''}`}>
      {/* 좁은 화면에서 비어 있는 탭을 골랐을 때 빈 화면 대신 안내 문구를 보여준다 (넓은 화면에서는 숨김) */}
      {!hasCards && tab === 'tactical' && (
        <div className="game-ref-empty game-ref-narrow-only">선택한 전술 카드가 없습니다.</div>
      )}
      {!hasUnits && tab === 'units' && (
        <div className="game-ref-empty game-ref-narrow-only">선택한 유닛이 없습니다.</div>
      )}
      {hasCards && (
        <section className={columnClass('tactical')}>
          <div className="game-ref-section-title game-ref-section-title-with-action">
            <span className="game-ref-section-title-text">전술 카드</span>
            {/* 소모 처리한 카드를 한 번에 되돌린다. 소모한 카드가 없으면 비활성 */}
            <button
              type="button"
              className="game-ref-consume-btn game-ref-restore-all-btn"
              disabled={consumedCount === 0}
              onClick={() => {
                if (window.confirm(`소모한 카드 ${consumedCount}장을 모두 복구할까요?`)) store.restoreConsumedCards(roster.id)
              }}
            >
              전체 복구{consumedCount > 0 ? ` (${consumedCount})` : ''}
            </button>
          </div>
          <ul className="game-ref-list">
            {cardSlots.map(({ card, isFactionCard, key }) => {
              const consumed = isCardConsumed(roster, key)
              return (
                <li key={key}>
                  <div className={`game-ref-item game-ref-item-static game-ref-card-item ${consumed ? 'game-ref-card-item-consumed' : ''}`}>
                    <div className="game-ref-card-item-content">
                      <div className="game-ref-item-row">
                        <span className="game-ref-supply">
                          {Array.from({ length: card.resource }).map((_, i) => (
                            <span className="game-ref-resource-square" key={i} />
                          ))}
                        </span>
                        <span className="game-ref-item-name">{localize(card.name)}</span>
                        {isFactionCard && <span className="game-ref-item-tag">Faction Card</span>}
                      </div>
                      <AbilityChipsRow
                        abilities={card.cardAbilities}
                        sourceId={card.id}
                        sourceLabel={localize(card.name)}
                        onSelectAbility={onSelectAbility}
                        localize={localize}
                      />
                    </div>
                    <button
                      type="button"
                      className={`game-ref-consume-btn ${consumed ? 'game-ref-consume-btn-active' : ''}`}
                      aria-pressed={consumed}
                      onClick={() => store.toggleConsumedCard(roster.id, key)}
                    >
                      소모
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {hasUnits && (
        <section className={columnClass('units')}>
          {/* 좁은 화면에서는 상단 고정 바 안에 따로 그린다 (GameReferencePage) */}
          <div className="game-ref-wide-only game-ref-spawn-sticky">
            <SpawnSupplyBar race={race} roster={roster} />
          </div>
          <div className="game-ref-section-title">유닛 ({roster.units.length})</div>
          <ul className="game-ref-list">
            {sortedUnitEntries(race, roster.units).map((entry) => {
              const unit = findUnit(race, entry.unitId)
              if (!unit) return null
              return (
                <li key={entry.id} id={spawnAnchorId(entry.id)}>
                  <UnitEntryRow
                    race={race}
                    roster={roster}
                    unit={unit}
                    entry={entry}
                    interactive={false}
                    onShowDetail={() => onSelect({ kind: 'unit', entryId: entry.id })}
                    onSelectAbility={onSelectAbility}
                  />
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
