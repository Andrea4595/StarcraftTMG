import type { RaceData, Roster } from '../../types'
import type { AbilitySelectionRef } from './AbilityChipsRow'
import { AbilityDetailModal } from './AbilityDetailModal'
import { WeaponSummaryModal } from './WeaponSummaryModal'

/**
 * 능력 칩을 눌렀을 때 뜨는 창. 고른 것이 능력이면 능력 상세, 무기 묶음이면 무기 요약 창을 띄운다.
 * 로스터 편집 화면(editable: 업그레이드 켜고 끄기 가능)과 플레이 화면(읽기 전용)이 함께 쓴다.
 */
export function AbilitySelectionModal({
  selection,
  onSelect,
  onClose,
  roster,
  race,
  editable,
}: {
  selection: AbilitySelectionRef
  onSelect: (next: AbilitySelectionRef) => void
  onClose: () => void
  roster: Roster
  race: RaceData
  editable: boolean
}) {
  return selection.kind === 'ability' ? (
    <AbilityDetailModal
      detail={selection}
      onClose={onClose}
      roster={roster}
      race={race}
      resourceLabel={race.resourceLabel.abbr}
      readOnly={!editable}
      onSelectAbility={onSelect}
    />
  ) : (
    <WeaponSummaryModal detail={selection} onClose={onClose} roster={roster} race={race} interactive={editable} onSelectAbility={onSelect} />
  )
}
