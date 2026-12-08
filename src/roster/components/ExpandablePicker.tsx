import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'

/**
 * 평소엔 현재 값 칩 하나만 보이는 알약 버튼이다가, 누르면 나머지 선택지 칩들이 폭이 늘어나며 좌우에 나타나고
 * (주변 요소는 밀려난다), 하나를 고르면 나머지가 다시 접히며 값이 지정되는 선택기.
 *
 * 모든 칩을 항상 한 상자 안에 그려두고, 접힌 칩은 max-width/좌우 여백/투명도를 0으로 줄여 숨긴다.
 */

export interface PickerOption<T extends string | number> {
  value: T
  label: ReactNode
  /** 칩별 스타일. 예: 종족마다 --chip-color 지정 */
  style?: CSSProperties
}

/** 선택지 맨 오른쪽에 붙는 "직접 입력" 칸 */
export interface PickerCustomSlot {
  /** 현재 값이 선택지에 없는 직접 입력 값인지 */
  active: boolean
  /** 직접 입력 값일 때 칩에 보여줄 내용 */
  label: ReactNode
  ariaLabel: string
  icon: ReactNode
  /** 직접 입력 칸을 눌렀을 때 그 자리에 그릴 편집기. 편집을 마치면 done()을 호출한다 */
  renderEditor: (done: () => void) => ReactNode
}

export function ExpandablePicker<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  placeholder,
  custom,
  leading,
  autoOpen,
  onPicked,
  className,
  style,
}: {
  options: PickerOption<T>[]
  value: T | null | undefined
  onChange: (value: T) => void
  ariaLabel: string
  /** 아직 값이 없을 때 접힌 버튼에 보여줄 내용 */
  placeholder?: ReactNode
  custom?: PickerCustomSlot
  /** 상자 맨 왼쪽의 레이블 칸(아이콘 등). 접혔을 때도 펼쳤을 때도 한 번만 보인다 */
  leading?: ReactNode
  /** true가 되면(처음 그려질 때 포함) 스스로 펼친다. 처음 쓰는 사람에게 다음에 고를 것을 보여줄 때 쓴다 */
  autoOpen?: boolean
  /** 사용자가 무언가를 골랐을 때(이미 선택된 값을 다시 골라도, 직접 입력을 마쳐도) 불린다 */
  onPicked?: () => void
  className?: string
  style?: CSSProperties
}) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  const hasSelection = options.some((o) => o.value === value) || Boolean(custom?.active)

  const close = () => {
    setOpen(false)
    setEditing(false)
  }

  // 접힌 상태를 한 번 그린 다음 프레임에 펼쳐야 펼쳐지는 애니메이션이 보인다
  useEffect(() => {
    if (!autoOpen) return
    const id = requestAnimationFrame(() => setOpen(true))
    return () => cancelAnimationFrame(id)
  }, [autoOpen])

  // 바깥을 누르거나 Esc를 누르면 값 변경 없이 접는다
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  /** 칩 공통 속성. 접혀서 숨은 칩은 포커스/보조기기에서도 빠진다 */
  const chipProps = (visible: boolean, active: boolean) => ({
    type: 'button' as const,
    tabIndex: visible ? 0 : -1,
    'aria-hidden': visible ? undefined : true,
    'aria-expanded': open ? undefined : false,
    'aria-pressed': open ? active : undefined,
    // 직접 입력 중에 다른 칩을 눌러도 입력칸 blur로 먼저 접히지 않게 포커스 이동을 막는다
    onMouseDown: (e: MouseEvent) => e.preventDefault(),
  })

  return (
    <div
      ref={rootRef}
      className={`xp ${open ? 'xp-open' : ''} ${leading ? 'xp-has-leading' : ''} ${className ?? ''}`}
      style={style}
      role="group"
      aria-label={ariaLabel}
    >
      {leading && (
        // 레이블 칸을 눌러도 펼쳐지게 한다 (키보드 사용자는 옆의 칩 버튼으로 연다)
        <span className="xp-leading" onClick={() => !open && setOpen(true)}>
          {leading}
        </span>
      )}
      {!hasSelection && (
        <button
          {...chipProps(!open, false)}
          className={`xp-chip xp-chip-placeholder ${open ? 'xp-chip-hidden' : ''}`}
          onClick={() => setOpen(true)}
        >
          {placeholder}
        </button>
      )}

      {options.map((o) => {
        const active = o.value === value
        const visible = open || active
        return (
          <button
            key={String(o.value)}
            {...chipProps(visible, active)}
            className={`xp-chip ${active ? 'xp-chip-active' : ''} ${visible ? '' : 'xp-chip-hidden'}`}
            style={o.style}
            onClick={() => {
              if (!open) {
                setOpen(true)
                return
              }
              if (!active) onChange(o.value)
              close()
              onPicked?.()
            }}
          >
            {o.label}
          </button>
        )
      })}

      {custom &&
        (editing ? (
          <span className="xp-chip xp-chip-active xp-chip-editor">{custom.renderEditor(() => {
            close()
            onPicked?.()
          })}</span>
        ) : (
          <button
            {...chipProps(open || custom.active, custom.active)}
            className={`xp-chip xp-chip-custom ${custom.active ? 'xp-chip-active' : ''} ${open || custom.active ? '' : 'xp-chip-hidden'}`}
            aria-label={open ? custom.ariaLabel : undefined}
            title={open ? custom.ariaLabel : undefined}
            onClick={() => (open ? setEditing(true) : setOpen(true))}
          >
            {custom.active && custom.label}
            {custom.icon}
          </button>
        ))}
    </div>
  )
}
