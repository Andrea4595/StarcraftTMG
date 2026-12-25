import type { Ability, RaceData, Roster } from '../../types'
import {
  abilityActiveState,
  abilitySelectionRefFor,
  findUnit,
  baseWeaponCarriers,
  perModelUpgradeMax,
  resolveScaledCost,
  unitUpgradeCount,
  unitWeaponSummaryEntries,
} from '../rosterCalc'
import { useRosterStore } from '../RosterContext'
import { useLang, useLocalize } from '../../LangContext'
import { phaseLabel } from '../../components/card/gameTerms'
import { UNIT_TYPE_COLORS } from '../unitTypeColor'
import { Modal } from '../../components/Modal'
import { WeaponTable } from '../../components/card/WeaponTable'
import { PhaseBadge } from '../../components/card/PhaseBadge'
import { abilityEnhancedBy, abilityResourceCost } from '../../components/card/abilityReferences'
import type { RelatedAbilityTarget } from '../../components/card/RelatedAbilities'
import type { AbilitySelectionRef, WeaponSummaryRef } from './AbilityChipsRow'

/**
 * '사격'/'근접 공격' 종합 칩을 눌렀을 때 뜨는 모달. 이 유닛의 해당 페이즈 무기 프로필을 한 표에
 * 보여준다.
 *
 * entries를 detail에서 그대로 쓰지 않고 race+roster에서 매 렌더 다시 계산하는 이유는, 모달이 떠
 * 있는 동안 이 안(또는 다른 곳)에서 업그레이드를 껐다 켜면 — 특히 FOR 대상 기본 무기가 봉인/해제될
 * 때 — 그 변화가 실시간으로 반영돼야 하기 때문이다.
 *
 * interactive가 켜져 있으면(로스터 편집 화면 전용) 기본/활성 업그레이드 무기는 그대로, 비활성·
 * 미선택 업그레이드 무기는 어둡게 보여주고 행마다 PTS 켜기/끄기 버튼이 붙는다. 플레이 모드
 * 화면은 읽기 전용이라 interactive를 켜지 않는데, 이때는 비활성 무기를 아예 목록에서 뺀다 —
 * "지금 실제로 쓰이는 것"만 보여주는 그 화면의 다른 부분과 일관되게.
 */
export function WeaponSummaryModal({
  detail,
  onClose,
  roster,
  race,
  interactive = false,
  onSelectAbility,
}: {
  detail: WeaponSummaryRef
  onClose: () => void
  roster: Roster
  race: RaceData
  interactive?: boolean
  /** 지정하면 연관 어빌리티('강화 출처') 항목을 눌러 그 대상의 상세 모달로 이동할 수 있다 */
  onSelectAbility?: (ref: AbilitySelectionRef) => void
}) {
  const { lang } = useLang()
  return (
    <Modal
      title={
        <span className="modal-title-row">
          <span
            className="modal-source-badge"
            style={{ color: detail.unitType ? UNIT_TYPE_COLORS[detail.unitType] : '#f0b429' }}
          >
            {detail.unitType ? (lang === 'en' ? 'UNIT' : '유닛') : lang === 'en' ? 'TACTICAL' : '전술'}
          </span>
          {detail.sourceLabel}
        </span>
      }
      onClose={onClose}
    >
      <WeaponSummaryBody
        detail={detail}
        roster={roster}
        race={race}
        interactive={interactive}
        onSelectAbility={onSelectAbility}
      />
    </Modal>
  )
}

/**
 * 무기 종합 모달의 본문(페이즈 머리줄 + 무기 표). 플레이 모드 정보 칸에서는 무기 칩 대신 이 본문을
 * 유닛 아래에 바로 붙여 보여준다. 보여줄 무기가 없으면 아무것도 그리지 않는다.
 */
