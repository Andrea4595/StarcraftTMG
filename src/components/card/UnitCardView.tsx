import type { ReactNode } from 'react'
import type { Ability, UnitCard } from '../../types'
import { StatBoxes } from './StatBoxes'
import { SquadTable, type SquadTableSelection } from './SquadTable'
import { KeywordList } from './KeywordText'
import { AbilitiesSection, type UpgradeToggleState } from './AbilitiesSection'
import { formatScaledCost } from './costDisplay'
import { localizeTag } from './tagLabels'
import { unitTypeLabel } from './gameTerms'
import { useLang, useLocalize } from '../../LangContext'
import { unitForLabelResolver, unitRequiredFactionCardId } from '../../roster/rosterCalc'
import { WaveBadge } from './WaveBadge'
import { CardArt } from './CardArt'
import { cardImageFocus, cardImageUrl } from './cardImages'

export function UnitCardView({
  unit,
  resourceLabel,
  upgradeToggle,
  squadSelection,
  squadTierSelector,
  finalCost,
  abilitiesOverride,
  squadHighlightIndex,
  onSelectAbility,
  hideName = false,
}: {
  unit: UnitCard
  resourceLabel: string
  /** 지정하면 업그레이드 PTS 배지가 켜고 끄는 버튼이 된다 (유닛 편집 화면) */
  upgradeToggle?: UpgradeToggleState
  /** 지정하면 스쿼드 등급 박스가 등급을 고르는 버튼이 된다 (유닛 편집 화면) */
  squadSelection?: SquadTableSelection
  /**
   * 지정하면 스탯 박스 왼쪽에 컴팩트 스쿼드 등급 선택기(SquadTierSelector)를 붙이고, 그 아래 큰
   * 스쿼드 박스(SquadTable)는 생략한다 — 로스터 편집 화면 전용. 플레이 모드/내보내기 화면은
   * 기존 SquadTable을 그대로 쓴다.
   */
  squadTierSelector?: ReactNode
  /** 이 로스터 항목이 스쿼드+업그레이드를 합쳐 실제로 소모하는 최종 미네랄. 지정하면 헤더 우측에 배지로 표시 */
  finalCost?: number
  /**
   * 지정하면 unit.abilities/unit.upgrades 대신 이 목록만 보여준다 (완전 읽기 전용 참조 화면용:
   * 비활성 업그레이드와 봉인된 기본 무기를 뺀, 실제로 적용된 능력만 미리 걸러서 넘긴다).
   */
  abilitiesOverride?: Ability[]
  /** squadSelection이 없을 때, 이 인덱스를 현재 등급으로 배지 강조만 한다 (클릭 불가) */
  squadHighlightIndex?: number
  /** 지정하면 이름 직접 언급으로 찾은 연관 어빌리티/무기 항목을 눌러 그 대상의 상세 모달로 이동할 수 있다 */
  onSelectAbility?: (ability: Ability) => void
  /** 창 제목에 이미 이름이 있을 때 카드 안의 이름을 뺀다 (배지·분류는 그대로) */
  hideName?: boolean
}) {
  const localize = useLocalize()
  const { lang } = useLang()
  const pts = formatScaledCost(unit.squad.map((s) => s.pts))
  const requiredFactionTag = unitRequiredFactionCardId(unit)

  return (
    <div className="game-card">
      <div className="card-art-detail-top">
      <CardArt src={cardImageUrl(unit.id)} focus={cardImageFocus(unit.id)} className="card-art-detail" label={lang === 'en' ? 'Unit photo' : '유닛 사진'} />
      <div className="card-art-detail-main">
      <div className="card-header">
        <div className="card-header-main">
          <div className="card-title-row">
            <div className="card-title">
              {!hideName && localize(unit.name)}
              {unit.isUnique && <span className="card-unique-badge">{lang === 'en' ? 'UNIQUE' : '유일'}</span>}
              <WaveBadge wave={unit.wave} />
              {requiredFactionTag && (
                <span className="card-faction-badge">{localizeTag(requiredFactionTag, lang)}</span>
              )}
            </div>
            <div className="card-tags">
              <KeywordList keywords={unit.tags.filter((t) => t.name !== 'Unique' && t.name !== requiredFactionTag)} />
            </div>
          </div>
          <div className="card-subtitle">{unitTypeLabel(unit.type, lang)}</div>
        </div>
        <StatBoxes unit={unit} />
        {finalCost !== undefined && (
          <div className="card-pts-badge card-header-cost-badge">COST: {finalCost}</div>
        )}
      </div>

      <div className="card-body-top">
        <div className="card-top-right">
          <div className="card-squad-row">
            {squadTierSelector ?? (
              <SquadTable squad={unit.squad} selection={squadSelection} highlightIndex={squadHighlightIndex} />
            )}
            <div className="card-pts-badge card-pts-badge-header">PTS: {pts}</div>
          </div>
        </div>
      </div>
      </div>
      </div>

      {abilitiesOverride ? (
        <AbilitiesSection
          unit={unit}
          abilities={abilitiesOverride}
          forNameOf={unitForLabelResolver(unit, localize)}
          resourceLabel={resourceLabel}
          onSelectAbility={onSelectAbility}
          showRelated={false}
        />
      ) : (
        <AbilitiesSection
          unit={unit}
          abilities={unit.abilities}
          upgrades={unit.upgrades}
          resourceLabel={resourceLabel}
          upgradeToggle={upgradeToggle}
          onSelectAbility={onSelectAbility}
          showRelated={false}
        />
      )}
    </div>
  )
}
