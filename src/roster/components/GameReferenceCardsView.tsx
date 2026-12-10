import { useEffect, useState } from 'react'
import type { RaceData, Roster } from '../../types'
import { findUnit, isCardConsumed, referenceCardSlots } from '../rosterCalc'
import { useRosterStore } from '../RosterContext'
import { useLocalize, useT } from '../../LangContext'
import type { AbilitySelectionRef } from './AbilityChipsRow'
import { AbilitiesSection } from '../../components/card/AbilitiesSection'
import { UnitEntryRow } from './UnitEntryRow'
import { cardAnchorId, spawnAnchorId } from './GameStatusPanel'
import type { ReferenceDetailTarget, ReferenceTab } from './GameReferencePage'

/** '전체 복구'를 한 번 누른 뒤 두 번째 누름을 기다리는 시간 */
const RESTORE_ARM_MS = 3000

/**
 * 플레이 모드 화면의 정보 칸. 상태 패널에서 고른 버블(유닛 또는 전술/팩션 카드) 하나의 정보와 조작 버튼
 * (유닛: 사망·스폰 등급, 카드: 소모)을 보여준다. 고른 게 없으면 버블을 누르라는 안내만 보여준다.
 */
export function GameReferenceCardsView({
  race,
  roster,
  selected,
  onShowUnitDetail,
  onSelectAbility,
}: {
  race: RaceData
  roster: Roster
  selected: ReferenceDetailTarget | null
  /** 유닛의 '유닛 상세' 버튼: 카드 전체를 모달로 띄운다 */
  onShowUnitDetail: (entryId: string) => void
  onSelectAbility: (ref: AbilitySelectionRef) => void
}) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()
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

  const hint = (
    <div className="game-ref-empty">
      {t('위의 유닛·전술 카드 버블을 누르면 여기에 정보가 나옵니다.', 'Tap a unit or tactical card bubble above to see it here.')}
    </div>
  )

  /** 지금 정보 칸이 보여주는 쪽. 섹션 제목에 쓴다 */
  const tab: ReferenceTab | null = selected?.kind === 'card' ? 'tactical' : selected?.kind === 'unit' ? 'units' : null

  if (tab === 'tactical' && selected?.kind === 'card') {
    const slot = cardSlots.find((s) => s.key === selected.key)
    if (!slot) return hint
    const { card, isFactionCard, key } = slot
    const consumed = isCardConsumed(roster, key)
    return (
      <section className="game-ref-detail">
        <div className="game-ref-section-title game-ref-section-title-with-action">
          <span className="game-ref-section-title-text">{t('전술 카드', 'Tactical Card')}</span>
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
          <li key={key} id={cardAnchorId(roster.id, key)}>
            <div className={`game-ref-item game-ref-item-static game-ref-card-detail ${consumed ? 'game-ref-card-item-consumed' : ''}`}>
              <div className="game-ref-card-item">
                <div className="game-ref-card-item-content game-ref-item-row">
                  <span className="game-ref-supply">
                    {Array.from({ length: card.resource }).map((_, i) => (
                      <span className="game-ref-resource-square" key={i} />
                    ))}
                  </span>
                  <span className="game-ref-item-name">{localize(card.name)}</span>
                  {isFactionCard && <span className="game-ref-item-tag">Faction Card</span>}
                </div>
              </div>
              {/* 능력 칩 대신, 칩을 눌렀을 때 뜨던 상세 모달 내용(카드 능력 전체)을 바로 보여준다 */}
              <div className="game-card game-card-flat game-ref-card-abilities">
                <AbilitiesSection abilities={card.cardAbilities} resourceLabel={race.resourceLabel.abbr} bare />
              </div>
              {/* 카드 맨 아래 가로로 꽉 찬 소모 버튼. 소모 상태면 '소모됨'으로 바뀌고, 다시 누르면 준비 상태로 되돌린다 */}
              <button
                type="button"
                className={`game-ref-consume-btn game-ref-consume-wide-btn ${consumed ? 'game-ref-consume-btn-active' : ''}`}
                aria-pressed={consumed}
                onClick={() => store.toggleConsumedCard(roster.id, key)}
              >
                {consumed ? t('소모됨', 'Exhausted') : t('소모', 'Exhaust')}
              </button>
            </div>
          </li>
        </ul>
      </section>
    )
  }

  if (tab === 'units' && selected?.kind === 'unit') {
    const entry = roster.units.find((e) => e.id === selected.entryId)
    const unit = entry ? findUnit(race, entry.unitId) : undefined
    if (!entry || !unit) return hint
    return (
      <section className="game-ref-detail" id={spawnAnchorId(entry.id)}>
        <UnitEntryRow
          race={race}
          roster={roster}
          unit={unit}
          entry={entry}
          interactive={false}
          onShowDetail={() => onShowUnitDetail(entry.id)}
          onSelectAbility={onSelectAbility}
        />
      </section>
    )
  }

  return hint
}
