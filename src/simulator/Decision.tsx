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
  /** 비용 칸 (오른쪽 위): '1 PE', '무료' 등 */
  cost?: ReactNode
  /** 비용이 바뀐 까닭 (할인 등) */
  costNote?: ReactNode
  /** 능력·카드처럼 비용이 드는 선택 */
  tone?: 'plain' | 'ability' | 'mission' | 'reaction'
  on?: boolean
  disabled?: boolean
  title?: string
  onClick: () => void
  /** 마우스를 올리거나 내릴 때 (능력 사거리 미리 보기) */
  onHover?: (on: boolean) => void
  children?: ReactNode
}

export function Choice({ label, sub, cost, costNote, tone = 'plain', on, disabled, title, onClick, onHover, children }: ChoiceProps) {
  return (
    <div
      className={`sim-choice sim-choice-${tone} ${on ? 'is-on' : ''} ${disabled ? 'is-off' : ''}`}
      onMouseEnter={onHover ? () => onHover(true) : undefined}
      onMouseLeave={onHover ? () => onHover(false) : undefined}
    >
      <button type="button" className="sim-choice-btn" disabled={disabled} title={title} onClick={onClick}>
        <span className="sim-choice-head">
          <b>{label}</b>
          {cost && <span className="sim-choice-cost">{cost}</span>}
        </span>
        {sub && <small>{sub}</small>}
        {costNote && <small className="sim-choice-costnote">{costNote}</small>}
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
  // 새로 뜬 결정(제목이 바뀐 때 포함)은 한 번 반짝여서 눈에 띄게 한다
  const key = typeof title === 'string' ? title : ''
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const el = ref.current
    if (!el) return
    el.classList.remove('sim-flash')
    void el.offsetWidth
    el.classList.add('sim-flash')
  }, [key])
  return (
    <div ref={ref} className={`sim-decision sim-flash ${side ? `sim-decision-${side}` : ''}`}>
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
