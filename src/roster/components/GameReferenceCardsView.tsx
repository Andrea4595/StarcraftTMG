import { useEffect, useState } from 'react'
import type { RaceData, Roster } from '../../types'
import { findUnit, isCardConsumed, referenceCardSlots, sortedUnitEntries } from '../rosterCalc'
import { useRosterStore } from '../RosterContext'
import { useLocalize, useT } from '../../LangContext'
import { AbilityChipsRow, type AbilitySelectionRef } from './AbilityChipsRow'
import { UnitEntryRow } from './UnitEntryRow'
import { SpawnSupplyBar, spawnAnchorId } from './SpawnSupplyBar'
import type { ReferenceDetailTarget, ReferenceTab } from './GameReferencePage'
import { CardArt } from '../../components/card/CardArt'
import { cardImageUrl } from '../../components/card/cardImages'

/** '전체 복구'를 한 번 누른 뒤 두 번째 누름을 기다리는 시간 */
const RESTORE_ARM_MS = 3000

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
  const t = useT()
  /** 같은 택티컬 카드를 여러 장 채용했으면 장마다 따로 소모 처리할 수 있도록 'x2'로 묶지 않고 한 장씩 나열한다 */
  const cardSlots = referenceCardSlots(race, roster)
  const isEmpty = cardSlots.length === 0 && roster.units.length === 0
  const consumedCount = cardSlots.filter(({ key }) => isCardConsumed(roster, key)).length
  /**
   * '전체 복구'는 실수로 누르지 않도록 두 번 눌러야 실행된다. 첫 번째 누름에서 이 값이 true가 되어 버튼 문구가
   * 바뀌고, RESTORE_ARM_MS 안에 한 번 더 누르면 복구한다. 시간이 지나면 원래 상태로 돌아간다
   */
  const [restoreArmed, setRestoreArmed] = useState(false)

  useEffect(() => {
    if (!restoreArmed) return
    const timer = window.setTimeout(() => setRestoreArmed(false), RESTORE_ARM_MS)
    return () => window.clearTimeout(timer)
  }, [restoreArmed])

  const onRestoreAll = () => {
    if (!restoreArmed) {
      setRestoreArmed(true)
      return
    }
    setRestoreArmed(false)
    store.restoreConsumedCards(roster.id)
  }

  if (isEmpty) {
    return <div className="game-ref-empty">{t('아직 선택한 카드/유닛이 없습니다.', 'No cards or units selected yet.')}</div>
  }

  const hasCards = cardSlots.length > 0
  const hasUnits = roster.units.length > 0
  /** 좁은 화면에서는 선택한 탭의 열만 보인다. 넓은 화면에서는 탭과 관계없이 둘 다 보인다 */
  const columnClass = (forTab: ReferenceTab) => `game-ref-column ${tab === forTab ? '' : 'game-ref-column-inactive'}`

  return (
    <div className={`game-ref-cards ${hasCards && hasUnits ? 'game-ref-cards-split' : ''}`}>
      {/* 좁은 화면에서 비어 있는 탭을 골랐을 때 빈 화면 대신 안내 문구를 보여준다 (넓은 화면에서는 숨김) */}
      {!hasCards && tab === 'tactical' && (
        <div className="game-ref-empty game-ref-narrow-only">{t('선택한 전술 카드가 없습니다.', 'No tactical cards selected.')}</div>
      )}
      {!hasUnits && tab === 'units' && (
        <div className="game-ref-empty game-ref-narrow-only">{t('선택한 유닛이 없습니다.', 'No units selected.')}</div>
      )}
      {hasCards && (
        <section className={columnClass('tactical')}>
          <div className="game-ref-section-title game-ref-section-title-with-action">
            <span className="game-ref-section-title-text">{t('전술 카드', 'Tactical Cards')}</span>
            {/* 소모 처리한 카드를 한 번에 되돌린다. 소모한 카드가 없으면 비활성 */}
            <button
              type="button"
              className={`game-ref-consume-btn game-ref-restore-all-btn ${restoreArmed && consumedCount > 0 ? 'game-ref-consume-btn-active' : ''}`}
              disabled={consumedCount === 0}
              onClick={onRestoreAll}
            >
              {restoreArmed && consumedCount > 0
                ? t('한 번 더 눌러 복구', 'Tap again to restore')
                : `${t('전체 복구', 'Restore all')}${consumedCount > 0 ? ` (${consumedCount})` : ''}`}
            </button>
          </div>
          <ul className="game-ref-list">
            {cardSlots.map(({ card, isFactionCard, key }) => {
              const consumed = isCardConsumed(roster, key)
              return (
                <li key={key}>
                  <div className={`game-ref-item game-ref-item-static game-ref-card-item ${consumed ? 'game-ref-card-item-consumed' : ''}`}>
                    <CardArt src={cardImageUrl(card.id)} className="card-art-ref-card" />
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
                      {t('소모', 'Used')}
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
          <div className="game-ref-section-title">
            {t('유닛', 'Units')} ({roster.units.length})
          </div>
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
