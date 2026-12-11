import type { TacticalCard } from '../../types'
import { AbilitiesSection } from './AbilitiesSection'
import { useLang, useLocalize } from '../../LangContext'
import { localizeTag } from './tagLabels'
import { tacticalCardRequiredFactionCardId } from '../../roster/rosterCalc'
import { WaveBadge } from './WaveBadge'
import { unitTypeLabel } from './gameTerms'
import { cardImageUrl } from './cardImages'
import './cardArt.css'

export function TacticalCardView({
  card,
  resourceLabel,
  isFactionCard = false,
  count,
}: {
  card: TacticalCard
  /** 이 종족의 자원 명칭 (전체/축약형) */
  resourceLabel: { full: string; abbr: string }
  /** 팩션을 정의하는 대표 카드인지 (헤더 서브타이틀 표시용) */
  isFactionCard?: boolean
  /** 로스터에 이 카드가 몇 장 포함됐는지. 2장 이상이면 이름 옆에 배지로 표시 */
  count?: number
}) {
  const localize = useLocalize()
  const { lang } = useLang()
  const subtitle = isFactionCard
    ? lang === 'en' ? 'Faction Card' : '진영 카드'
    : card.gasPts !== undefined
      ? lang === 'en' ? `${card.gasPts} Gas` : `가스 ${card.gasPts}`
      : ''
  const requiredFactionTag = tacticalCardRequiredFactionCardId(card)
  const art = cardImageUrl(card.id)

  return (
    <div className="game-card">
      <div className="card-header">
        <div>
          <div className="card-title">
            {localize(card.name)}
            {card.isUnique && <span className="card-unique-badge">{lang === 'en' ? 'UNIQUE' : '유일'}</span>}
            <WaveBadge wave={card.wave} />
            {requiredFactionTag && <span className="card-faction-badge">{localizeTag(requiredFactionTag, lang)}</span>}
            {count !== undefined && count > 1 && <span className="card-count-badge">x{count}</span>}
          </div>
          <div className="card-subtitle">{subtitle}</div>
        </div>
      </div>

      <div className="card-body-top">
        <div className="card-top-right">
          <div className="card-slot-list">
            {card.resource > 0 && (
              <div className="card-slot-row card-slot-row-resource">
                <span>{lang === 'en' ? 'RESOURCE' : '자원'}</span>
                <span>+{card.resource} {resourceLabel.abbr}</span>
              </div>
            )}
            {card.slot.map((s, i) => (
              <div className={`card-slot-row card-slot-row-${s.unitType.toLowerCase()}`} key={i}>
                <span>{lang === 'en' ? `${s.unitType.toUpperCase()} SLOT` : `${unitTypeLabel(s.unitType, lang)} 슬롯`}</span>
                <span>{s.count}</span>
              </div>
            ))}
          </div>
        </div>
        {/* 카드 일러스트: 자원·슬롯 목록 오른쪽 빈자리에 통째로 */}
        {art && <img className="tactical-card-view-art" src={art} alt="" />}
      </div>

      <AbilitiesSection
        abilities={card.cardAbilities}
        resourceLabel={resourceLabel.abbr}
        title={lang === 'en' ? 'CARD ABILITIES' : '특수 능력'}
      />
    </div>
  )
}
