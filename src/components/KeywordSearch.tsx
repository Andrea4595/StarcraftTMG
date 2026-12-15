import { useEffect, useMemo, useState } from 'react'
import { KEYWORDS, type KeywordEntry } from '../data/keywords'
import { searchFaq } from '../data/faq'
import { localize, useLang } from '../LangContext'
import { FaqModal } from './FaqModal'
import { loadRulebook, searchRulebook, sectionLabel, type RulebookMatch } from '../data/rulebook'
import { RulebookModal } from './RulebookModal'
import { KeywordDefinitionModal } from './card/KeywordButton'
import { searchAbilities, type AbilityGroup } from './card/cardIndex'
import { AbilityHoldersModal } from './card/KeywordCards'

/** 키워드 결과 아래에 붙는 FAQ 결과 최대 개수. 키워드 결과를 밀어내지 않도록 적게 둔다 */
const MAX_FAQ_RESULTS = 6
/** 룰북 결과 최대 개수. "8.9"처럼 번호로 찾으면 하위 항목이 많아 조금 넉넉히 둔다 */
const MAX_RULEBOOK_RESULTS = 8
/** 능력·무기 이름 결과 최대 개수 */
const MAX_ABILITY_RESULTS = 6

export function KeywordSearch() {
  const { lang } = useLang()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<KeywordEntry | null>(null)
  const [abilityGroup, setAbilityGroup] = useState<AbilityGroup | null>(null)
  const [faqItemId, setFaqItemId] = useState<string | null>(null)
  const [rulebook, setRulebook] = useState<{ key: string; query: string } | null>(null)
  const [rulebookMatches, setRulebookMatches] = useState<RulebookMatch[]>([])

  // 룰북은 용량이 커서 처음 검색할 때 불러온다. 이후로는 캐시를 쓴다
  useEffect(() => {
    if (!query.trim()) return
    let alive = true
    loadRulebook(lang)
      .then((book) => alive && setRulebookMatches(searchRulebook(book, query, MAX_RULEBOOK_RESULTS)))
      .catch(() => alive && setRulebookMatches([]))
    return () => {
      alive = false
    }
  }, [query, lang])
  const shownRulebook = query.trim() ? rulebookMatches : []

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return KEYWORDS.filter(
      (k) => k.name.en.toLowerCase().includes(q) || k.name.ko.toLowerCase().includes(q),
    ).slice(0, 8)
  }, [query])

  const abilityMatches = useMemo(() => searchAbilities(query, MAX_ABILITY_RESULTS), [query])

  const faqMatches = useMemo(() => searchFaq(query).slice(0, MAX_FAQ_RESULTS), [query])

  return (
    <div className="keyword-search">
      <input
        type="text"
        className="keyword-search-input"
        placeholder={lang === 'en' ? 'Search keywords, abilities, FAQ, rules...' : '키워드·능력·FAQ·룰북 검색...'}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {(matches.length > 0 || abilityMatches.length > 0 || faqMatches.length > 0 || shownRulebook.length > 0) && (
        <div className="keyword-search-results">
          {matches.map((k) => (
            <button
              type="button"
              key={k.id}
              className="keyword-search-result"
              onClick={() => {
                setSelected(k)
                setQuery('')
              }}
            >
              {localize(k.name, lang)}
            </button>
          ))}
          {abilityMatches.map((group) => (
            <button
              type="button"
              key={`${group.ability.kind}:${group.ability.name.en}`}
              className="keyword-search-result keyword-search-result-faq keyword-search-result-ability"
              onClick={() => {
                setAbilityGroup(group)
                setQuery('')
              }}
            >
              <span className="keyword-search-faq-tag">
                {group.ability.kind === 'weapon' ? (lang === 'en' ? 'WEAPON' : '무기') : lang === 'en' ? 'ABILITY' : '능력'}
              </span>
              <span className="keyword-search-rule-text">
                <span className="keyword-search-faq-q">{localize(group.ability.name, lang)}</span>
                <span className="keyword-search-rule-snippet">
                  {group.holders
                    .slice(0, 3)
                    .map((h) => localize(h.item.card.name, lang))
                    .join(', ')}
                  {group.holders.length > 3 && (lang === 'en' ? ` +${group.holders.length - 3}` : ` 외 ${group.holders.length - 3}`)}
                </span>
              </span>
            </button>
          ))}
          {faqMatches.map(({ item }) => (
            <button
              type="button"
              key={item.id}
              className="keyword-search-result keyword-search-result-faq"
              onClick={() => {
                setFaqItemId(item.id)
                setQuery('')
              }}
            >
              <span className="keyword-search-faq-tag">FAQ</span>
              <span className="keyword-search-faq-q">{item.q}</span>
            </button>
          ))}
          {shownRulebook.map(({ section, snippet }) => (
            <button
              type="button"
              key={section.key}
              className="keyword-search-result keyword-search-result-faq keyword-search-result-rule"
              onClick={() => {
                setRulebook({ key: section.key, query })
                setQuery('')
              }}
            >
              <span className="keyword-search-faq-tag">{lang === 'en' ? 'RULES' : '룰북'}</span>
              <span className="keyword-search-rule-text">
                <span className="keyword-search-faq-q">{sectionLabel(section)}</span>
                {snippet && <span className="keyword-search-rule-snippet">{snippet}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
      {selected && (
        <KeywordDefinitionModal entry={selected} onClose={() => setSelected(null)} />
      )}
      {abilityGroup && <AbilityHoldersModal group={abilityGroup} onClose={() => setAbilityGroup(null)} />}
      {rulebook && (
        <RulebookModal sectionKey={rulebook.key} highlight={rulebook.query} onClose={() => setRulebook(null)} />
      )}
      {faqItemId && <FaqModal initialItemId={faqItemId} onClose={() => setFaqItemId(null)} />}
    </div>
  )
}
