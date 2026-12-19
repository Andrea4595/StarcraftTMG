import type { ReactNode } from 'react'
import { useT } from '../LangContext'
import './stepper.css'

/**
 * −  값  + 숫자 조절 버튼. 전투 계산기, 라운드·승점, 보유 모형, 무기 모형 수, 시뮬레이터 승점 조정이 함께 쓴다.
 * 세 칸이 한 테두리 안에 붙은 모양 하나로 통일하고, 크기만 size로 고른다.
 */
export function Stepper({
  value,
  onChange,
  label,
  min = 0,
  max,
  size = 'md',
  display,
  highlight = false,
  editable = false,
  empty = false,
  className,
}: {
  value: number
  onChange: (next: number) => void
  /** 화면 읽기용 이름. 버튼에는 '이름 1 줄이기/늘리기'로 붙는다 */
  label: string
  min?: number
  max?: number
  /** sm 30px · md 34px · lg 48px (엄지로 자주 누르는 라운드·승점) */
  size?: 'sm' | 'md' | 'lg'
  /** 가운데 칸에 숫자 대신 보일 내용 (예: '+1', '2 / 3') */
  display?: ReactNode
  /** 기본값에서 바뀐 값처럼 눈에 띄게 할 때 */
  highlight?: boolean
  /** 가운데 칸을 직접 입력할 수 있는 숫자 칸으로 (보유 모형처럼 큰 수를 넣을 때) */
  editable?: boolean
  /** editable일 때 아직 입력하지 않은 값이면 칸을 비워 두고 흐린 0을 보인다 */
  empty?: boolean
  className?: string
}) {
  const t = useT()
  const clamp = (n: number) => Math.max(min, max === undefined ? n : Math.min(max, n))
  return (
    <span
      className={`stepper stepper-${size} ${highlight ? 'is-set' : ''} ${className ?? ''}`}
      role="group"
      aria-label={label}
      onClick={(e) => e.stopPropagation()}
    >
      <button type="button" className="stepper-btn" disabled={value <= min} onClick={() => onChange(clamp(value - 1))} aria-label={t(`${label} 1 줄이기`, `${label} minus 1`)}>
        −
      </button>
      {editable ? (
        <input
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          className="stepper-value stepper-input"
          aria-label={label}
          value={empty ? '' : value}
          placeholder={String(min)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const n = Number(e.target.value)
            if (e.target.value !== '' && Number.isFinite(n)) onChange(clamp(Math.round(n)))
          }}
        />
      ) : (
        <span className="stepper-value" aria-live="polite">
          {display ?? value}
        </span>
      )}
      <button
        type="button"
        className="stepper-btn"
        disabled={max !== undefined && value >= max}
        onClick={() => onChange(clamp(value + 1))}
        aria-label={t(`${label} 1 늘리기`, `${label} plus 1`)}
      >
        +
      </button>
    </span>
  )
}
