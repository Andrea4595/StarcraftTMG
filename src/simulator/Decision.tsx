/**
 * 결정 카드: 플레이어가 무언가를 골라야 할 때마다 같은 틀을 쓴다.
 * 위: 누가(진영 색) · 무엇을 정할지, 가운데: 그 결정에 필요한 한 줄 안내, 아래: 같은 모양의 선택 버튼, 맨 아래: 보조 버튼.
 */
import { useEffect, useRef, type ReactNode } from 'react'
import type { Side } from '../engine'

export interface ChoiceProps {
  label: ReactNode
  /** 버튼 아래 작은 글씨 (비용, 사거리, 못 쓰는 이유 등) */
  sub?: ReactNode
  /** 능력·카드처럼 비용이 드는 선택 */
  tone?: 'plain' | 'ability' | 'mission' | 'reaction'
  on?: boolean
  disabled?: boolean
  title?: string
  onClick: () => void
  children?: ReactNode
}

export function Choice({ label, sub, tone = 'plain', on, disabled, title, onClick, children }: ChoiceProps) {
  return (
    <div className={`sim-choice sim-choice-${tone} ${on ? 'is-on' : ''} ${disabled ? 'is-off' : ''}`}>
      <button type="button" className="sim-choice-btn" disabled={disabled} title={title} onClick={onClick}>
        <b>{label}</b>
        {sub && <small>{sub}</small>}
      </button>
      {children}
    </div>
  )
}

export function DecisionCard({
  side,
  who,
  title,
  hint,
  children,
  footer,
  focus,
}: {
  side: Side | null
  who: ReactNode
  title: ReactNode
  hint?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  /** 나타날 때 화면 안으로 끌어온다 (좁은 화면에서 판 아래에 있을 때) */
  focus?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (focus && window.matchMedia('(max-width: 1099px)').matches) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [focus])
  return (
    <div ref={ref} className={`sim-decision ${side ? `sim-decision-${side}` : ''}`}>
      <div className="sim-decision-head">
        <span className="sim-decision-who">{who}</span>
        <span className="sim-decision-title">{title}</span>
      </div>
      {hint && <div className="sim-decision-hint">{hint}</div>}
      {children && <div className="sim-choices">{children}</div>}
      {footer && <div className="sim-decision-foot">{footer}</div>}
    </div>
  )
}
