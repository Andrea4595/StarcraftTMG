import { useEffect, useMemo, useRef, useState } from 'react'
import { FAQ_SECTIONS, FAQ_VERSION, searchFaq, type FaqItem } from '../data/faq'
import { useLang, useT } from '../LangContext'
import { Modal } from '../roster/components/Modal'
import { linkRuleRefs } from './RuleRefText'

/**
 * 공식 FAQ 한글 번역을 섹션별로 접고 펼쳐 보여주는 모달. initialItemId를 주면(키워드 검색에서 FAQ 결과를
 * 눌렀을 때) 그 문항을 펼친 채 그 위치로 스크롤해 연다.
 */
export function FaqModal({ initialItemId, onClose }: { initialItemId?: string; onClose: () => void }) {
  const { lang } = useLang()
  const t = useT()
  const [query, setQuery] = useState('')
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set(initialItemId ? [initialItemId] : []))
  const itemRefs = useRef(new Map<string, HTMLElement>())

  useEffect(() => {
    if (!initialItemId) return
    itemRefs.current.get(initialItemId)?.scrollIntoView({ block: 'start' })
  }, [initialItemId])

  /** 검색 중이면 맞는 문항만 남기고 모두 펼친다. 검색어가 없으면 전체 섹션을 그대로 보여준다 */
  const visible = useMemo(() => {
    if (!query.trim()) return FAQ_SECTIONS
    const matchedIds = new Set(searchFaq(query).map((m) => m.item.id))
    return FAQ_SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => matchedIds.has(i.id)) })).filter(
      (s) => s.items.length > 0,
    )
  }, [query])
  const searching = query.trim().length > 0

  const toggle = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <Modal
      title={t('자주 묻는 질문 (FAQ)', 'Frequently Asked Questions (FAQ)')}
      className="modal-panel-faq"
      onClose={onClose}
      subHeader={
        <div className="faq-subheader">
          <div className="faq-meta">
            FAQ v{FAQ_VERSION.version} · {FAQ_VERSION.date} · {t('한글 번역: 자원이 부족합니다', 'Korean translation: 자원이 부족합니다')}
            {lang === 'en' && <div>English FAQ is not available yet — showing the Korean translation.</div>}
          </div>
          <input
            type="text"
            className="keyword-search-input faq-search-input"
            placeholder={t('FAQ 검색...', 'Search FAQ...')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      }
    >
      {visible.length === 0 && <div className="faq-empty">{t('검색 결과가 없습니다.', 'No results found.')}</div>}
      {visible.map((section) => (
        <section key={section.id} className="faq-section">
          <h3 className="faq-section-title">{section.title}</h3>
          {section.items.map((item) => {
            const open = searching || openIds.has(item.id)
            return (
              <div
                key={item.id}
                className={`faq-item ${open ? 'faq-item-open' : ''}`}
                ref={(el) => {
                  if (el) itemRefs.current.set(item.id, el)
                  else itemRefs.current.delete(item.id)
                }}
              >
                <button type="button" className="faq-question" onClick={() => toggle(item.id)} aria-expanded={open}>
                  <span className="faq-q-mark">Q</span>
                  <span>{item.q}</span>
                </button>
                {open && (
                  <div className="faq-answer">
                    <span className="faq-a-mark">A</span>
                    <span>{linkRuleRefs(item.a)}</span>
                  </div>
                )}
              </div>
            )
          })}
        </section>
      ))}
    </Modal>
  )
}

/** 로스터 상단 아이콘 줄에 붙는 FAQ 버튼 */
export function FaqButton() {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="btn roster-icon-btn"
        onClick={() => setOpen(true)}
        aria-label={t('자주 묻는 질문', 'FAQ')}
        title={t('자주 묻는 질문 (FAQ)', 'Frequently Asked Questions (FAQ)')}
      >
        <span className="roster-icon roster-icon-faq" aria-hidden="true" />
      </button>
      {open && <FaqModal onClose={() => setOpen(false)} />}
    </>
  )
}

/**
 * 능력·키워드에 연결된 FAQ 문항 목록. 보통 1~3개라 처음부터 답까지 펼쳐 둔다. 영문 모드에서도 한글
 * 번역만 있어 그 사실을 한 줄로 알린다.
 */
export function FaqItemList({ items }: { items: FaqItem[] }) {
  const { lang } = useLang()
  return (
    <div className="faq-linked-list">
      {lang === 'en' && <div className="faq-meta">English FAQ is not available yet — showing the Korean translation.</div>}
      {items.map((item) => (
        <div key={item.id} className="faq-item faq-item-open">
          <div className="faq-question faq-question-static">
            <span className="faq-q-mark">Q</span>
            <span>{item.q}</span>
          </div>
          <div className="faq-answer">
            <span className="faq-a-mark">A</span>
            <span>{linkRuleRefs(item.a)}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * 능력 설명 아래에 붙는 'FAQ' 버튼. 누르면 그 능력을 다루는 FAQ 문항만 모아 모달로 보여 준다.
 * 연결된 문항이 없으면 아무것도 그리지 않는다. 이미지 내보내기에서는 CSS로 숨긴다.
 */
export function FaqMarkButton({ title, items }: { title: string; items: FaqItem[] }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  return (
    <>
      <button
        type="button"
        className="faq-mark"
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
        aria-label={t(`${title} 관련 FAQ ${items.length}개`, `${items.length} FAQ entries about ${title}`)}
        title={t('FAQ로 바뀌거나 분명해진 내용이 있습니다', 'Changed or clarified by the FAQ')}
      >
        <span className="faq-mark-tag">FAQ</span>
        {t(`관련 문항 ${items.length}개`, `${items.length} FAQ ${items.length === 1 ? 'entry' : 'entries'} on this ability`)}
      </button>
      {open && (
        <span onClick={(e) => e.stopPropagation()}>
          <Modal title={`${title} · FAQ`} className="modal-panel-narrow" onClose={() => setOpen(false)}>
            <FaqItemList items={items} />
          </Modal>
        </span>
      )}
    </>
  )
}
