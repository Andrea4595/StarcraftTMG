import type { RaceData, TacticalCard } from '../../types'
import { useLang, useLocalize, useT } from '../../LangContext'
import { WaveBadge } from '../../components/card/WaveBadge'
import { localizeTag } from '../../components/card/tagLabels'
import { AbilityChipsRow, type AbilitySelectionRef } from './AbilityChipsRow'
import { CardCapacityMeta } from './TacticalCardModal'
import { CardArt } from '../../components/card/CardArt'
import { cardImageUrl } from '../../components/card/cardImages'

/**
 * 여러 장 중 한 장을 고르는 카드 타일 목록 (진영 카드, 점막/바이러스 카드 공용).
 * 고를 때 비교할 수 있도록 카드마다 가스 비용, 얻는 자원, 편성 가능한 유닛 수, 능력을 함께 보여준다.
 * 타일을 누르거나 포커스한 채 Enter/Space를 누르면 고른다. 안쪽 능력 칩은 능력 설명만 연다.
 */
export function CardChoiceGrid({
  race,
  cards,
  selectedId,
  unavailableTagOf,
  onSelect,
  onSelectAbility,
  ariaLabel,
}: {
  race: RaceData
  cards: TacticalCard[]
  /** 지금 골라져 있는 카드 (강조 표시) */
  selectedId?: string
  /** 지금은 고를 수 없는 카드면 그 이유가 되는 진영 카드 태그 (예: 케리건의 군단 전용) */
  unavailableTagOf?: (card: TacticalCard) => string | undefined
  onSelect: (cardId: string) => void
  onSelectAbility: (ref: AbilitySelectionRef) => void
  ariaLabel: string
}) {
  const localize = useLocalize()
  const { lang } = useLang()
  const t = useT()

  return (
    <div className="faction-step-grid" role="group" aria-label={ariaLabel}>
      {cards.map((card) => {
        const name = localize(card.name)
        const unavailableTag = unavailableTagOf?.(card)
        const selected = card.id === selectedId
        const select = () => {
          if (!unavailableTag) onSelect(card.id)
        }
        return (
          <div
            key={card.id}
            className={`faction-step-tile ${selected ? 'faction-step-tile-selected' : ''} ${
              unavailableTag ? 'faction-step-tile-disabled' : ''
            }`}
            role="button"
            tabIndex={0}
            aria-pressed={selected}
            aria-disabled={unavailableTag ? true : undefined}
            onClick={select}
            onKeyDown={(e) => {
              // 안쪽 능력 칩에서 누른 키는 칩 몫이다 (타일까지 올라와 카드가 선택되지 않게)
              if (e.target !== e.currentTarget) return
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                select()
              }
            }}
          >
            <CardArt src={cardImageUrl(card.id)} className="card-art-tile-fill" label={t('카드 일러스트', 'Card art')} />
            <div className="faction-step-tile-name">
              {name}
              {card.isUnique && <span className="tactical-picker-row-unique">{lang === 'en' ? 'UNIQUE' : '유일'}</span>}
              <WaveBadge wave={card.wave} />
              {unavailableTag && <span className="card-faction-badge">{localizeTag(unavailableTag, lang)}</span>}
              {card.gasPts !== undefined && <span className="faction-step-tile-gas">{lang === 'en' ? `${card.gasPts} Gas` : `가스 ${card.gasPts}`}</span>}
            </div>
            <CardCapacityMeta card={card} resourceAbbr={race.resourceLabel.abbr} />
            <AbilityChipsRow
              abilities={card.cardAbilities}
              sourceId={card.id}
              sourceLabel={name}
              onSelectAbility={onSelectAbility}
              localize={localize}
              resourceLabel={race.resourceLabel.abbr}
            />
          </div>
        )
      })}
    </div>
  )
}
