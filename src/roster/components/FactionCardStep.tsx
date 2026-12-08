import type { CSSProperties } from 'react'
import type { RaceData, Roster } from '../../types'
import { useRosterStore } from '../RosterContext'
import { useLocalize, useT } from '../../LangContext'
import { RACE_THEME_COLORS } from '../raceThemeColor'
import { WaveBadge } from '../../components/card/WaveBadge'
import { AbilityChipsRow, type AbilitySelectionRef } from './AbilityChipsRow'
import { CardCapacityMeta } from './TacticalCardModal'
import { CardArt } from '../../components/card/CardArt'
import { cardImageUrl } from '../../components/card/cardImages'

/**
 * 단계 안내의 세 번째 단계: 종족을 고른 뒤 진영 카드를 고른다.
 * 고를 때 비교할 수 있도록 카드마다 얻는 자원, 편성 가능한 유닛 수, 능력을 타일로 함께 보여준다.
 * 타일을 누르면 그 진영 카드가 선택되고, 로스터 화면의 나머지 정보가 나타난다.
 * (이후 진영 카드 변경은 기존처럼 전술 카드 모달에서 한다)
 */
export function FactionCardStep({
  race,
  roster,
  onSelectAbility,
}: {
  race: RaceData
  roster: Roster
  onSelectAbility: (ref: AbilitySelectionRef) => void
}) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()
  const select = (cardId: string) => store.setFactionCard(roster.id, cardId)

  return (
    <div className="faction-step roster-step-reveal" style={{ '--chip-color': RACE_THEME_COLORS[race.id] } as CSSProperties}>
      <div className="roster-empty roster-step-hint">
        {t(
          '이제 진영 카드를 골라 주세요. 진영 카드마다 얻는 자원과 편성할 수 있는 유닛 수가 다릅니다.',
          'Now choose a faction card. Each faction card grants different resources and unit slots.',
        )}
      </div>
      <div className="faction-step-grid" role="group" aria-label={t('진영 카드', 'Faction card')}>
        {race.factionCards.map((card) => {
          const name = localize(card.name)
          return (
            <div
              key={card.id}
              className="faction-step-tile"
              role="button"
              tabIndex={0}
              onClick={() => select(card.id)}
              onKeyDown={(e) => {
                // 안쪽 능력 칩에서 누른 키는 칩 몫이다 (타일까지 올라와 카드가 선택되지 않게)
                if (e.target !== e.currentTarget) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  select(card.id)
                }
              }}
            >
              <CardArt
                src={cardImageUrl(card.id)}
                className="card-art-banner"
                label={t('진영 카드 일러스트', 'Faction card art')}
              />
              <div className="faction-step-tile-name">
                {name}
                {card.isUnique && <span className="tactical-picker-row-unique">UNIQUE</span>}
                <WaveBadge wave={card.wave} />
              </div>
              <CardCapacityMeta card={card} resourceAbbr={race.resourceLabel.abbr} />
              {/* 능력 칩은 눌러도 카드가 선택되지 않고 능력 설명만 열린다 (칩이 클릭 전파를 막는다) */}
              <AbilityChipsRow
                abilities={card.cardAbilities}
                sourceId={card.id}
                sourceLabel={name}
                onSelectAbility={onSelectAbility}
                localize={localize}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}
