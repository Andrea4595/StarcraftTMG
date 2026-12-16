import { useState, type ReactNode } from 'react'
import type { KeywordEntry } from '../../data/keywords'
import { useLang, useLocalize, useT } from '../../LangContext'
import { Modal } from '../../roster/components/Modal'
import { linkRuleRefs } from '../RuleRefText'
import { faqForKeyword } from '../../data/faqLinks'
import { FaqItemList } from '../FaqModal'
import { cardsForKeyword, joinSources } from './cardIndex'
import { CardHolderList, type CardListRow } from './KeywordCards'

/** 키워드 하나의 룰(정의)을 보여주는 작은 모달. 상단 키워드 검색 결과 모달과 같은 내용이다 */
export function KeywordDefinitionModal({ entry, onClose }: { entry: KeywordEntry; onClose: () => void }) {
  const localize = useLocalize()
  const t = useT()
  const { lang } = useLang()
  const faq = faqForKeyword(entry.id)
  const cardRows: CardListRow[] = cardsForKeyword(entry.id).map(({ item, sources }) => ({
    item,
    detail: joinSources(
      sources.map((s) =>
        s.kind === 'tag' ? { label: t('유닛 키워드', 'Unit keyword'), upgrade: false } : { name: s.name, upgrade: s.upgrade },
      ),
      lang,
      localize,
    ),
  }))
  return (
    <Modal title={localize(entry.name)} onClose={onClose} className="modal-panel-narrow">
      <p className="keyword-search-definition">{linkRuleRefs(localize(entry.definition))}</p>
      {faq.length > 0 && (
        <section className="faq-linked">
          <h3 className="faq-linked-title">{t('관련 FAQ', 'Related FAQ')}</h3>
          <FaqItemList items={faq} />
        </section>
      )}
      <CardHolderList title={t('나오는 카드', 'Cards with this keyword')} rows={cardRows} collapsed />
    </Modal>
  )
}

/**
 * 누르면 그 키워드의 룰을 모달로 띄우는 버튼. 무기 KEYWORD 칸의 버블과 능력 설명 본문의 키워드
 * 강조 둘 다 이걸 쓴다. 무기 요약 행처럼 행 전체가 눌리는 곳 안에 있어도 행 클릭이 같이 일어나지
 * 않게 전파를 막는다 — 모달은 포털이라 DOM상으로는 밖에 있어도 React 이벤트는 이 버튼의 조상으로
 * 거슬러 올라오므로, 모달 쪽 클릭도 감싼 span에서 끊는다.
 */
export function KeywordButton({
  entry,
  className,
  children,
}: {
  entry: KeywordEntry
  className: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
      >
        {children}
      </button>
      {open && (
        <span onClick={(e) => e.stopPropagation()}>
          <KeywordDefinitionModal entry={entry} onClose={() => setOpen(false)} />
        </span>
      )}
    </>
  )
}
