import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { RaceData, Roster, Rule } from '../../types'
import { findUnit, groupedTacticalCards, sortedUnitEntries, unitEntryMineralCost } from '../rosterCalc'
import { UNIT_TYPE_COLORS } from '../unitTypeColor'

/** 게이지 버블 하나 = 같은 유닛(또는 같은 택티컬 카드) 묶음. parts는 묶음 안 항목 하나하나의 비용이고,
 *  버블 안에서 그 비율대로 세로선으로 나뉜다 */
export interface GaugeSegment {
  key: string
  name: string
  parts: number[]
  color: string
}

/** 같은 key끼리 처음 나온 자리에 묶는다 (순서는 처음 등장한 순서) */
function groupSegments(items: { key: string; name: string; value: number; color: string }[]): GaugeSegment[] {
  const groups = new Map<string, GaugeSegment>()
  for (const item of items) {
    const group = groups.get(item.key)
    if (group) group.parts.push(item.value)
    else groups.set(item.key, { key: item.key, name: item.name, parts: [item.value], color: item.color })
  }
  return [...groups.values()]
}

function segmentLabel(s: GaugeSegment): string {
  return s.parts.length > 1 ? `${s.name} x${s.parts.length}` : s.name
}

const MINERAL_COLOR = '#5b9dff'
const GAS_COLOR = '#4ade80'

/**
 * 게이지 칸 배경색: 원래 색에서 채도를 낮추고(회색 쪽으로 45%) 어둡게(60%) 만들어, 그 위에 흰 글씨가
 * 잘 읽히게 한다. 간소화 로스터 PNG에서도 같은 색이 나오도록 CSS 필터 대신 여기서 직접 계산한다.
 */
function mutedColor(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  const gray = (rgb[0] + rgb[1] + rgb[2]) / 3
  const [r, g, b] = rgb.map((c) => Math.round((gray + (c - gray) * 0.55) * 0.6))
  return `rgb(${r}, ${g}, ${b})`
}

/** 같은 유닛끼리 버블 하나로 묶고, 그 안을 로스터 항목마다 비용 비율대로 나눈다. 로스터 화면과 같은
 *  순서(타입 순)이고 색은 유닛 타입 색이다. 비용이 0인 항목(자동 소환 유닛 등)은 넣지 않는다 */
export function mineralGaugeSegments(race: RaceData, roster: Roster, localize: (rule: Rule) => string): GaugeSegment[] {
  return groupSegments(
    sortedUnitEntries(race, roster.units).flatMap((entry) => {
      const unit = findUnit(race, entry.unitId)
      if (!unit) return []
      const value = unitEntryMineralCost(unit, entry)
      if (value <= 0) return []
      return [{ key: unit.id, name: localize(unit.name), value, color: UNIT_TYPE_COLORS[unit.type] }]
    }),
  )
}

/** 같은 택티컬 카드끼리 버블 하나로 묶고 장마다 나눈다. 가스 비용이 없는 카드는 넣지 않는다 */
export function gasGaugeSegments(race: RaceData, roster: Roster, localize: (rule: Rule) => string): GaugeSegment[] {
  return groupedTacticalCards(race, roster).flatMap(({ card, count }) => {
    const value = card.gasPts ?? 0
    if (value <= 0) return []
    return [{ key: card.id, name: localize(card.name), parts: Array.from({ length: count }, () => value), color: GAS_COLOR }]
  })
}

/**
 * 예산(미네랄/가스) 게이지. 가로로 긴 막대가 예산 전체이고, 항목마다 비용만큼의 폭을 차지하는 칸이
 * 이름과 함께 채워진다. 칸이 좁아 이름이 다 안 들어가면 잘린 글자 대신 색 칸만 남기고, 칸을 누르면 그 위에
 * 말풍선으로 이름과 비용을 보여 준다 (다시 누르거나 다른 곳을 누르면 닫힌다).
 * 예산을 넘기면 막대 전체를 합계 기준으로 줄여 그리고, 예산 위치에 세로선을 긋고 빨갛게 표시한다.
 */
