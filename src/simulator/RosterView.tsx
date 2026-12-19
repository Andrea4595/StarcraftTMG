import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PhaseBadge } from '../components/card/PhaseBadge'
import { abilityTypeTone } from '../roster/components/AbilityChipsRow'
import type { Game, Side } from '../engine'
import type { RaceData, Roster, RosterUnitEntry } from '../types'
import { useLocalize, useT } from '../LangContext'
import { Modal } from '../components/Modal'
import { CardButtonGrid, ResourceSummary, SupplySummary, UnitButtonGrid, unitGameStatus, type StatusJumpTarget } from '../roster/components/GameStatusPanel'
import { UnitCardView } from '../components/card/UnitCardView'
import { AbilitiesSection } from '../components/card/AbilitiesSection'
import { findUnit, referenceCardSlots, sortedUnitEntries, unitActiveAbilities } from '../roster/rosterCalc'
import { RACE_THEME_COLORS } from '../roster/raceThemeColor'
import { useMediaQuery } from '../roster/useMediaQuery'
import { RACE_DATA } from './races'
import type { SetupState } from './SetupScreen'
import '../roster/gameReference.css'

const tierOf = (squad: { modelMin: number; modelMax: number }[], n: number) => squad.findIndex((q) => n >= q.modelMin && n <= q.modelMax)

/**
 * 시뮬레이터 게임 상태를 로스터 앱 '게임 모드' 화면에 쓰는 로스터 모양으로 옮긴다:
 * 전장의 유닛은 전개(지금 분대 칸), 예비 병력은 대기(모형을 잃었으면 줄어든 칸), 모형이 없으면 파괴. 소모한 카드는 소모.
 */
function simRoster(g: Game, setup: SetupState, side: Side): { race: RaceData; roster: Roster; uidOf: Record<string, string> } | null {
  const race = RACE_DATA.find((r) => r.id === setup.races[side])
  if (!race) return null
  const imp = setup.rosters?.[side]
  const mine = setup.units.filter((u) => u.side === side)
  const base: Roster = imp?.roster ?? {
    id: `sim-${side}`,
    name: g.config.players[side].name,
    raceId: race.id,
    factionCardId: null,
    mineralCap: 0,
    tacticalCardIds: [],
    units: mine.map((u, i) => ({ id: `e${i}`, unitId: u.card.id, squadTierIndex: Math.max(0, tierOf(u.card.squad, u.models)), upgradeIndexes: [] })),
  }
  const entryIds = imp?.entryIds ?? mine.map((_, i) => `e${i}`)
  // 게임의 유닛 id는 같은 쪽 같은 카드가 몇 번째인지로 붙는다 (newGame)
  const count: Record<string, number> = {}
  const uids = setup.units.map((u) => {
    const key = `${u.side}-${u.card.id}`
    count[key] = (count[key] ?? 0) + 1
    return count[key] > 1 ? `${key}-${count[key]}` : key
  })
  const mineUids = setup.units.flatMap((u, i) => (u.side === side ? [uids[i]] : []))
  const uidOf: Record<string, string> = {}
  const units: RosterUnitEntry[] = base.units.map((e) => {
    const clean: RosterUnitEntry = { id: e.id, unitId: e.unitId, squadTierIndex: e.squadTierIndex, upgradeIndexes: e.upgradeIndexes, upgradeCounts: e.upgradeCounts, summonedBy: e.summonedBy }
    const i = entryIds.indexOf(e.id)
    const unit = i >= 0 ? g.units.find((u) => u.uid === mineUids[i]) : undefined
    if (!unit) return clean
    uidOf[e.id] = unit.uid
    const n = unit.models.length
    if (n === 0) return { ...clean, dead: true }
    const ti = tierOf(unit.card.squad, n)
    if (unit.onField) return { ...clean, spawnedTierIndex: ti }
    return ti >= 0 && ti !== e.squadTierIndex ? { ...clean, reserveTierIndex: ti } : clean
  })
  const roster: Roster = { ...base, units, consumedCardKeys: [] }
  // 같은 카드가 여러 장이면 몇 번째 장끼리 맞춘다
  const seen: Record<string, number> = {}
  for (const slot of referenceCardSlots(race, roster)) {
    const k = (seen[slot.card.id] = (seen[slot.card.id] ?? -1) + 1)
    const state = (g.cards?.[side] ?? []).filter((c) => c.card.id === slot.card.id)[k]
    if (state && !state.ready) roster.consumedCardKeys!.push(slot.key)
  }
  return { race, roster, uidOf }
}

/** 로스터 칸에서 바로 고르기: 고를 수 있는 유닛 칸은 강조하고, 누르면 열지 않고 고른다 */
export interface RosterPick {
  uids: string[]
  onPick: (uid: string) => void
}

