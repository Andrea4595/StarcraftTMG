import { showTopToast } from '../TopToast'
import type { Squad } from '../../types'
import { useLang } from '../../LangContext'

/**
 * 고를 수 없는 등급 칸을 누르면 화면 위쪽 알림(TopToast)으로 이유를 띄운다. 글 속 규칙서 번호는 눌러 열 수 있다.
 * 알림은 하나만: 다른 칸을 누르면 앞 알림 자리에 바꿔 띄운다
 */
export function showSquadTierNotice(lines: string[]) {
  showTopToast({ key: 'squad-tier-notice', lines })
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
              onClick={() => showSquadTierNotice(lang === 'en' ? notice.en : notice.ko)}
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
    </div>
  )
}
