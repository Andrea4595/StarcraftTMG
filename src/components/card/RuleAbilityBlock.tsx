import type { RuleAbility } from '../../types'
import { localize, useLang } from '../../LangContext'
import { highlightKeywords } from './keywordHighlight'
import { RelatedAbilities, type RelatedAbilityTarget } from './RelatedAbilities'
import { ResourceCostBubble } from './ResourceCostBubble'
import { abilityTypeLabel, forLine } from './gameTerms'
import { faqForAbility } from '../../data/faqLinks'
import { FaqMarkButton } from '../FaqModal'



export function RuleAbilityBlock({
  ability,
  resourceLabel,
  ptsLabel,
  forWeapon,
  interactive,
  relatedTo,
  referencedBy,
}: {
  ability: RuleAbility
  /** 이 종족의 자원 약어 (예: 'CP', 'BM', 'PE') */
  resourceLabel: string
  /** 업그레이드로 제공되는 능력일 때만 지정 (미네랄 비용 표시) */
  ptsLabel?: string
  forWeapon?: string
  /** 지정하면 PTS 배지가 이 업그레이드를 켜고 끄는 버튼이 된다 */
  interactive?: { active: boolean; onToggle: () => void }
  /** 이 능력의 룰 텍스트가 이름으로 직접 언급하는, 같은 유닛의 다른 어빌리티/무기 */
  relatedTo?: RelatedAbilityTarget[]
  /** 이 능력을 이름으로 언급(강화)하는, 같은 유닛의 다른 어빌리티 */
  referencedBy?: RelatedAbilityTarget[]
}) {
  const { lang } = useLang()
  const text = lang === 'en' ? ability.rule.en : ability.rule.ko || ability.rule.en
  const name = localize(ability.name, lang)

  return (
    <div className={`card-rule-ability ${interactive && !interactive.active ? 'card-rule-ability-dim' : ''}`}>
      <div className="card-rule-ability-header">
        <div className="card-rule-ability-title">
          <span className="card-rule-ability-name">{name}</span>
          <FaqMarkButton title={name} items={faqForAbility(ability.id)} />
        </div>
        <div className="card-rule-ability-right">
          {ptsLabel !== undefined &&
            (interactive ? (
              <button
                type="button"
                className={`card-pts-badge card-pts-toggle ${interactive.active ? 'card-pts-toggle-active' : ''}`}
                onClick={interactive.onToggle}
              >
                PTS: {ptsLabel}
              </button>
            ) : (
              <span className="card-pts-badge">PTS: {ptsLabel}</span>
            ))}
          <span className={`card-badge card-badge-${ability.type.toLowerCase()}`}>{abilityTypeLabel(ability.type, lang)}</span>
          {ability.type !== 'Passive' && ability.cost !== 0 && (
            <ResourceCostBubble amount={ability.cost} label={resourceLabel} />
          )}
        </div>
      </div>
      {forWeapon && <div className="card-weapon-for">{forLine(forWeapon, lang)}</div>}
      <p className="card-rule-text">{highlightKeywords(text)}</p>
      <RelatedAbilities items={relatedTo ?? []} />
      <RelatedAbilities items={referencedBy ?? []} />
    </div>
  )
}
