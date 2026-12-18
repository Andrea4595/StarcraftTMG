import { useCallback, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useModalLayer } from '../components/Modal'
import { useT } from '../LangContext'

export interface TourStep {
  /** 짚을 화면 부분 (CSS 선택자). 여러 개면 처음 보이는 것 */
  sel: string
  ko: string
  en: string
}

/** 처음 한 판에서 짚어 주는 화면 부분 (사용자 2026-12-18: 처음 UI 둘러보기 + 추천 버튼) */
export const GAME_TOUR: TourStep[] = [
  {
    sel: '.sim-phasebar, .sim-phase-steps',
    ko: '지금 라운드와 단계예요. 한 라운드는 이동 → 공세 → 전투 → 득점·정리 순서로 흘러가요.',
    en: 'The current round and phase. Each round goes Movement → Assault → Combat → Scoring.',
  },
  {
    sel: '.sim-board-wrap',
    ko: '전장이에요. 색칠한 구역이 각 쪽의 전개 구역이고, 판 가장자리 색이 내 쪽(청색)과 상대(적색)를 나타내요. 유닛을 누르면 고르고, 판을 눌러 놓을 자리를 정해요.',
    en: 'The battlefield. Shaded areas are each side’s deployment zone; edge colours show you (blue) and the opponent (red). Tap a unit to pick it, tap the table to choose where it goes.',
  },
  {
    sel: '.sim-roster-side.has-footer, .sim-panel',
    ko: '할 일 카드예요. 두 사람이 유닛을 하나씩 번갈아 활성화해요. 유닛을 고르고 행동을 고르세요. 할 게 없으면 패스해요.',
    en: 'What to do. Players take turns activating one unit at a time. Pick a unit, then an action. Pass when you are done.',
  },
  {
    sel: '.sim-tip-btn',
    ko: '막히면 추천을 누르세요. AI라면 무엇을 할지 판에 보여 줘요. 이 둘러보기는 설정 ⚙에서 다시 볼 수 있어요.',
    en: 'Stuck? Tap Suggest to see what the AI would do. You can replay this tour from Settings ⚙.',
  },
]

export const TOUR_KEY = 'sim.tour.done'

interface Box {
  x: number
  y: number
  w: number
  h: number
}

function findTarget(sel: string): HTMLElement | null {
  for (const s of sel.split(',')) {
    const el = document.querySelector<HTMLElement>(s.trim())
    if (el && el.getClientRects().length) return el
  }
  return null
}

/** 화면 둘러보기: 짚는 부분만 밝게 두고 말풍선으로 설명한다. Esc·건너뛰기로 닫는다 */
export function Tour({ steps, onDone }: { steps: TourStep[]; onDone: () => void }) {
  const t = useT()
  const zIndex = useModalLayer(onDone)
  const [i, setI] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  // 화면에 없는 단계(예: 추천 버튼이 아직 없을 때)는 건너뛴다
  const live = steps.filter((s) => findTarget(s.sel))
  const step = live[Math.min(i, live.length - 1)]

  const measure = useCallback(() => {
    const el = step && findTarget(step.sel)
    if (!el) return setBox(null)
    const r = el.getBoundingClientRect()
    setBox({ x: r.left, y: r.top, w: r.width, h: r.height })
  }, [step])

  useLayoutEffect(() => {
    const el = step && findTarget(step.sel)
    el?.scrollIntoView({ block: 'nearest' })
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [step, measure])

  if (!step) return null
  const last = i >= live.length - 1
  const pad = 6
  const vh = window.innerHeight
  const vw = window.innerWidth
  // 말풍선: 짚은 부분 아래에 자리가 있으면 아래, 아니면 위, 둘 다 없으면 화면 아래쪽
  const bw = Math.min(340, vw - 24)
  const below = box ? box.y + box.h + pad + 10 : vh / 2
  const fitsBelow = box ? vh - (box.y + box.h) > 190 : true
  const fitsAbove = box ? box.y > 190 : false
  const top = fitsBelow ? below : fitsAbove ? undefined : undefined
  const bottom = !fitsBelow && fitsAbove && box ? vh - box.y + pad + 10 : !fitsBelow ? 16 : undefined
  const left = box ? Math.max(12, Math.min(vw - bw - 12, box.x + box.w / 2 - bw / 2)) : (vw - bw) / 2

  return createPortal(
    <div className="sim-tour" style={{ zIndex }} role="dialog" aria-modal="true" aria-label={t('화면 둘러보기', 'Screen tour')}>
      {box ? (
        <div className="sim-tour-hole" style={{ left: box.x - pad, top: box.y - pad, width: box.w + pad * 2, height: box.h + pad * 2 }} />
      ) : (
        <div className="sim-tour-dim" />
      )}
      <div className="sim-tour-bubble" style={{ left, width: bw, top, bottom }}>
        <p>{t(step.ko, step.en)}</p>
        <div className="sim-tour-row">
          <span className="sim-tour-count">
            {Math.min(i, live.length - 1) + 1}/{live.length}
          </span>
          {!last && (
            <button type="button" className="btn" onClick={onDone}>
              {t('건너뛰기', 'Skip')}
            </button>
          )}
          <button type="button" className="btn sim-primary" onClick={() => (last ? onDone() : setI(i + 1))}>
            {last ? t('시작하기', 'Got it') : t('다음', 'Next')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