export function WeaponSummaryBody({
  detail,
  roster,
  race,
  interactive = false,
  onSelectAbility,
}: {
  detail: Omit<WeaponSummaryRef, 'kind' | 'label'>
  roster: Roster
  race: RaceData
  interactive?: boolean
  onSelectAbility?: (ref: AbilitySelectionRef) => void
}) {
  const store = useRosterStore()
  const localize = useLocalize()
  const { lang } = useLang()
  const rosterEntry = roster.units.find((u) => u.id === detail.entryId)
  const unit = rosterEntry ? findUnit(race, rosterEntry.unitId) : undefined
  const allEntries = unit && rosterEntry ? unitWeaponSummaryEntries(unit, rosterEntry, detail.phase, localize) : []
  const entries = interactive ? allEntries : allEntries.filter((entry) => entry.tone !== 'inactive')
  const allAbilities: Ability[] = unit ? [...unit.abilities, ...unit.upgrades.map((u) => u.ability)] : []
  /**
   * interactive가 꺼져 있으면(플레이 모드 화면) 비활성(미구매 업그레이드) 대상을 목록에서 빼고,
   * 표시되는 대상의 미네랄 가격도 보여주지 않는다 — 위 entries 필터링과 같은 이유.
   */
  const relatedTargets = (list: Ability[]): RelatedAbilityTarget[] =>
    list
      .map((a) => {
        const state = unit
          ? abilityActiveState(unit, a, {
              activeIndexes: rosterEntry?.upgradeIndexes,
              squadTierIndex: rosterEntry?.squadTierIndex,
              upgradeCounts: rosterEntry?.upgradeCounts,
            })
          : { active: true, cost: undefined }
        return {
          ability: a,
          onClick:
            onSelectAbility && unit
              ? () =>
                  onSelectAbility(
                    abilitySelectionRefFor(unit, a, {
                      sourceId: detail.sourceId,
                      sourceLabel: detail.sourceLabel,
                      unitType: detail.unitType,
                      entryId: detail.entryId,
                      localize,
                      interactive,
                    }),
                  )
              : undefined,
          active: state.active,
          cost: interactive ? state.cost : undefined,
          resourceCost: abilityResourceCost(a, race.resourceLabel.abbr),
        }
      })
      .filter((t) => interactive || t.active)

  if (entries.length === 0) return null

  return (
    <div className="game-card">
      <div className="card-phase-header">
        <PhaseBadge phase={detail.phase} />
        {phaseLabel(detail.phase, lang)}
      </div>
      <div className="card-phase-body card-ability-detail-body">
        <WeaponTable
          rows={entries.map((entry) => {
            const toggle = interactive ? entry.upgradeToggle : undefined
            return {
              weapon: entry.ability,
              for: entry.forLabel,
              sealed: entry.tone === 'inactive',
              carriers: entry.tone === 'base' && unit && rosterEntry ? baseWeaponCarriers(unit, rosterEntry, entry.ability.id) : undefined,
              referencedBy: relatedTargets(abilityEnhancedBy(allAbilities, entry.ability)),
              ptsLabel:
                toggle && rosterEntry ? String(resolveScaledCost(toggle.pts, rosterEntry.squadTierIndex)) : undefined,
              interactive:
                toggle && rosterEntry
                  ? {
                      active: rosterEntry.upgradeIndexes.includes(toggle.upgradeIndex),
                      onToggle: () =>
                        store.toggleUnitUpgrade(roster.id, rosterEntry.id, toggle.upgradeIndex, toggle.exclusiveWith),
                      count:
                        unit?.upgrades[toggle.upgradeIndex]?.perModel &&
                        rosterEntry.upgradeIndexes.includes(toggle.upgradeIndex)
                          ? {
                              value: unitUpgradeCount(unit, rosterEntry, toggle.upgradeIndex),
                              max: perModelUpgradeMax(unit, rosterEntry),
                              onChange: (n: number) =>
                                store.setUnitUpgradeCount(roster.id, rosterEntry.id, toggle.upgradeIndex, n),
                            }
                          : undefined,
                    }
                  : undefined,
            }
          })}
        />
      </div>
    </div>
  )
}
