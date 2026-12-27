import { useState } from 'react'
import { UNIT_TYPES, type RaceData, type Roster, type UnitCard } from '../../types'
import { UnitCardView } from '../../components/card/UnitCardView'
import { useRosterStore } from '../RosterContext'
import {
  catalogSquadTierIndexes,
  isAutoSummonedUnitId,
  rosterMineralTotal,
  rosterSlotUsage,
  unitExclusionConflict,
  unitFactionMismatch,
  unitRequiredFactionCardId,
} from '../rosterCalc'
import { makeId } from '../makeId'
import { showTopToast } from '../../components/TopToast'
import { exclusionReason, factionReason, uniqueReason } from '../addBlockReason'
import { UNIT_TYPE_COLORS } from '../unitTypeColor'
import { localizeTag } from '../../components/card/tagLabels'
import { unitTypeLabel } from '../../components/card/gameTerms'
import { useLang, useLocalize } from '../../LangContext'
import { Modal } from '../../components/Modal'
import { SlotUsageRow } from './SlotUsageRow'
import { BudgetGauge, mineralGaugeSegments } from './BudgetGauge'
import { WaveBadge } from '../../components/card/WaveBadge'

/**
 * 유닛 선택 모달. 스쿼드 크기마다 (−) 개수 (+)로 바로 넣고 뺄 수 있고, 추가해도 창이 닫히지 않는다.
 * 상단 고정 영역의 미네랄 게이지가 지금 들어간 유닛 현황(유닛마다 비용만큼의 칸)을 보여준다.
 */