function Pane({ race, roster, color, uidOf, pick }: { race: RaceData; roster: Roster; color: string; uidOf?: Record<string, string>; pick?: RosterPick }) {
  const t = useT()
  const localize = useLocalize()
  const [opened, setOpened] = useState<StatusJumpTarget | null>(null)
  const unitsRef = useRef<HTMLElement>(null)
  // 격자는 로스터 앱 컴포넌트라 칸마다 class를 줄 수 없다: 같은 순서로 세어 고를 수 있는 칸에 표시한다
  const order = sortedUnitEntries(race, roster.units).filter((e) => unitGameStatus(race, e))
  const pickable = order.map((e) => !!pick && !!uidOf?.[e.id] && pick.uids.includes(uidOf[e.id]))
  const key = pickable.map(Number).join('')
  useEffect(() => {
    const btns = unitsRef.current?.querySelectorAll('.game-ref-grid-btn')
    btns?.forEach((b, i) => b.classList.toggle('sim-pickable', !!pickable[i]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  // 고른 업그레이드의 능력마다 단계 아이콘 (발동형 파랑·지속형 초록·반응형 노랑): 이름 옆 칸을 만들어 거기에 그린다
  const [slots, setSlots] = useState<HTMLElement[]>([])
  const upKey = order.map((e) => e.upgradeIndexes.join('.')).join('|')
  useEffect(() => {
    const btns = Array.from(unitsRef.current?.querySelectorAll<HTMLElement>('.game-ref-grid-btn') ?? [])
    setSlots(
      btns.map((b) => {
        const name = b.querySelector('.game-ref-grid-btn-name') ?? b
        let el = name.querySelector<HTMLElement>(':scope > .sim-up-icons')
        if (!el) {
          el = document.createElement('span')
          el.className = 'sim-up-icons'
          name.appendChild(el)
        }
        return el
      }),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upKey, order.length])
  const upIcons = order.map((e) => {
    const unit = findUnit(race, e.unitId)
    return (e.upgradeIndexes ?? []).flatMap((i) => {
      const a = unit?.upgrades[i]?.ability
      return a && a.kind === 'rule' ? [a] : []
    })
  })
  const open = (target: StatusJumpTarget) => {
    const uid = target.kind === 'unit' ? uidOf?.[target.entryId] : undefined
    if (pick && uid && pick.uids.includes(uid)) return pick.onPick(uid)
    setOpened(target)
  }
  const hasCards = referenceCardSlots(race, roster).length > 0
  const item = (() => {
    if (!opened) return null
    if (opened.kind === 'card') {
      const slot = referenceCardSlots(race, roster).find((s) => s.key === opened.key)
      if (!slot) return null
      return (
        <Modal title={localize(slot.card.name)} onClose={() => setOpened(null)}>
          <div className="game-card game-card-flat game-ref-card-abilities">
            <AbilitiesSection abilities={slot.card.cardAbilities} resourceLabel={race.resourceLabel.abbr} bare />
          </div>
        </Modal>
      )
    }
    const entry = roster.units.find((e) => e.id === opened.entryId)
    const unit = entry && findUnit(race, entry.unitId)
    if (!entry || !unit) return null
    return (
      <Modal title={localize(unit.name)} onClose={() => setOpened(null)}>
        <UnitCardView unit={unit} resourceLabel={race.resourceLabel.abbr} abilitiesOverride={unitActiveAbilities(unit, entry)} squadHighlightIndex={entry.squadTierIndex} />
      </Modal>
    )
  })()
  return (
    <div className="game-ref-page sim-roster-pane" style={{ '--pane-color': RACE_THEME_COLORS[race.id], borderTopColor: color } as CSSProperties}>
      <section className="game-ref-units" ref={unitsRef}>
        <div className="game-ref-section-title game-ref-section-title-with-action game-ref-area-header">
          <span className="game-ref-section-title-text">
            {t('유닛', 'Units')} ({roster.units.length})
          </span>
          <SupplySummary race={race} roster={roster} />
        </div>
        <UnitButtonGrid race={race} roster={roster} onOpen={open} />
        {slots.map((el, i) =>
          upIcons[i]?.length
            ? createPortal(
                upIcons[i].map((a, k) => <PhaseBadge key={k} phase={a.phase} tone={abilityTypeTone(a)} />),
                el,
                `up${i}`,
              )
            : null,
        )}
      </section>
      {hasCards && (
        <section className="game-ref-cards-area">
          <div className="game-ref-section-title game-ref-section-title-with-action game-ref-area-header">
            <span className="game-ref-section-title-text">{t('전술 카드', 'Tactical Cards')}</span>
            <span className="game-ref-area-header-right">
              <ResourceSummary race={race} roster={roster} />
            </span>
          </div>
          <CardButtonGrid race={race} roster={roster} onOpen={setOpened} />
        </section>
      )}
      {item}
    </div>
  )
}

/** 넓은 게임 화면에서 지도 옆에 늘 띄우는 한쪽 로스터 */
export function RosterSideColumn({
  game,
  setup,
  side,
  colors,
  pick,
  footer,
}: {
  game: Game
  setup: SetupState
  side: Side
  colors: Record<Side, string>
  pick?: RosterPick
  /** 열 아래쪽 고정 칸 (스크롤과 상관없이 늘 보임): 이 쪽 차례의 안내·패스 */
  footer?: ReactNode
}) {
  const t = useT()
  const r = simRoster(game, setup, side)
  if (!r) return <aside className="sim-roster-side" />
  return (
    <aside className={`sim-roster-side sim-roster-side-${side} ${footer ? 'has-footer' : ''}`} aria-label={game.config.players[side].name} style={{ '--side-color': colors[side] } as CSSProperties}>
      <div className="sim-roster-side-scroll">
        <div className="sim-roster-col-head" style={{ color: colors[side] }}>
          {game.config.players[side].name} <span>{side === 'A' ? t('청색', 'Blue') : t('적색', 'Red')}</span> · {r.roster.name}
        </div>
        <Pane race={r.race} roster={r.roster} color={colors[side]} uidOf={r.uidOf} pick={pick} />
      </div>
      {footer && <div className="sim-roster-side-foot">{footer}</div>}
    </aside>
  )
}

/** 양쪽 로스터를 로스터 앱의 게임 모드 화면처럼 본다. 넓은 화면은 나란히, 좁은 화면은 탭 */
export function RosterViewModal({
  game,
  setup,
  first,
  colors,
  onClose,
}: {
  game: Game
  setup: SetupState
  first: Side
  colors: Record<Side, string>
  onClose: () => void
}) {
  const t = useT()
  const wide = useMediaQuery('(min-width: 1000px)')
  const [tab, setTab] = useState<Side>(first)
  const sides: Side[] = wide ? ['B', 'A'] : [tab]
  return (
    <Modal
      title={t('로스터 · 게임 모드', 'Rosters · game mode')}
      onClose={onClose}
      className="sim-roster-modal"
      subHeader={
        wide ? undefined : (
          <div className="sim-app sim-in-modal sim-roster-tabs" role="tablist">
            {(['B', 'A'] as Side[]).map((s) => (
              <button key={s} type="button" role="tab" aria-selected={tab === s} className={`sim-dice-tab ${tab === s ? 'is-on' : ''}`} onClick={() => setTab(s)}>
                {game.config.players[s].name}
                <small>{s === 'A' ? t('청색', 'Blue') : t('적색', 'Red')}</small>
              </button>
            ))}
          </div>
        )
      }
    >
      <div className={`sim-app sim-in-modal sim-roster-panes ${wide ? 'is-wide' : ''}`} style={{ '--sim-A': colors.A, '--sim-B': colors.B } as CSSProperties}>
        {sides.map((s) => {
          const r = simRoster(game, setup, s)
          if (!r) return null
          return (
            <div key={s} className="sim-roster-col">
              {wide && (
                <div className="sim-roster-col-head" style={{ color: colors[s] }}>
                  {game.config.players[s].name} <span>{s === 'A' ? t('청색', 'Blue') : t('적색', 'Red')}</span> · {r.roster.name}
                </div>
              )}
              <Pane race={r.race} roster={r.roster} color={colors[s]} />
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

/** 판에서 누른 유닛의 카드 상세: 로스터에 있는 유닛이면 고른 업그레이드·분대 칸까지, 소환한 유닛은 카드 그대로 */
export function SimUnitCard({ game, setup, uid }: { game: Game; setup: SetupState; uid: string }) {
  const u = game.units.find((x) => x.uid === uid)
  if (!u) return null
  const r = simRoster(game, setup, u.side)
  const race = r?.race ?? RACE_DATA.find((x) => x.id === setup.races[u.side])
  if (!race) return null
  const entryId = r ? Object.keys(r.uidOf).find((k) => r.uidOf[k] === uid) : undefined
  const entry = entryId ? r?.roster.units.find((e) => e.id === entryId) : undefined
  const unit = findUnit(race, u.card.id) ?? u.card
  const tier = tierOf(unit.squad, u.models.length)
  return (
    <UnitCardView
      unit={unit}
      resourceLabel={race.resourceLabel.abbr}
      abilitiesOverride={entry ? unitActiveAbilities(unit, entry) : undefined}
      squadHighlightIndex={tier >= 0 ? tier : entry?.squadTierIndex}
    />
  )
}
