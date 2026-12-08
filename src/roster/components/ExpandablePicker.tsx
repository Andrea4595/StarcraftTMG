import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/**
 * 평소엔 현재 값만 담은 버튼 하나로 보이다가, 누르면 현재 값 칩을 기준으로 좌우로 펼쳐져 선택지 그룹이 나타나고,
 * 하나를 고르면 고른 칩 쪽으로 다시 좁아지며 값이 지정되는 선택기.
 *
 * 펼쳐진 그룹은 레이아웃을 밀어내지 않도록 버튼 위에 겹쳐 그리는 오버레이이며,
 * clip-path(보이는 범위)와 translateX(위치)를 함께 전환해 "펼쳐짐/접힘" 애니메이션을 만든다.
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
  /** 직접 입력 값일 때 버튼에 보여줄 내용 */
  label: ReactNode
  ariaLabel: string
  icon: ReactNode
  /** 직접 입력 칸을 눌렀을 때 그 자리에 그릴 편집기. 편집을 마치면 done()을 호출한다 */
  renderEditor: (done: () => void) => ReactNode
}

type Phase = 'closed' | 'measuring' | 'opening' | 'open' | 'closing'

interface Geometry {
  left: number
  clipL: number
  clipR: number
  dx: number
}

const CUSTOM_KEY = '__custom__'
const ANIM_MS = 220
const VIEWPORT_MARGIN = 8

