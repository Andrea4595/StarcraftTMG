import { useEffect, useState } from 'react'
import type { Squad } from '../../types'
import { useLang } from '../../LangContext'

/** 고를 수 없는 칸을 눌렀을 때 뜬 안내가 저절로 사라지기까지의 시간 */
export const SQUAD_TIER_NOTICE_MS = 4000

/** 고를 수 없는 등급 칸을 누르면 안내를 잠깐 띄운다. 같은 칸을 다시 누르면 닫는다 */
export function useSquadTierNotice() {
  const [noticeIndex, setNoticeIndex] = useState<number | null>(null)
  useEffect(() => {
    if (noticeIndex === null) return
    const timer = window.setTimeout(() => setNoticeIndex(null), SQUAD_TIER_NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [noticeIndex])
  const toggle = (i: number) => setNoticeIndex((cur) => (cur === i ? null : i))
  return { noticeIndex, toggle }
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
  const { noticeIndex, toggle } = useSquadTierNotice()
  const notice = noticeIndex === null ? null : selection?.noticeFor?.(noticeIndex)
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

        if (selection?.noticeFor?.(i)) {
          return (
            <button
              type="button"
              key={i}
              className="card-squad-tier card-squad-tier-btn card-squad-tier-btn-unavailable"
              aria-disabled="true"
              aria-expanded={noticeIndex === i}
              onClick={() => toggle(i)}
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
      {notice && (
        <div className="squad-tier-notice" role="status">
          {lang === 'en' ? notice.en : notice.ko}
        </div>
      )}
    </div>
  )
}
