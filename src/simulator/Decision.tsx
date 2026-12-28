/**
 * 결정 카드: 플레이어가 무언가를 골라야 할 때마다 같은 틀을 쓴다.
 * 위: 누가(진영 색) · 무엇을 정할지, 가운데: 그 결정에 필요한 한 줄 안내, 아래: 같은 모양의 선택 버튼, 맨 아래: 보조 버튼.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Side } from '../engine'
import type { Ability, Rule } from '../types'
import { PhaseBadge } from '../components/card/PhaseBadge'
import { abilityTypeTone } from '../roster/components/AbilityChipsRow'
import { useLocalize, useT } from '../LangContext'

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
  /** 능력 버튼: 이름 왼쪽에 쓸 수 있는 단계 아이콘을 능력 타입 색(액티브 파랑·패시브 초록·반응 노랑)으로 붙인다 (로스터 빌더 칩과 같은 모양) */
  ability?: Ability
  on?: boolean
  disabled?: boolean
  title?: string
  /** touch: 손가락으로 누른 경우 (터치는 마우스 올리기가 없어서 첫 탭을 미리 보기로 쓸 때) */
  onClick: (touch: boolean) => void
  /** 마우스를 올리거나 내릴 때 (능력 사거리 미리 보기) */
  onHover?: (on: boolean) => void
  children?: ReactNode
}

/**
 * 비용 칸 글자: 전술 카드에서 나온 능력은 '무료'가 아니라 그 카드를 소모하므로 카드 이름을 쓴다
 * (자원도 내면 함께). 유닛 능력은 'N BM' 또는 '무료'.
 */
export function useCostLabel() {
  const t = useT()
  const localize = useLocalize()
  return (card: Rule | undefined, cost: number, res: string) =>
    card
      ? cost
        ? t(`${localize(card)} 소모 + ${cost} ${res}`, `Exhaust ${localize(card)} + ${cost} ${res}`)
        : t(`${localize(card)} 소모`, `Exhaust ${localize(card)}`)
      : cost
        ? `${cost} ${res}`
        : t('무료', 'Free')
}

export function Choice({ label, sub, cost, costNote, tone = 'plain', ability, on, disabled, title, onClick, onHover, children }: ChoiceProps) {
  const touch = useRef(false)
  return (
    <div
      className={`sim-choice sim-choice-${tone} ${on ? 'is-on' : ''} ${disabled ? 'is-off' : ''}`}
      // 마우스만: 터치는 손을 떼면 바로 '떠남'이 와서 미리 보기가 사라진다 (터치는 첫 탭으로 미리 본다)
      onPointerEnter={onHover ? (e) => e.pointerType === 'mouse' && onHover(true) : undefined}
      onPointerLeave={onHover ? (e) => e.pointerType === 'mouse' && onHover(false) : undefined}
    >
      <button
        type="button"
        className="sim-choice-btn"
        disabled={disabled}
        title={title}
        onPointerDown={(e) => (touch.current = e.pointerType === 'touch')}
        onClick={() => onClick(touch.current)}
      >
        <span className="sim-choice-head">
          <b>
            {ability && <PhaseBadge phase={ability.phase} tone={abilityTypeTone(ability)} />}
            {label}
          </b>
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
  action,
}: {
  side: Side | null
  who: ReactNode
  title: ReactNode
  hint?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  /** 나타날 때 화면 안으로 끌어온다 (좁은 화면에서 판 아래에 있을 때) */
  focus?: boolean
  /** 제목 줄 오른쪽 끝 단추 (예: AI 일시정지) */
  action?: ReactNode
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
        {action && <span className="sim-decision-action">{action}</span>}
      </div>
      {hint && <div className="sim-decision-hint">{hint}</div>}
      {children && <div className="sim-choices">{children}</div>}
      {footer && <div className="sim-decision-foot">{footer}</div>}
    </div>
  )
}

/**
 * 패스 버튼: 잘못 눌러 차례를 넘기지 않게 두 번 눌러야 패스한다 (사용자 2026-12-21).
 * 첫 번째 누름은 '한 번 더 눌러 패스'로 바뀌기만 하고, 3초 안에 다시 눌러야 실제로 패스한다.
 * resetKey가 바뀌면(다른 차례·단계) 처음 상태로 돌아간다.
 */
export function PassButton({ onPass, disabled, title, resetKey }: { onPass: () => void; disabled?: boolean; title?: string; resetKey?: string | number }) {
  const t = useT()
  const [armed, setArmed] = useState(false)
  useEffect(() => setArmed(false), [resetKey])
  useEffect(() => {
    if (!armed) return
    const id = window.setTimeout(() => setArmed(false), 3000)
    return () => window.clearTimeout(id)
  }, [armed])
  return (
    <button
      type="button"
      className={`btn sim-pass-btn ${armed ? 'is-armed' : ''}`}
      disabled={disabled}
      title={title}
      aria-live="polite"
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (!armed) return setArmed(true)
        setArmed(false)
        onPass()
      }}
    >
      {armed ? t('한 번 더 눌러 패스', 'Tap again to pass') : t('패스', 'Pass')}
    </button>
  )
}