export function BudgetGauge({
  label,
  total,
  cap,
  segments,
  kind,
}: {
  label: string
  total: number
  cap: number
  segments: GaugeSegment[]
  kind: 'mineral' | 'gas'
}) {
  const over = total > cap
  const sum = (parts: number[]) => parts.reduce((a, b) => a + b, 0)
  const scale = Math.max(cap, total, 1)
  const color = kind === 'mineral' ? MINERAL_COLOR : GAS_COLOR

  // 이름이 칸에 다 안 들어가는 칸: 글자를 숨긴다 (visibility로 숨겨서 폭이 넓어지면 다시 잴 수 있다)
  const trackRef = useRef<HTMLDivElement>(null)
  const [cut, setCut] = useState<string[]>([])
  const layoutKey = segments.map((s) => `${s.key}:${sum(s.parts)}`).join(',') + `|${scale}`
  useLayoutEffect(() => {
    const track = trackRef.current
    if (!track) return
    const measure = () => {
      const next: string[] = []
      track.querySelectorAll<HTMLElement>('[data-segment-key]').forEach((seg) => {
        const label = seg.querySelector<HTMLElement>('.budget-gauge-segment-label')
        if (label && label.scrollWidth > label.clientWidth + 1) next.push(seg.dataset.segmentKey!)
      })
      setCut((prev) => (prev.join('\n') === next.join('\n') ? prev : next))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(track)
    return () => ro.disconnect()
  }, [layoutKey])

  // 누른 칸의 말풍선. 바깥을 누르면 닫힌다
  const [openKey, setOpenKey] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (openKey === null) return
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpenKey(null)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [openKey])

  // 말풍선 위치: 칸 가운데가 막대에서 몇 %인지. 말풍선도 그 비율만큼 왼쪽으로 당겨서 양 끝에서도 화면 밖으로 안 나간다
  let before = 0
  const centers = new Map<string, number>()
  for (const s of segments) {
    centers.set(s.key, ((before + sum(s.parts) / 2) / scale) * 100)
    before += sum(s.parts)
  }
  const open = segments.find((s) => s.key === openKey)
  const openPct = open ? Math.min(100, Math.max(0, centers.get(open.key) ?? 50)) : 0

  return (
    <div className={`budget-gauge ${over ? 'budget-gauge-over' : ''}`} style={{ '--gauge-color': color } as CSSProperties}>
      <div className="budget-gauge-head">
        <span className="budget-gauge-label">{label}</span>
        <span className="budget-gauge-value">
          {total} <span className="budget-gauge-cap">/ {cap}</span>
        </span>
      </div>
      <div className="budget-gauge-track-wrap" ref={wrapRef}>
        {open && (
          <div
            className="budget-gauge-bubble"
            role="status"
            style={{ left: `${openPct}%`, '--bubble-pct': `${openPct}%` } as CSSProperties}
          >
            <span className="budget-gauge-bubble-name">{segmentLabel(open)}</span>
            <span className="budget-gauge-bubble-cost">{sum(open.parts)}</span>
          </div>
        )}
        <div className="budget-gauge-track" ref={trackRef}>
          {segments.map((s) => {
            const label = segmentLabel(s)
            return (
              <div
                key={s.key}
                data-segment-key={s.key}
                className={`budget-gauge-segment ${cut.includes(s.key) ? 'budget-gauge-segment-cut' : ''} ${
                  openKey === s.key ? 'budget-gauge-segment-open' : ''
                }`}
                style={{ flexGrow: sum(s.parts), background: mutedColor(s.color) }}
                role="button"
                tabIndex={0}
                aria-label={`${label} · ${sum(s.parts)}`}
                onClick={() => setOpenKey((k) => (k === s.key ? null : s.key))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setOpenKey((k) => (k === s.key ? null : s.key))
                  }
                }}
              >
                {s.parts.length > 1 && s.parts.map((value, i) => <div key={i} className="budget-gauge-part" style={{ flexGrow: value }} />)}
                <span className="budget-gauge-segment-label">{label}</span>
              </div>
            )
          })}
          {/* 남은 예산만큼 비워 두는 투명 칸. 칸 사이 간격이 있어도 비율이 어긋나지 않도록 폭을 flex-grow 비율로 나눈다 */}
          {scale > total && <div className="budget-gauge-rest" style={{ flexGrow: scale - total }} />}
          {over && <div className="budget-gauge-cap-line" style={{ left: `${(cap / scale) * 100}%` }} />}
        </div>
      </div>
    </div>
  )
}