export function ExpandablePicker<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  placeholder,
  custom,
  className,
  style,
}: {
  options: PickerOption<T>[]
  value: T | null | undefined
  onChange: (value: T) => void
  ariaLabel: string
  /** 아직 값이 없을 때 버튼에 보여줄 내용 */
  placeholder?: ReactNode
  custom?: PickerCustomSlot
  className?: string
  style?: CSSProperties
}) {
  const [phase, setPhase] = useState<Phase>('closed')
  const [editing, setEditing] = useState(false)
  const [geo, setGeo] = useState<Geometry>({ left: 0, clipL: 0, clipR: 0, dx: 0 })
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerChipRef = useRef<HTMLSpanElement>(null)
  const closeTimer = useRef<number | undefined>(undefined)

  const selectedOption = options.find((o) => o.value === value)
  const selectedKey = selectedOption ? String(selectedOption.value) : custom?.active ? CUSTOM_KEY : null
  const isOpen = phase !== 'closed'

  const phaseRef = useRef<Phase>('closed')
  phaseRef.current = phase

  /** key 칩 쪽으로 좁아지며 닫는다. key가 없으면 메뉴 가운데로 좁아진다 */
  const close = useCallback((targetKey: string | null) => {
    if (phaseRef.current === 'closed' || phaseRef.current === 'closing') return
    const root = rootRef.current
    const menu = menuRef.current
    const trigger = triggerChipRef.current
    if (!root || !menu || !trigger) {
      setPhase('closed')
      setEditing(false)
      return
    }
    const r = root.getBoundingClientRect()
    const m = menu.getBoundingClientRect()
    const t = trigger.getBoundingClientRect()
    const chip = targetKey == null ? null : menu.querySelector<HTMLElement>(`[data-key="${CSS.escape(targetKey)}"]`)
    // 버튼 테두리+안쪽 여백만큼 칩 바깥도 남겨야 접힌 모양이 버튼과 같아진다
    const pad = t.left - r.left
    let clipL: number
    let clipR: number
    let dx: number
    if (chip) {
      const c = chip.getBoundingClientRect()
      clipL = c.left - m.left - pad
      clipR = m.right - c.right - pad
      dx = t.left - c.left
    } else {
      clipL = (m.width - r.width) / 2
      clipR = clipL
      dx = r.left + r.width / 2 - (m.left + m.width / 2)
    }
    phaseRef.current = 'closing'
    setGeo((g) => ({ ...g, clipL: Math.max(0, clipL), clipR: Math.max(0, clipR), dx }))
    setPhase('closing')
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => {
      setPhase('closed')
      setEditing(false)
    }, ANIM_MS)
  }, [])

  // 펼치기 전에 한 번 그려 크기를 잰 뒤, 현재 값 칩이 버튼의 칩 위치와 겹치도록 메뉴 위치를 정하고
  // 버튼 영역만 보이게 잘라낸 상태에서 시작해 전체로 펼친다
  useLayoutEffect(() => {
    if (phase !== 'measuring') return
    const root = rootRef.current
    const menu = menuRef.current
    const trigger = triggerChipRef.current
    if (!root || !menu || !trigger) return
    const r = root.getBoundingClientRect()
    const m = menu.getBoundingClientRect()
    const anchor =
      selectedKey == null ? null : menu.querySelector<HTMLElement>(`[data-key="${CSS.escape(selectedKey)}"]`)
    let left = anchor ? trigger.getBoundingClientRect().left - anchor.getBoundingClientRect().left : (r.width - m.width) / 2
    // 화면 밖으로 나가지 않게 밀어 넣는다
    const minLeft = VIEWPORT_MARGIN - r.left
    const maxLeft = window.innerWidth - VIEWPORT_MARGIN - m.width - r.left
    left = Math.min(Math.max(left, minLeft), Math.max(minLeft, maxLeft))
    const clipL = Math.max(0, -left)
    const clipR = Math.max(0, m.width - clipL - r.width)
    setGeo({ left, clipL, clipR, dx: 0 })
    setPhase('opening')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase])

  useEffect(() => {
    if (phase !== 'opening') return
    // 잘린 상태가 한 번 그려진 뒤에 전체로 펼쳐야 전환 애니메이션이 일어난다
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setPhase('open')))
    return () => cancelAnimationFrame(id)
  }, [phase])

  // 편집기로 바뀌어 메뉴 폭이 달라지면 화면 밖으로 나가지 않게 다시 밀어 넣는다
  useLayoutEffect(() => {
    if (phase !== 'open') return
    const root = rootRef.current
    const menu = menuRef.current
    if (!root || !menu) return
    const r = root.getBoundingClientRect()
    const m = menu.getBoundingClientRect()
    const overflow = m.right - (window.innerWidth - VIEWPORT_MARGIN)
    if (overflow > 0) setGeo((g) => ({ ...g, left: Math.max(VIEWPORT_MARGIN - r.left, g.left - overflow) }))
  }, [phase, editing])

  // 바깥을 누르거나 Esc를 누르면 값 변경 없이 닫는다
  useEffect(() => {
    if (phase !== 'open' && phase !== 'opening') return
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close(selectedKey)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(selectedKey)
    }
    const onResize = () => close(selectedKey)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onResize)
    }
  }, [phase, selectedKey, close])

  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  const select = (option: PickerOption<T>) => {
    if (phase !== 'open') return
    if (option.value !== value) onChange(option.value)
    close(String(option.value))
  }

  const triggerContent = selectedOption ? (
    <span className="xp-chip xp-chip-active" style={selectedOption.style} ref={triggerChipRef}>
      {selectedOption.label}
    </span>
  ) : custom?.active ? (
    <span className="xp-chip xp-chip-active" ref={triggerChipRef}>
      {custom.label}
      {custom.icon}
    </span>
  ) : (
    <span className="xp-chip xp-chip-placeholder" ref={triggerChipRef}>
      {placeholder}
    </span>
  )

  const menuStyle = {
    left: geo.left,
    '--xp-clip-l': `${phase === 'open' ? 0 : geo.clipL}px`,
    '--xp-clip-r': `${phase === 'open' ? 0 : geo.clipR}px`,
    '--xp-dx': `${phase === 'closing' ? geo.dx : 0}px`,
  } as CSSProperties

  return (
    <div className={`xp ${className ?? ''}`} style={style} ref={rootRef}>
      <button
        type="button"
        className="xp-box xp-trigger"
        aria-haspopup="true"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        style={isOpen ? { visibility: 'hidden' } : undefined}
        onClick={() => {
          window.clearTimeout(closeTimer.current)
          setEditing(false)
          setPhase('measuring')
        }}
      >
        {triggerContent}
      </button>

      {isOpen && (
        <div
          ref={menuRef}
          className={`xp-box xp-menu xp-menu-${phase}`}
          style={menuStyle}
          role="group"
          aria-label={ariaLabel}
        >
          {options.map((o) => {
            const active = String(o.value) === selectedKey
            return (
              <button
                key={String(o.value)}
                type="button"
                data-key={String(o.value)}
                className={`xp-chip ${active ? 'xp-chip-active' : ''}`}
                style={o.style}
                aria-pressed={active}
                tabIndex={phase === 'open' ? 0 : -1}
                // 직접 입력 중에 다른 칩을 눌러도 입력칸 blur로 메뉴가 먼저 닫히지 않게 포커스 이동을 막는다
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(o)}
              >
                {o.label}
              </button>
            )
          })}
          {custom &&
            (editing ? (
              <span className="xp-chip xp-chip-active xp-chip-editor" data-key={CUSTOM_KEY}>
                {custom.renderEditor(() => close(CUSTOM_KEY))}
              </span>
            ) : (
              <button
                type="button"
                data-key={CUSTOM_KEY}
                className={`xp-chip xp-chip-custom ${custom.active ? 'xp-chip-active' : ''}`}
                aria-pressed={custom.active}
                aria-label={custom.ariaLabel}
                title={custom.ariaLabel}
                tabIndex={phase === 'open' ? 0 : -1}
                onClick={() => phase === 'open' && setEditing(true)}
              >
                {custom.active && custom.label}
                {custom.icon}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}
