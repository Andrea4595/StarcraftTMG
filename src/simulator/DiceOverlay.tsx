import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Side } from '../engine'
import { useT } from '../LangContext'
import { DieFace } from '../roster/components/DiceHelperModal'

/**
 * 주사위 굴림 창: 화면 가운데에 띄운다 (사용자 2026-12-18: 굴림 대결·돌격 굴림·공격 굴림 모두).
 * 굴림은 끝까지 진행해야 하므로 닫기 버튼·Esc가 없다. 떠 있는 동안 뒤 화면은 스크롤되지 않는다.
 */
export function DiceOverlay({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  useEffect(() => {
    const scrollbar = window.innerWidth - document.documentElement.clientWidth
    const prev = { o: document.body.style.overflow, p: document.body.style.paddingRight }
    document.body.style.overflow = 'hidden'
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`
    return () => {
      document.body.style.overflow = prev.o
      document.body.style.paddingRight = prev.p
    }
  }, [])
  return createPortal(
    <div className="sim-app sim-dice-overlay" style={style}>
      <div className="sim-dice-modal" role="dialog" aria-modal="true">
        {children}
      </div>
    </div>,
    document.body,
  )
}

/** 새 라운드 선공 마커 굴림 대결 (8.9.6): 승점이 같을 때 양쪽 2D6 */
export function RoundRollOff({
  roll,
  names,
  style,
  onClose,
}: {
  roll: { A: [number, number]; B: [number, number]; first: Side; round: number }
  names: Record<Side, string>
  style?: CSSProperties
  onClose: () => void
}) {
  const t = useT()
  const [rolling, setRolling] = useState(true)
  useEffect(() => {
    const h = window.setTimeout(() => setRolling(false), 800)
    return () => window.clearTimeout(h)
  }, [])
  const total = (s: Side) => roll[s][0] + roll[s][1]
  return (
    <DiceOverlay style={style}>
      <h3 className="sim-dice-modal-title">{t(`승점이 같아 굴림 대결`, 'Tied VPs: roll-off')}</h3>
      <p className="sim-help">{t('두 플레이어가 2D6을 굴려 합이 높은 쪽이 선공 마커를 가져가요. (8.9.6)', 'Both roll 2D6; the higher total takes the First Player Marker. (8.9.6)')}</p>
      <div className="sim-rolloff">
        {(['A', 'B'] as Side[]).map((s) => (
          <div key={s} className={`sim-rolloff-side ${!rolling && roll.first === s ? 'is-winner' : ''}`}>
            <span className="sim-rolloff-dice">
              {[0, 1].map((i) => (
                <span key={i} className={`sim-die-big sim-die-${s} ${rolling ? 'is-rolling' : ''}`}>
                  {rolling ? <span>?</span> : <DieFace value={roll[s][i]} />}
                </span>
              ))}
            </span>
            <b>
              {names[s]}
              {!rolling ? ` ${total(s)}` : ''}
            </b>
          </div>
        ))}
      </div>
      {!rolling && (
        <>
          <p>{t(`${roll.round}라운드 선공 마커: ${names[roll.first]}`, `Round ${roll.round} First Player: ${names[roll.first]}`)}</p>
          <button type="button" className="btn sim-primary" onClick={onClose}>
            {t('확인', 'OK')}
          </button>
        </>
      )}
    </DiceOverlay>
  )
}
