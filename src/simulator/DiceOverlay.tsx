import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Side } from '../engine'
import { useT } from '../LangContext'
import { DieFace } from '../components/DieFace'

/**
 * 주사위 굴림 창: 화면 가운데에 띄운다 (사용자 2026-12-18: 굴림 대결·돌격 굴림·공격 굴림 모두).
 * 굴림은 끝까지 진행해야 하므로 닫기 버튼·Esc가 없다. 떠 있는 동안 뒤 화면은 스크롤되지 않는다.
 */
/** peek: 잠깐 걷어 판을 보여 준다 (상대가 반응을 쓴 순간). 창은 그대로 남아 있다 */
export function DiceOverlay({ children, style, fixed, peek }: { children: ReactNode; style?: CSSProperties; fixed?: boolean; peek?: boolean }) {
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
    <div className={`sim-app sim-dice-overlay${peek ? ' is-peek' : ''}`} style={style} aria-hidden={peek || undefined}>
      <div className={`sim-dice-modal ${fixed ? 'is-fixed' : ''}`} role="dialog" aria-modal="true">
        {children}
      </div>
    </div>,
    document.body,
  )
}

/**
 * 저절로 넘어가는 버튼의 게이지 (자동 대 자동): 버튼 안이 왼쪽부터 차오르고, 다 차면 onEnd.
 * delay 뒤에 차기 시작하고, 마우스를 올리면 멈춘다. 버튼에 sim-auto-btn을 같이 단다.
 */
export function AutoFill({ ms, delay = 0, onEnd }: { ms: number; delay?: number; onEnd: () => void }) {
  return <span className="sim-auto-fill" aria-hidden="true" style={{ '--auto-ms': `${ms}ms`, '--auto-delay': `${delay}ms` } as CSSProperties} onAnimationEnd={onEnd} />
}

/** 새 라운드 선공 마커 굴림 대결 (8.9.6): 승점이 같을 때 양쪽 2D6 */
export function RoundRollOff({
  roll,
  names,
  style,
  onClose,
  autoMs,
}: {
  roll: { A: [number, number]; B: [number, number]; first: Side; round: number }
  names: Record<Side, string>
  style?: CSSProperties
  onClose: () => void
  /** 자동 대 자동이면 이만큼 뒤 저절로 닫힌다 */
  autoMs?: number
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
          <button type="button" className={`btn sim-primary ${autoMs ? 'sim-auto-btn' : ''}`} onClick={onClose}>
            {autoMs && <AutoFill ms={autoMs} onEnd={onClose} />}
            {t('확인', 'OK')}
          </button>
        </>
      )}
    </DiceOverlay>
  )
}
