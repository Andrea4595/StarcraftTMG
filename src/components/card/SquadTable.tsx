import { Fragment, useEffect, useId, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { Squad } from '../../types'
import { useLang } from '../../LangContext'
import { splitRuleRefs } from '../../data/rulebook'
import { RulebookModal } from '../RulebookModal'

/** 고를 수 없는 칸을 눌렀을 때 뜬 안내가 저절로 사라지기까지의 시간 (두 줄을 읽을 만큼) */
export const SQUAD_TIER_NOTICE_MS = 6000

/** 안내는 화면에 하나만: 새 안내가 뜨면 다른 선택기에서 띄운 안내는 닫는다 */
const NOTICE_EVENT = 'squad-tier-notice-shown'

/**
 * 고를 수 없는 등급 칸을 누르면 화면 위쪽에 안내를 잠깐 띄운다(레이아웃 자리를 차지하지 않는 토스트).
 * 글 속 규칙서 번호는 누르면 그 섹션을 규칙서 창으로 연다. 규칙서 창은 토스트와 따로 들고 있어서,
 * 토스트가 사라져도 열린 채로 남는다. toast는 body로 포털해 그리므로 모달 안에서도 같은 자리에 뜬다
 */
export function useSquadTierNotice() {
  const id = useId()
  const [lines, setLines] = useState<string[] | null>(null)
  const [seq, setSeq] = useState(0)
  const [ruleNum, setRuleNum] = useState<string | null>(null)
  useEffect(() => {
    if (lines === null) return
    const timer = window.setTimeout(() => setLines(null), SQUAD_TIER_NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [lines, seq])
  useEffect(() => {
    const onOther = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) setLines(null)
    }
    window.addEventListener(NOTICE_EVENT, onOther)
    return () => window.removeEventListener(NOTICE_EVENT, onOther)
  }, [id])
  const show = (next: string[]) => {
    window.dispatchEvent(new CustomEvent(NOTICE_EVENT, { detail: id }))
    setLines(next)
    setSeq((n) => n + 1)
  }
  const toast = (
    <>
      {lines !== null &&
        createPortal(
          // key로 다시 누를 때마다 등장 애니메이션을 새로 건다. 글 아무 데나 누르면 닫힌다
          // 배경이 왼쪽에서 오른쪽으로 차는 게이지(::before)로 남은 시간을 보여 준다. 다 차면 위 타이머가 닫는다
          <div
            className="squad-tier-notice"
            role="status"
            key={seq}
            style={{ '--notice-ms': `${SQUAD_TIER_NOTICE_MS}ms` } as CSSProperties}
            onClick={() => setLines(null)}
          >
            {lines.map((line, li) => (
              <p className="squad-tier-notice-line" key={li}>
                {splitRuleRefs(line).map((piece, pi) =>
                  'num' in piece ? (
                    <button
                      type="button"
                      className="rule-ref-btn"
                      key={pi}
                      onClick={(e) => {
                        e.stopPropagation()
                        setLines(null)
                        setRuleNum(piece.num)
                      }}
                    >
                      {piece.text}
                    </button>
                  ) : (
                    <Fragment key={pi}>{piece.text}</Fragment>
                  ),
                )}
              </p>
            ))}
          </div>,
          document.body,
        )}
      {ruleNum !== null && <RulebookModal sectionKey={ruleNum} onClose={() => setRuleNum(null)} />}
    </>
  )
  return { show, toast }
}

export interface SquadTableSelection {
  activeIndex: number
  /** 이 인덱스들만 클릭해서 고를 수 있다 (최소 인원 tier는 실전에서 선택할 이유가 없어 제외됨) */
  selectableIndexes: number[]
  onSelect: (index: number) => void
  /** 고를 수 없는 칸을 눌렀을 때 띄울 안내. 없으면 그 칸은 눌러도 아무 일도 없다 */
  noticeFor?: (index: number) => { ko: string[]; en: string[] } | null
}

export function SquadTable({
  squad,
  selection,
  highlightIndex,
}: {
  squad: Squad[]
  selection?: SquadTableSelection
  /** selection이 없을 때, 이 인덱스의 칸을 현재 등급으로 강조 표시한다 (버튼이 아닌 읽기 전용 강조) */
  highlightIndex?: number
}) {
  const { lang } = useLang()
  const { show, toast } = useSquadTierNotice()
  return (
    <div className="card-squad">
      {squad.map((s, i) => {
        const content = (
          <>
            <div className="card-squad-tier-value">
              {s.modelMin === s.modelMax ? s.modelMin : `${s.modelMin} - ${s.modelMax}`}
            </div>
            <div className="card-squad-tier-label">{lang === 'en' ? 'MODELS' : '모형'}</div>
            <div className="card-squad-tier-value">{s.supply}</div>
            <div className="card-squad-tier-label">{lang === 'en' ? 'SUPPLY' : '인구수'}</div>
          </>
        )

        if (selection?.selectableIndexes.includes(i)) {
          const active = selection.activeIndex === i
          return (
            <button
              type="button"
              key={i}
              className={`card-squad-tier card-squad-tier-btn ${active ? 'card-squad-tier-btn-active' : ''}`}
              onClick={() => selection.onSelect(i)}
            >
              {content}
            </button>
          )
        }

        const notice = selection?.noticeFor?.(i)
        if (notice) {
          return (
            <button
              type="button"
              key={i}
              className="card-squad-tier card-squad-tier-btn card-squad-tier-btn-unavailable"
              aria-disabled="true"
              onClick={() => show(lang === 'en' ? notice.en : notice.ko)}
            >
              {content}
            </button>
          )
        }

        return (
          <div
            className={`card-squad-tier ${i === highlightIndex ? 'card-squad-tier-highlight' : ''}`}
            key={i}
          >
            {content}
          </div>
        )
      })}
      {toast}
    </div>
  )
}
