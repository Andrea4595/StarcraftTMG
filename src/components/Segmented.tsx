import type { CSSProperties, ReactNode } from 'react'
import './segmented.css'

export interface SegmentedOption<V> {
  value: V
  label: ReactNode
  /** 켜졌을 때 바탕색: 빨강·파랑 진영 색, 승·패·무 */
  tone?: 'red' | 'blue' | 'win' | 'loss' | 'draw'
  ariaLabel?: string
  style?: CSSProperties
}

/**
 * 여러 값 중 하나를 고르는 붙은 버튼 줄. 임무·전장, 게임 종료·기록, 로스터 목록 필터가 함께 쓴다.
 * box: 보통 크기(설정 고르기) · pill: 얇은 알약 모양(목록 거르기)
 * fill이면 줄을 가로로 꽉 채우고 버튼을 똑같이 나눈다.
 */
export function Segmented<V extends string | number | null>({
  options,
  value,
  onChange,
  label,
  variant = 'box',
  fill = false,
  className,
}: {
  options: SegmentedOption<V>[]
  /** 아직 아무것도 고르지 않았으면 null */
  value: V | null
  onChange: (value: V) => void
  label?: string
  variant?: 'box' | 'pill'
  fill?: boolean
  className?: string
}) {
  return (
    <div className={`seg seg-${variant} ${fill ? 'seg-fill' : ''} ${className ?? ''}`} role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.ariaLabel}
            className={`seg-btn ${o.tone ? `seg-tone-${o.tone}` : ''} ${on ? 'is-on' : ''}`}
            style={o.style}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
