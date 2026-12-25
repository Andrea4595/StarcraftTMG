import type { Ability, RaceData, Roster } from '../../types'
import {
  abilityActiveState,
  abilitySelectionRefFor,
  findUnit,
  perModelUpgradeMax,
  resolveScaledCost,
  unitUpgradeCount,
} from '../rosterCalc'
import { useRosterStore } from '../RosterContext'
import { useLang, useLocalize } from '../../LangContext'
import { phaseLabel } from '../../components/card/gameTerms'
import { UNIT_TYPE_COLORS } from '../unitTypeColor'
import { Modal } from '../../components/Modal'
import { RuleAbilityBlock } from '../../components/card/RuleAbilityBlock'
import { WeaponTable } from '../../components/card/WeaponTable'
import { PhaseBadge } from '../../components/card/PhaseBadge'
import { AbilitiesSection } from '../../components/card/AbilitiesSection'
import { abilityEnhancedBy, abilityEnhances, abilityResourceCost } from '../../components/card/abilityReferences'
import type { RelatedAbilityTarget } from '../../components/card/RelatedAbilities'
import type { AbilityDetailRef, AbilitySelectionRef } from './AbilityChipsRow'

/**
 * 어빌리티 칩(AbilityChipsRow)을 눌렀을 때 뜨는 단독 상세 모달. 플레이 모드 화면과 로스터 편집
 * 화면(유닛 목록의 어빌리티 칩)이 함께 쓴다.
 */
