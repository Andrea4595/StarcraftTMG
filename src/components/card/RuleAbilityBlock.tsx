import type { RuleAbility } from '../../types'
import { localize, useLang } from '../../LangContext'
import { highlightKeywords } from './keywordHighlight'
import { RelatedAbilities, type RelatedAbilityTarget } from './RelatedAbilities'
import { ResourceCostBubble } from './ResourceCostBubble'
import { abilityTypeLabel, forLine } from './gameTerms'
import { faqForAbility } from '../../data/faqLinks'
import { FaqMarkButton } from '../FaqModal'

/**
 * 룰 텍스트 본문. '\n'은 줄내림이고, '• '로 시작하는 줄이 이어지면 불릿 목록으로 묶는다
 * (예: 무리어미의 크기별 선택지).
 */
function RuleText({ text }: { text: string }) {
  const blocks: ({ kind: 'text'; text: string } | { kind: 'list'; items: string[] })[] = []
  for (const line of text.split('\n')) {
    const last = blocks[blocks.length - 1]
    if (line.startsWith('• ')) {
      if (last?.kind === 'list') last.items.push(line.slice(2))
      else blocks.push({ kind: 'list', items: [line.slice(2)] })
    } else if (last?.kind === 'text') last.text += '\n' + line
    else blocks.push({ kind: 'text', text: line })
  }
  return (
    <div className="card-rule-text">
      {blocks.map((b, i) =>
        b.kind === 'list' ? (
          <ul key={i} className="card-rule-list">
            {b.items.map((item, j) => (
              <li key={j}>{highlightKeywords(item)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{highlightKeywords(b.text)}</p>
        ),
      )}
    </div>
  )
}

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
      <RuleText text={text} />
      <FaqMarkButton title={name} items={faqForAbility(ability.id)} />
      <RelatedAbilities items={relatedTo ?? []} />
      <RelatedAbilities items={referencedBy ?? []} />
    </div>
  )
}
