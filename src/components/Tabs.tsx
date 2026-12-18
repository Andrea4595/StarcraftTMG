import type { ReactNode } from 'react'
import './tabs.css'

export interface TabItem<K> {
  id: K
  label: ReactNode
}

/**
 * 창 위쪽의 탭 줄. 라운드 안내, 주의 포인트, 주사위 도우미, 앱 정보가 함께 쓴다.
 * 탭 수만큼 같은 폭으로 나누고, 고른 탭은 강조색 바탕으로 보인다.
 */
export function Tabs<K extends string | number>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: TabItem<K>[]
  value: K
  onChange: (id: K) => void
  className?: string
}) {
  return (
    <div className={`tabs ${className ?? ''}`} role="tablist" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
      {tabs.map((x) => (
        <button
          type="button"
          role="tab"
          key={x.id}
          aria-selected={x.id === value}
          className={`tab ${x.id === value ? 'is-active' : ''}`}
          onClick={() => onChange(x.id)}
        >
          {x.label}
        </button>
      ))}
    </div>
  )
}
