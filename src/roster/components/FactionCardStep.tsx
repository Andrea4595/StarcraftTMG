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
 * 단계 안내의 세 번째 단계: 종족을 고른 뒤 진영 카드를 고른다.
 * 타일을 누르면 그 진영 카드가 선택되고 다음 단계로 넘어간다.
 * (이후 진영 카드 변경은 기존처럼 전술 카드 모달에서 한다)
 */
export function FactionCardStep({
  race,
  roster,
  onPicked,
  onSelectAbility,
}: {
  race: RaceData
  roster: Roster
  /** 진영 카드를 고른 직후 호출된다 (이어서 점막/바이러스 카드 단계를 보여줄지 정하는 데 쓴다) */
  onPicked: () => void
  onSelectAbility: (ref: AbilitySelectionRef) => void
}) {
  const store = useRosterStore()
  const t = useT()

  return (
    <div className="faction-step roster-step-reveal" style={{ '--chip-color': RACE_THEME_COLORS[race.id] } as CSSProperties}>
      <div className="roster-empty roster-step-hint">
        {t(
          '이제 진영 카드를 골라 주세요. 진영 카드마다 얻는 자원과 편성할 수 있는 유닛 수가 다릅니다.',
          'Now choose a faction card. Each faction card grants different resources and unit slots.',
        )}
      </div>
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

  return (
    <div className="faction-step roster-step-reveal" style={{ '--chip-color': RACE_THEME_COLORS[race.id] } as CSSProperties}>
      {hint && (
        <div className="roster-empty roster-step-hint">
          {t(
            `이제 ${label}를 골라 주세요. 지금 진영 카드는 ${label} 1장을 반드시 넣어야 합니다.`,
            `Now choose a ${label}. Your faction card requires exactly one ${label}.`,
          )}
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
