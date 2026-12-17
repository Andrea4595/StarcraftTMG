import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { RaceData, Roster, TacticalCard, UnitCard, RosterUnitEntry } from '../types'
import { RosterExportView } from '../roster/components/RosterExportView'
import { UnitCardView } from '../components/card/UnitCardView'
import { TacticalCardView } from '../components/card/TacticalCardView'
import { findFactionCard, findUnit, groupedTacticalCards, unitActiveAbilities } from '../roster/rosterCalc'

type Peek = { card: TacticalCard; faction: boolean } | { unit: UnitCard; entry: RosterUnitEntry }

/**
 * 시작 화면의 로스터: 로스터 앱 '간소화 내보내기' 그대로. 줄에 마우스를 올리면(터치는 누르면) 그 유닛·카드를 옆에 띄운다.
 * 내보내기 화면 코드는 건드리지 않고, 몇 번째 목록의 몇 번째 줄인지로 무엇을 가리키는지 찾는다 (목록 0 = 진영·전술 카드, 1 = 유닛).
 */
export function SetupRosterSheet({ race, roster }: { race: RaceData; roster: Roster }) {
  const [peek, setPeek] = useState<{ item: Peek; rect: DOMRect; pinned: boolean } | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const itemAt = (el: Element | null): { item: Peek; li: HTMLElement } | null => {
    const li = el?.closest<HTMLElement>('.roster-export-simple-item')
    const ul = li?.parentElement
    if (!li || !ul || !boxRef.current) return null
    const lists = [...boxRef.current.querySelectorAll('.roster-export-simple-list')]
    const which = lists.indexOf(ul)
    const i = [...ul.children].indexOf(li)
    if (which === 0) {
      const faction = findFactionCard(race, roster)
      const k = faction ? i - 1 : i
      if (faction && i === 0) return { item: { card: faction, faction: true }, li }
      const g = groupedTacticalCards(race, roster)[k]
      return g ? { item: { card: g.card, faction: false }, li } : null
    }
    if (which === 1) {
      const entry = roster.units[i]
      const unit = entry && findUnit(race, entry.unitId)
      return unit ? { item: { unit, entry }, li } : null
    }
    return null
  }

  useEffect(() => {
    if (!peek?.pinned) return
    const close = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.sim-peek, .roster-export-simple-item')) setPeek(null)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [peek?.pinned])

  return (
    <div
      ref={boxRef}
      className="sim-setup-sheet"
      onMouseOver={(e) => {
        if (peek?.pinned) return
        const hit = itemAt(e.target as Element)
        if (!hit) return setPeek(null)
        const same = peek && sameItem(peek.item, hit.item)
        if (!same) setPeek({ item: hit.item, rect: hit.li.getBoundingClientRect(), pinned: false })
      }}
      onMouseLeave={() => !peek?.pinned && setPeek(null)}
      onClick={(e) => {
        // 터치: 눌러서 열고, 다시 누르거나 바깥을 누르면 닫는다
        const hit = itemAt(e.target as Element)
        if (!hit) return
        setPeek(peek?.pinned && sameItem(peek.item, hit.item) ? null : { item: hit.item, rect: hit.li.getBoundingClientRect(), pinned: true })
      }}
    >
      <RosterExportView race={race} roster={roster} mode="simple" />
      {peek && <PeekCard race={race} item={peek.item} rect={peek.rect} pinned={peek.pinned} />}
    </div>
  )
}

const sameItem = (a: Peek, b: Peek) =>
  'card' in a && 'card' in b ? a.card.id === b.card.id : 'entry' in a && 'entry' in b ? a.entry.id === b.entry.id : false

function PeekCard({ race, item, rect, pinned }: { race: RaceData; item: Peek; rect: DOMRect; pinned: boolean }) {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const w = Math.min(560, vw - 16)
  const left = vw - rect.right - 12 >= w ? rect.right + 8 : rect.left - 12 >= w ? rect.left - w - 8 : (vw - w) / 2
  const side = left !== (vw - w) / 2
  // 옆에 띄울 자리가 없으면(폰) 줄 아래에
  const top = side ? Math.max(8, Math.min(rect.top - 40, vh * 0.35)) : Math.min(rect.bottom + 6, vh * 0.45)
  const style: CSSProperties = { left, top, width: w, maxHeight: vh - top - 8 }
  // 이름이 길면 (예: 감염된 부대원 (감염된 해병)) 능력치 칸을 이름 아래 줄로 내린다
  const longName = 'unit' in item && Math.max(item.unit.name.ko.length, item.unit.name.en.length * 0.55) > 8
  return (
    <div className={`sim-peek${pinned ? ' is-pinned' : ''}${longName ? ' is-long-name' : ''}`} style={style} role="tooltip">
      {'card' in item ? (
        <TacticalCardView card={item.card} resourceLabel={race.resourceLabel} isFactionCard={item.faction} />
      ) : (
        <UnitCardView
          unit={item.unit}
          resourceLabel={race.resourceLabel.abbr}
          abilitiesOverride={unitActiveAbilities(item.unit, item.entry)}
          squadHighlightIndex={item.entry.squadTierIndex}
        />
      )}
    </div>
  )
}
