import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Squad } from '../../types'
import { useLang } from '../../LangContext'

/** 고를 수 없는 칸을 눌렀을 때 뜬 안내가 저절로 사라지기까지의 시간 */
export const SQUAD_TIER_NOTICE_MS = 3000

/** 안내는 화면에 하나만: 새 안내가 뜨면 다른 선택기에서 띄운 안내는 닫는다 */
const NOTICE_EVENT = 'squad-tier-notice-shown'

/**
 * 고를 수 없는 등급 칸을 누르면 화면 위쪽에 안내를 잠깐 띄운다(레이아웃 자리를 차지하지 않는 토스트).
 * toast는 body로 포털해 그리므로 모달 안에서도 같은 자리에 뜬다
 */
export function useSquadTierNotice() {
  const id = useId()
  const [text, setText] = useState<string | null>(null)
  const [seq, setSeq] = useState(0)
  useEffect(() => {
    if (text === null) return
    const timer = window.setTimeout(() => setText(null), SQUAD_TIER_NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [text, seq])
  useEffect(() => {
    const onOther = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) setText(null)
    }
    window.addEventListener(NOTICE_EVENT, onOther)
    return () => window.removeEventListener(NOTICE_EVENT, onOther)
  }, [id])
  const show = (next: string) => {
    window.dispatchEvent(new CustomEvent(NOTICE_EVENT, { detail: id }))
    setText(next)
    setSeq((n) => n + 1)
  }
  const toast =
    text === null
      ? null
      : createPortal(
          // key로 다시 누를 때마다 등장 애니메이션을 새로 건다
          <div className="squad-tier-notice" role="status" key={seq} onClick={() => setText(null)}>
            {text}
          </div>,
          document.body,
        )
  return { show, toast }
}

export interface SquadTableSelection {
  activeIndex: number
  /** 이 인덱스들만 클릭해서 고를 수 있다 (최소 인원 tier는 실전에서 선택할 이유가 없어 제외됨) */
  selectableIndexes: number[]
  onSelect: (index: number) => void
  /** 고를 수 없는 칸을 눌렀을 때 띄울 안내. 없으면 그 칸은 눌러도 아무 일도 없다 */
  noticeFor?: (index: number) => { ko: string; en: string } | null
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
