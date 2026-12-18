import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Ability, WeaponProfile } from '../../types'
import { useT } from '../../LangContext'
import { RuleAbilityBlock } from '../../components/card/RuleAbilityBlock'
import { WeaponTable } from '../../components/card/WeaponTable'
import { anyModalOpen } from '../../components/Modal'
import type { WeaponSummaryEntry } from './AbilityChipsRow'

/** 마우스로 칩 위에 머무를 수 있는 기기인지 (아니면 터치: 눌러서 설명창을 연다) */
export const canHover = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches

/** 설명창에 띄울 내용: 능력 하나, 또는 '사격'/'근접 공격' 종합 칩의 무기 목록 */
export type ChipPreviewContent =
  | {
      kind: 'ability'
      ability: Ability
      forLabel?: string
      /** 업그레이드에서 나온 능력이면 지금 켜져 있는지와 비용 */
      upgrade?: { active: boolean; cost: number | undefined; onToggle?: () => void }
    }
  | {
      kind: 'weapons'
      entries: (WeaponSummaryEntry & { upgrade?: { active: boolean; cost: number | undefined; onToggle?: () => void } })[]
    }

/**
 * 능력 칩 설명창. 마우스는 칩 아래, 터치는 엄지에 가리지 않게 칩 위에 (자리가 없으면 반대쪽) 떠서 능력 설명을 보여주고, 창을 누르면 지금처럼
 * 상세 모달을 연다. 마우스: 칩에 올리면 뜨고 벗어나면 닫힌다. 터치: 칩을 누르면 뜨고, 바깥을 누르거나
 * 화면을 움직이면 닫힌다. 업그레이드라면 창 안의 PTS 버튼으로 바로 적용/해제한다 (무기 표의 각 줄도).
 */
export function AbilityChipPreview({
  content,
  anchor,
  hover,
  resourceLabel,
  onOpenDetail,
  onClose,
  onPointerEnter,
  onPointerLeave,
}: {
  content: ChipPreviewContent
  anchor: DOMRect
  /** 마우스로 띄운 창이면 true (안내 문구와 PTS 버튼 동작이 달라진다) */
  hover: boolean
  resourceLabel: string
  onOpenDetail: () => void
  onClose: () => void
  onPointerEnter?: () => void
  onPointerLeave?: (e: ReactPointerEvent) => void
}) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden', left: 0, top: 0 })

  // 크기를 재고 그리기 전에 자리를 잡는다: 아래에 자리가 없으면 칩 위로
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const vw = window.innerWidth
    const vh = window.innerHeight
    const w = el.offsetWidth
    const h = el.offsetHeight
    const left = Math.max(8, Math.min(anchor.left, vw - w - 8))
    const below = anchor.bottom + 6
    const above = anchor.top - 6 - h
    // 터치는 엄지에 가리지 않게 칩 위가 먼저, 마우스는 칩 아래가 먼저. 먼저 고른 쪽에 자리가 없으면 반대쪽
    const fitsBelow = below + h <= vh - 8
    const fitsAbove = above >= 8
    const top = hover
      ? fitsBelow || !fitsAbove ? below : above
      : fitsAbove || !fitsBelow ? Math.max(8, above) : below
    setPos({ left, top })
  }, [anchor, content, hover])

  // 맨 위 모달이 없을 때만 Esc로 닫는다 (모달이 떠 있으면 Esc는 모달 몫)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !anyModalOpen()) onClose()
    }
    // 화면이 움직이면 칩과 어긋나므로 닫는다 (설명창 안의 스크롤은 제외)
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && ref.current?.contains(e.target)) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  const upgrade = content.kind === 'ability' ? content.upgrade : undefined
  const hint = hover
    ? upgrade?.onToggle
      ? t('칩 클릭: 적용/해제 · 이 창 클릭: 자세히', 'Click chip: add/remove · Click here: details')
      : content.kind === 'weapons' && content.entries.some((e) => e.upgrade?.onToggle)
        ? t('PTS: 적용/해제 · 이 창 클릭: 자세히', 'PTS: add/remove · Click here: details')
        : t('클릭하면 자세히', 'Click for details')
    : t('눌러서 자세히 ›', 'Tap for details ›')

  return createPortal(
    <div
      ref={ref}
      className={`ability-preview ${hover ? 'ability-preview-hover' : 'ability-preview-touch'}`}
      style={pos}
      role="dialog"
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onClick={(e) => {
        // 포탈이어도 React 이벤트는 칩 줄의 부모(카드 타일 등)로 올라가므로 여기서 끊는다
        e.stopPropagation()
        // PTS 버튼은 상세 모달을 열지 않고 적용/해제만 한다
        if ((e.target as Element).closest('.card-pts-toggle')) return
        onOpenDetail()
      }}
    >
      <div className="ability-preview-content game-card game-card-flat">
        {content.kind === 'weapons' ? (
          <WeaponTable
            rows={content.entries.map((entry) => ({
              weapon: entry.ability as WeaponProfile,
              for: entry.forLabel,
              ptsLabel: entry.upgrade?.cost !== undefined ? String(entry.upgrade.cost) : undefined,
              interactive: entry.upgrade?.onToggle
                ? { active: entry.upgrade.active, onToggle: entry.upgrade.onToggle }
                : undefined,
              sealed: !entry.upgrade?.onToggle && entry.tone === 'inactive',
            }))}
          />
        ) : content.ability.kind === 'rule' ? (
          <RuleAbilityBlock
            ability={content.ability}
            resourceLabel={resourceLabel}
            forWeapon={content.forLabel}
            ptsLabel={upgrade?.cost !== undefined ? String(upgrade.cost) : undefined}
            interactive={upgrade?.onToggle ? { active: upgrade.active, onToggle: upgrade.onToggle } : undefined}
          />
        ) : (
          <WeaponTable
            rows={[
              {
                weapon: content.ability,
                for: content.forLabel,
                ptsLabel: upgrade?.cost !== undefined ? String(upgrade.cost) : undefined,
                interactive: upgrade?.onToggle ? { active: upgrade.active, onToggle: upgrade.onToggle } : undefined,
                sealed: upgrade && !upgrade.onToggle ? !upgrade.active : undefined,
              },
            ]}
          />
        )}
      </div>
      <div className="ability-preview-hint">{hint}</div>
    </div>,
    document.body,
  )
}