export function AbilityDetailModal({
  detail,
  onClose,
  roster,
  race,
  resourceLabel,
  readOnly = false,
  onSelectAbility,
}: {
  detail: AbilityDetailRef
  onClose: () => void
  roster: Roster
  /** 이 능력이 속한 유닛을 찾아, enhances로 명시된 연관 어빌리티/무기를 계산하는 데 쓴다.
   *  타격틱 카드에서 온 능력이면(unitType 없음) 못 찾아도 정상 — 연관 목록이 그냥 비게 된다 */
  race: RaceData
  resourceLabel: string
  /** 플레이 모드 화면처럼 확정된 로스터를 읽기만 하는 화면인지 */
  readOnly?: boolean
  /** 지정하면 연관 어빌리티/무기 항목을 눌러 그 대상의 상세 모달로 이동할 수 있다 */
  onSelectAbility?: (ref: AbilitySelectionRef) => void
}) {
  const store = useRosterStore()
  const localize = useLocalize()
  const { lang } = useLang()
  /**
   * 모달이 떠 있는 동안 다른 곳에서 이 업그레이드가 켜지거나 꺼져도 실시간으로 반영되도록,
   * active/cost를 detail에 얼려두지 않고 매 렌더 roster에서 직접 읽는다.
   */
  const upgradeToggle = detail.upgradeToggle
  const toggleEntry = upgradeToggle ? roster.units.find((e) => e.id === upgradeToggle.entryId) : undefined
  const sourceUnit = detail.unitType ? findUnit(race, detail.sourceId) : undefined
  /**
   * 택티컬/팩션 카드에서 온 능력이면, 누른 능력 하나만이 아니라 그 카드가 가진 능력 전체를 보여준다.
   * 카드 능력은 서로 이어지는 경우가 많아(예: 같은 자원을 쓰는 연계 능력) 한 번에 보는 게 낫다.
   */
  const sourceCard = detail.unitType
    ? undefined
    : [...race.factionCards, ...race.tacticalCards].find((c) => c.id === detail.sourceId)
  const sourceEntry = detail.entryId ? roster.units.find((e) => e.id === detail.entryId) : undefined
  const allAbilities: Ability[] = sourceUnit
    ? [...sourceUnit.abilities, ...sourceUnit.upgrades.map((u) => u.ability)]
    : []
  /**
   * readOnly(플레이 모드 화면)일 때는 비활성(미구매 업그레이드) 대상을 아예 목록에서
   * 빼고, 표시되는 대상의 미네랄 가격도 보여주지 않는다 — 실전 참고용 화면이라 이미 확정된 로스터
   * 기준으로 "지금 실제로 쓰이는 것"만, 군더더기 없이 보여주면 된다.
   */
  const relatedTargets = (list: Ability[]): RelatedAbilityTarget[] =>
    list
      .map((a) => {
        const state = sourceUnit
          ? abilityActiveState(sourceUnit, a, {
              activeIndexes: sourceEntry?.upgradeIndexes,
              squadTierIndex: sourceEntry?.squadTierIndex,
              upgradeCounts: sourceEntry?.upgradeCounts,
            })
          : { active: true, cost: undefined }
        return {
          ability: a,
          onClick:
            onSelectAbility && sourceUnit
              ? () =>
                  onSelectAbility(
                    abilitySelectionRefFor(sourceUnit, a, {
                      sourceId: detail.sourceId,
                      sourceLabel: detail.sourceLabel,
                      unitType: detail.unitType,
                      entryId: detail.entryId,
                      localize,
                      interactive: !readOnly,
                    }),
                  )
              : undefined,
          active: state.active,
          cost: readOnly ? undefined : state.cost,
          resourceCost: abilityResourceCost(a, resourceLabel),
        }
      })
      .filter((t) => !readOnly || t.active)

  /**
   * '원하는 모형만' 업그레이드(예: 감염된 해병의 야생 변이)가 켜져 있으면, 유닛 설정 화면과 같은 고른 모형 수
   * 조절 버튼을 무기 이름 아래에 보여준다.
   */
  const toggleUnit = toggleEntry ? findUnit(race, toggleEntry.unitId) : undefined
  const upgradeCount =
    upgradeToggle &&
    toggleEntry &&
    toggleUnit?.upgrades[upgradeToggle.upgradeIndex]?.perModel &&
    toggleEntry.upgradeIndexes.includes(upgradeToggle.upgradeIndex)
      ? {
          value: unitUpgradeCount(toggleUnit, toggleEntry, upgradeToggle.upgradeIndex),
          max: perModelUpgradeMax(toggleUnit, toggleEntry),
          onChange: (n: number) =>
            store.setUnitUpgradeCount(roster.id, toggleEntry.id, upgradeToggle.upgradeIndex, n),
        }
      : undefined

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
      headerActions={
        upgradeToggle &&
        toggleEntry && (
          <button
            type="button"
            className={`modal-title-toggle ${toggleEntry.upgradeIndexes.includes(upgradeToggle.upgradeIndex) ? 'modal-title-toggle-active' : ''}`}
            onClick={() =>
              store.toggleUnitUpgrade(roster.id, toggleEntry.id, upgradeToggle.upgradeIndex, upgradeToggle.exclusiveWith)
            }
          >
            PTS: {resolveScaledCost(upgradeToggle.pts, toggleEntry.squadTierIndex)}
          </button>
        )
      }
      onClose={onClose}
    >
      {sourceCard ? (
        <div className="game-card game-card-flat">
          <AbilitiesSection abilities={sourceCard.cardAbilities} resourceLabel={resourceLabel} bare />
        </div>
      ) : (
        <div className="game-card">
          <div className="card-phase-header">
            <PhaseBadge phase={detail.ability.phase} />
            {phaseLabel(detail.ability.phase, lang)}
          </div>
          <div className="card-phase-body card-ability-detail-body">
            {detail.ability.kind === 'rule' ? (
              <RuleAbilityBlock
                ability={detail.ability}
                resourceLabel={resourceLabel}
                forWeapon={detail.forLabel}
                relatedTo={relatedTargets(abilityEnhances(allAbilities, detail.ability))}
                referencedBy={relatedTargets(abilityEnhancedBy(allAbilities, detail.ability))}
              />
            ) : (
              <WeaponTable
                rows={[
                  {
                    weapon: detail.ability,
                    for: detail.forLabel,
                    referencedBy: relatedTargets(abilityEnhancedBy(allAbilities, detail.ability)),
                    interactive: upgradeCount
                      ? { active: true, onToggle: () => {}, count: upgradeCount }
                      : undefined,
                  },
                ]}
              />
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