export function UnitModal({ race, roster, onClose }: { race: RaceData; roster: Roster; onClose: () => void }) {
  const store = useRosterStore()
  /** 돋보기로 넣기 전에 펼쳐 본 유닛 프로필. 유닛 선택 창 위에 쌓이고 닫으면 선택 창으로 돌아온다 */
  const [previewUnit, setPreviewUnit] = useState<UnitCard | null>(null)
  const localize = useLocalize()
  const { lang } = useLang()

  const mineralTotal = rosterMineralTotal(race, roster)
  const slotUsage = rosterSlotUsage(race, roster)

  /** 이 유닛+스쿼드 크기로 직접 추가한 항목들 (자동 소환 항목 제외), 추가한 순서대로 */
  const entriesOf = (unitId: string, tierIndex: number) =>
    roster.units.filter((e) => !e.summonedBy && e.unitId === unitId && e.squadTierIndex === tierIndex)

  const subHeader = (
    <>
      <BudgetGauge
        label={lang === 'en' ? 'Minerals' : '광물'}
        kind="mineral"
        total={mineralTotal}
        cap={roster.mineralCap}
        segments={mineralGaugeSegments(race, roster, localize)}
      />
      <SlotUsageRow slotUsage={slotUsage} />
    </>
  )

  /** Hero → Core → Elite → Support → Other 순. 같은 타입 안에서는 카탈로그 순서 유지 */
  const units = race.units
    .filter((unit) => !isAutoSummonedUnitId(race, unit.id))
    .map((unit, i) => ({ unit, i }))
    .sort((a, b) => UNIT_TYPES.indexOf(a.unit.type) - UNIT_TYPES.indexOf(b.unit.type) || a.i - b.i)
    .map(({ unit }) => unit)

  return (
    <Modal title={lang === 'en' ? 'Select Units' : '유닛 선택'} subHeader={subHeader} onClose={onClose}>
      <div className="unit-picker-grid">
        {units.map((unit) => {
          const includedCount = roster.units.filter((e) => !e.summonedBy && e.unitId === unit.id).length
          const alreadyIncluded = unit.isUnique && includedCount > 0
          /** 태그로 요구하는 팩션 카드(레이너 특공대/칼라이/케리건의 군단)가 지금 선택돼 있지 않으면
           *  이 유닛은 고를 수 없다 */
          const factionMismatch = unitFactionMismatch(unit, roster)
          /** 함께 넣을 수 없는 유닛(예: 노바 강습 모드 ↔ 은신 모드)이 이미 로스터에 있으면 고를 수 없다 */
          const exclusionConflict = unitExclusionConflict(race, unit, roster)
          const addDisabled = alreadyIncluded || factionMismatch || exclusionConflict !== undefined
          /** 막힌 +를 누르면 왜 못 넣는지 화면 위쪽 알림으로 알려 준다 */
          const blockReason = alreadyIncluded
            ? uniqueReason(unit.name)
            : factionMismatch
              ? factionReason(unit.name, {
                  ko: localizeTag(unitRequiredFactionCardId(unit) ?? '', 'ko'),
                  en: localizeTag(unitRequiredFactionCardId(unit) ?? '', 'en'),
                })
              : exclusionConflict
                ? exclusionReason(unit.name, exclusionConflict.name)
                : undefined
          /** 이미 넣은 유닛은 (−)로 뺄 수 있어야 하므로, 하나도 안 넣었는데 못 넣는 경우만 흐리게 한다 */
          const dimmed = addDisabled && includedCount === 0
          const requiredFactionTag = unitRequiredFactionCardId(unit)
          /** 'Other'는 어떤 카드로도 슬롯을 부여받지 않아 예산 개념이 없으므로 강조하지 않는다 */
          const typeColor = unit.type === 'Other' ? undefined : UNIT_TYPE_COLORS[unit.type]
          const unitName = localize(unit.name)
          return (
            <div
              key={unit.id}
              className={`game-card unit-picker-tile ${dimmed ? 'unit-picker-tile-disabled' : ''}`}
              style={typeColor ? { borderLeftWidth: 3, borderLeftColor: typeColor } : undefined}
            >
              <div className="unit-picker-name">
                {unitName}
                {unit.isUnique && <span className="card-unique-badge">{lang === 'en' ? 'UNIQUE' : '유일'}</span>}
                <WaveBadge wave={unit.wave} />
                {requiredFactionTag && (
                  <span className="card-faction-badge">{localizeTag(requiredFactionTag, lang)}</span>
                )}
                <button
                  type="button"
                  className="unit-picker-preview-btn"
                  onClick={() => setPreviewUnit(unit)}
                  aria-label={lang === 'en' ? `View ${unitName} profile` : `${unitName} 프로필 보기`}
                  title={lang === 'en' ? 'View profile' : '프로필 보기'}
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                    <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
                    <path d="M15.5 15.5 21 21" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
              <div className="unit-picker-type" style={typeColor ? { color: typeColor } : undefined}>
                {unitTypeLabel(unit.type, lang)}
              </div>
              <div className="unit-picker-tiers">
                {catalogSquadTierIndexes(unit).map((tierIndex) => {
                  const tier = unit.squad[tierIndex]
                  const added = entriesOf(unit.id, tierIndex)
                  const count = added.length
                  return (
                    <div key={tierIndex} className={`unit-picker-tier ${count > 0 ? 'unit-picker-tier-active' : ''}`}>
                      <div className="unit-picker-tier-info">
                        <span className="catalog-tier-btn-top">
                          <span className="roster-squad-tier-supply">
                            {tier.supply === 0 ? (
                              <span className="roster-squad-tier-supply-empty">×</span>
                            ) : (
                              Array.from({ length: tier.supply }).map((_, j) => (
                                <span className="roster-squad-tier-supply-square" key={j} />
                              ))
                            )}
                          </span>
                        </span>
                        <span className="catalog-tier-btn-pts">{tier.pts}</span>
                      </div>
                      <div className="unit-picker-tier-qty">
                        <button
                          type="button"
                          className="gallery-qty-btn"
                          disabled={count === 0}
                          onClick={() => store.removeUnitEntry(roster.id, added[added.length - 1].id)}
                          aria-label={lang === 'en' ? `Remove one ${unitName} (${tier.modelMax})` : `${unitName} (${tier.modelMax}) 하나 빼기`}
                        >
                          −
                        </button>
                        <span className={`gallery-qty-count ${count === 0 ? 'unit-picker-tier-count-zero' : ''}`}>
                          {count}
                        </span>
                        <button
                          type="button"
                          className="gallery-qty-btn gallery-qty-btn-add"
                          aria-disabled={addDisabled || undefined}
                          onClick={() => {
                            if (!addDisabled) store.addUnitEntry(roster.id, unit.id, tierIndex, makeId())
                            else if (blockReason) showTopToast({ key: 'add-block', lines: blockReason[lang] })
                          }}
                          aria-label={lang === 'en' ? `Add ${unitName} (${tier.modelMax})` : `${unitName} (${tier.modelMax}) 추가`}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      {previewUnit && (
        <Modal title={localize(previewUnit.name)} onClose={() => setPreviewUnit(null)} className="modal-panel-narrow">
          <UnitCardView unit={previewUnit} resourceLabel={race.resourceLabel.abbr} hideName />
        </Modal>
      )}
    </Modal>
  )
}
