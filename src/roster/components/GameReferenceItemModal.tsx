import type { RaceData, Roster } from '../../types'
import { findUnit, isCardConsumed, referenceCardSlots } from '../rosterCalc'
import { useRosterStore } from '../RosterContext'
import { useLocalize, useT } from '../../LangContext'
import type { AbilitySelectionRef } from './AbilityChipsRow'
import { AbilitiesSection } from '../../components/card/AbilitiesSection'
import { UnitEntryRow, PlaySquadRow } from './UnitEntryRow'
import { Modal } from '../../components/Modal'
import type { StatusJumpTarget } from './GameStatusPanel'
import { cardImageFocus, cardImageUrl } from '../../components/card/cardImages'
import { CardArt } from '../../components/card/CardArt'

/**
 * 플레이 모드에서 유닛/전술 카드 버튼을 눌렀을 때 뜨는 창. 본문은 스크롤되고, 게임 중 누르는 버튼(유닛의 투입·스쿼드·
 * 사망·복귀, 카드의 소모)은 창 맨 밑에 고정해 본문을 어디까지 내렸든 바로 누를 수 있게 한다.
 * 대상이 사라졌으면(초기화·로스터 변경 등) 아무것도 그리지 않는다.
 */
export function GameReferenceItemModal({
  race,
  roster,
  target,
  onClose,
  onShowUnitDetail,
  onSelectAbility,
}: {
  race: RaceData
  roster: Roster
  target: StatusJumpTarget
  onClose: () => void
  /** 유닛의 '유닛 상세' 버튼: 카드 전체를 모달로 띄운다 */
  onShowUnitDetail: (entryId: string) => void
  onSelectAbility: (ref: AbilitySelectionRef) => void
}) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()

  if (target.kind === 'card') {
    const slot = referenceCardSlots(race, roster).find((s) => s.key === target.key)
    if (!slot) return null
    const { card, isFactionCard, key } = slot
    const consumed = isCardConsumed(roster, key)
    const art = cardImageUrl(card.id)
    return (
      <Modal
        title={
          <span className="modal-title-row">
            <span className="game-ref-supply">
              {Array.from({ length: card.resource }).map((_, i) => (
                <span className="game-ref-resource-square" key={i} />
              ))}
            </span>
            {localize(card.name)}
            {isFactionCard && <span className="game-ref-item-tag">{t('진영 카드', 'Faction Card')}</span>}
          </span>
        }
        onClose={onClose}
        footer={
          /* 소모 상태면 '소모됨'으로 바뀌고, 다시 누르면 준비 상태로 되돌린다 */
          <button
            type="button"
            className={`game-ref-consume-btn game-ref-consume-wide-btn ${consumed ? 'game-ref-consume-btn-active' : ''}`}
            aria-pressed={consumed}
            onClick={() => store.toggleConsumedCard(roster.id, key)}
          >
            {consumed ? t('소모됨', 'Exhausted') : t('소모', 'Exhaust')}
          </button>
        }
      >
        {/* 카드 일러스트를 본문 맨 위에 크게. 소모 상태면 흑백으로 가라앉힌다 */}
        {art && (
          <div className={`game-ref-modal-card-art ${consumed ? 'game-ref-modal-card-art-consumed' : ''}`}>
            <img src={art} alt="" decoding="async" />
          </div>
        )}
        <div className={`game-card game-card-flat game-ref-card-abilities ${consumed ? 'game-ref-card-abilities-consumed' : ''}`}>
          <AbilitiesSection abilities={card.cardAbilities} resourceLabel={race.resourceLabel.abbr} bare />
        </div>
      </Modal>
    )
  }

  const entry = roster.units.find((e) => e.id === target.entryId)
  const unit = entry ? findUnit(race, entry.unitId) : undefined
  if (!entry || !unit) return null
  const art = cardImageUrl(unit.id)
  return (
    <Modal
      title={localize(unit.name)}
      onClose={onClose}
      className="game-ref-unit-modal"
      footer={<PlaySquadRow roster={roster} unit={unit} entry={entry} />}
    >
      {/* 유닛 사진을 창 맨 위에 꽉 차게. 넓은 창에서는 사진을 가운데 두고 양옆은 같은 사진을 흐리게 깐다. 사망한 유닛은 흑백 */}
      {art && (
        <div className={`game-ref-modal-unit-art ${entry.dead ? 'game-ref-modal-unit-art-dead' : ''}`}>
          <div className="game-ref-modal-unit-art-blur" style={{ backgroundImage: `url("${art}")` }} aria-hidden="true" />
          <CardArt src={art} focus={cardImageFocus(unit.id)} className="game-ref-modal-unit-art-img" />
        </div>
      )}
      <UnitEntryRow
        race={race}
        roster={roster}
        unit={unit}
        entry={entry}
        interactive={false}
        onShowDetail={() => onShowUnitDetail(entry.id)}
        onSelectAbility={onSelectAbility}
      />
    </Modal>
  )
}
