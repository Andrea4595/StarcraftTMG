import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { loadRulebook, RULEBOOK_SOURCE, sectionLabel, splitRuleRefs, figureUrl, type RulebookSection } from '../data/rulebook'
import { useLang, useT } from '../LangContext'
import { Modal } from '../roster/components/Modal'

/**
 * 룰북 한 섹션을 보여 주는 모달. 이전·다음 섹션과 상위 섹션으로 옮겨 다닐 수 있다.
 * highlight를 주면(키워드 검색에서 연 경우) 본문에서 그 낱말을 표시한다.
 */
export function RulebookModal({
  sectionKey,
  highlight,
  onClose,
}: {
  sectionKey: string
  highlight?: string
  onClose: () => void
}) {
  const { lang } = useLang()
  const t = useT()
  const [sections, setSections] = useState<RulebookSection[] | null>(null)
  const [key, setKey] = useState(sectionKey)
  const [failed, setFailed] = useState(false)
  const bodyTop = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    loadRulebook(lang)
      .then((book) => alive && setSections(book.sections))
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [lang])

  const loaded = sections !== null
  useEffect(() => {
    const body = bodyTop.current?.closest('.modal-body')
    if (!body) return
    // 검색어가 본문에 있으면 처음 나온 곳으로, 아니면 맨 위로
    const first = key === sectionKey && highlight ? body.querySelector('mark') : null
    if (first) first.scrollIntoView({ block: 'center' })
    else body.scrollTo(0, 0)
  }, [key, loaded, sectionKey, highlight])

  const index = sections ? sections.findIndex((s) => s.key === key) : -1
  // 언어를 바꿔 같은 key가 없으면(용어집 항목은 언어마다 제목이 다르다) 같은 번호의 첫 섹션으로
  const section =
    index >= 0 ? sections![index] : sections?.find((s) => s.num === key.split(':')[0]) ?? null
  const at = section && sections ? sections.indexOf(section) : -1
  const prev = at > 0 ? sections![at - 1] : null
  const next = sections && at >= 0 && at < sections.length - 1 ? sections[at + 1] : null
  const parentNum = section && section.num.includes('.') ? section.num.replace(/\.\d+$/, '') : null
  const parent = parentNum ? sections?.find((s) => s.num === parentNum) ?? null : null
  const mark = key === sectionKey ? highlight : undefined
  /** 본문 속 다른 섹션 번호("8.9.1 항목")는 눌러서 이 모달 안에서 그 섹션으로 옮긴다 */
  const renderPara = (text: string) =>
    splitRuleRefs(text).map((piece, i) =>
      'num' in piece && piece.num !== section?.num && sections?.some((s) => s.num === piece.num) ? (
        <button key={i} type="button" className="rule-ref-btn" onClick={() => setKey(piece.num)}>
          {piece.text}
        </button>
      ) : (
        <Fragment key={i}>{highlightText(piece.text, mark)}</Fragment>
      ),
    )

  return (
    <Modal
      title={section ? sectionLabel(section) : t('룰북', 'Rulebook')}
      className="modal-panel-rulebook"
      onClose={onClose}
      subHeader={
        section && (
          <div className="rulebook-meta">
            {RULEBOOK_SOURCE[lang]} · PDF {t(`${section.page}쪽`, `p.${section.page}`)}
            {parent && (
              <>
                {' · '}
                <button type="button" className="rulebook-link" onClick={() => setKey(parent.key)}>
                  ↑ {sectionLabel(parent)}
                </button>
              </>
            )}
          </div>
        )
      }
    >
      <div ref={bodyTop} />
      {failed && <div className="faq-empty">{t('룰북을 불러오지 못했습니다.', 'Could not load the rulebook.')}</div>}
      {!failed && !section && <div className="faq-empty">{t('불러오는 중…', 'Loading…')}</div>}
      {section && (
        <div className="rulebook-body">
          {section.body ? (
            section.body.split('\n\n').map((para, i) => {
              const figure = para.match(/^!\[\]\(([^)]+)\)$/)
              if (figure)
                return (
                  <img
                    key={i}
                    className="rulebook-figure"
                    src={figureUrl(lang, figure[1])}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                )
              if (para.startsWith('### '))
                return (
                  <h4 key={i} className="rulebook-subhead">
                    {renderPara(para.slice(4))}
                  </h4>
                )
              if (para.startsWith('> ')) {
                // 여백 글(디자이너 노트·아바투르의 조언·참고)과 그림 설명은 본문과 구분되는 글상자로
                const text = para.slice(2)
                const label = text.match(NOTE_LABEL)
                return (
                  <aside key={i} className="rulebook-note">
                    {label && <strong className="rulebook-note-label">{label[1]}</strong>}
                    {renderPara(label ? text.slice(label[0].length) : text)}
                  </aside>
                )
              }
              return (
                <p key={i} className={para.startsWith('• ') ? 'rulebook-bullet' : undefined}>
                  {renderPara(para)}
                </p>
              )
            })
          ) : (
            <p className="rulebook-empty">{t('본문 없이 아래 항목들로 이어집니다.', 'This section continues in its sub-sections.')}</p>
          )}
          <div className="rulebook-nav">
            <button type="button" className="btn" disabled={!prev} onClick={() => prev && setKey(prev.key)}>
              ← {prev ? sectionLabel(prev) : ''}
            </button>
            <button type="button" className="btn" disabled={!next} onClick={() => next && setKey(next.key)}>
              {next ? sectionLabel(next) : ''} →
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

/** 글상자 머리말. 머리말만 굵게 따로 보여 준다 */
const NOTE_LABEL = /^(디자이너 노트|아바투르의 조언|참고|핵심 규칙|DESIGNER[’']S NOTE|Abathur[’']s TIP|NOTE|IMPORTANT)\s*:?\s*/

/** 공백을 무시하고 검색어를 찾아 <mark>로 감싼다 (한국어 본문은 낱말 중간에 공백이 낄 수 있다) */
function highlightText(text: string, query?: string): ReactNode {
  const q = query?.trim()
  if (!q || /^\d+(\.\d+)*\.?$/.test(q)) return text
  const pattern = Array.from(q.replace(/\s+/g, ''))
    .map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s*')
  if (!pattern) return text
  const parts = text.split(new RegExp(`(${pattern})`, 'gi'))
  if (parts.length === 1) return text
  return parts.map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : <Fragment key={i}>{part}</Fragment>))
}
