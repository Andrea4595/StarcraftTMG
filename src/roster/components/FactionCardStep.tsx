import type { CSSProperties } from 'react'
import type { RaceData, Roster } from '../../types'
import { useRosterStore } from '../RosterContext'
import { useLocalize, useT } from '../../LangContext'
import { RACE_THEME_COLORS } from '../raceThemeColor'
import {
  CARD_GROUP_LABELS,
  cardGroupOptions,
  requiredCardGroupOf,
  tacticalCardFactionMismatch,
  tacticalCardRequiredFactionCardId,
} from '../rosterCalc'
import type { AbilitySelectionRef } from './AbilityChipsRow'
import { CardChoiceGrid } from './CardChoiceGrid'

/**
 * 진영 카드 고르기. 타일을 누르면 그 진영 카드가 선택된다.
 * 단계 안내의 세 번째 단계(종족 다음)와, 로스터 화면에서 진영 카드 칸을 눌렀을 때 뜨는 선택 창에서 함께 쓴다.
 */
export function FactionCardStep({
  race,
  roster,
  hint = true,
  onPicked,
  onSelectAbility,
}: {
  race: RaceData
  roster: Roster
  /** 위에 안내 문구를 보여줄지 (단계 안내에서만 켠다) */
  hint?: boolean
  /** 진영 카드를 고른 직후 호출된다 (이어서 점막/바이러스 카드 단계를 보여줄지 정하는 데 쓴다) */
  onPicked: () => void
  onSelectAbility: (ref: AbilitySelectionRef) => void
}) {
  const store = useRosterStore()
  const t = useT()

  return (
    <div className="faction-step roster-step-reveal" style={{ '--chip-color': RACE_THEME_COLORS[race.id] } as CSSProperties}>
      {hint && (
        <div className="roster-empty roster-step-hint">
          {t(
              '이제 진영 카드를 골라 주세요. 진영 카드마다 얻는 자원과 편성할 수 있는 유닛 수가 다릅니다.',
            'Now choose a faction card. Each faction card grants different resources and unit slots.',
          )}
        </div>
      )}
      <CardChoiceGrid
        race={race}
        cards={race.factionCards}
        selectedId={roster.factionCardId ?? undefined}
        onSelect={(cardId) => {
          store.setFactionCard(roster.id, cardId)
          onPicked()
        }}
        onSelectAbility={onSelectAbility}
        ariaLabel={t('진영 카드', 'Faction card')}
      />
    </div>
  )
}

/**
 * 점막/바이러스 카드 고르기. 진영 카드 효과로 정확히 한 장을 골라야 하는 카드라,
 * 추가/제거 대신 후보 중 하나를 고르면 바로 바뀌는 방식이다.
 * 단계 안내(진영 카드 다음 단계)와 로스터 화면의 선택 창에서 함께 쓴다.
 */
export function GroupCardChoice({
  race,
  roster,
  hint,
  onPicked,
  onSelectAbility,
}: {
  race: RaceData
  roster: Roster
  /** 위에 안내 문구를 보여줄지 (단계 안내에서만 켠다) */
  hint?: boolean
  onPicked?: () => void
  onSelectAbility: (ref: AbilitySelectionRef) => void
}) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()
  const group = requiredCardGroupOf(race, roster)
  if (!group) return null
  const label = localize(CARD_GROUP_LABELS[group])
  const cards = cardGroupOptions(race, group)
  const selectedId = cards.find((c) => roster.tacticalCardIds.includes(c.id))?.id
  const factionCard = race.factionCards.find((c) => c.id === roster.factionCardId)
  const factionName = factionCard ? localize(factionCard.name) : undefined

  return (
    <div className="faction-step roster-step-reveal" style={{ '--chip-color': RACE_THEME_COLORS[race.id] } as CSSProperties}>
      {/* 방금 고른 진영 카드를 함께 보여줘, 왜 이 카드를 골라야 하는지 이어지게 한다
          (안내 문구는 흐리게 표시되므로, 진영 이름은 그 밖에 또렷하게 둔다) */}
      {hint && factionName && (
        <div className="group-step-faction">
          <span className="roster-tactical-chip-group-label">{t('진영 카드', 'Faction card')}</span>
          <span className="group-step-faction-name">{factionName}</span>
        </div>
      )}
      {hint && (
        <div className="roster-empty roster-step-hint">
          <div>
            {t(
              `이 진영 카드는 ${label} 1장을 반드시 넣어야 해요. 이제 ${label}를 골라 주세요.`,
              `This faction card requires exactly one ${label}. Choose one now.`,
            )}
          </div>
          <div className="group-step-later">
            {t(
              `진영 카드와 ${label} 모두 나중에 로스터 화면에서 바꿀 수 있습니다.`,
              `You can change both the faction card and the ${label} later on the roster screen.`,
            )}
          </div>
        </div>
      )}
      <CardChoiceGrid
        race={race}
        cards={cards}
        selectedId={selectedId}
        unavailableTagOf={(card) =>
          tacticalCardFactionMismatch(card, roster) ? tacticalCardRequiredFactionCardId(card) : undefined
        }
        onSelect={(cardId) => {
          store.setGroupCard(roster.id, cardId)
          onPicked?.()
        }}
        onSelectAbility={onSelectAbility}
        ariaLabel={label}
      />
    </div>
  )
}
