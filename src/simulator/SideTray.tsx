import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { alive, type CardState, type Game, type Side } from '../engine'
import { useLocalize, useT } from '../LangContext'
import { PhaseBadge } from '../components/card/PhaseBadge'
import { AbilitiesSection } from '../components/card/AbilitiesSection'
import { abilityTypeTone } from '../roster/components/AbilityChipsRow'
import '../roster/gameReference.css'
import { supplyMarks } from './SupplyBar'

/**
 * 전장 밖 한 줄 (사용자 2026-12-22): 한 플레이어의 예비 병력과 전술·진영 카드.
 * 상대 줄은 지도 위, 내 줄은 지도 아래 (판에서 앉은 쪽). 예비 유닛은 누르면 판에서 누른 것과 같다 (고르기 또는 정보).
 * 카드는 준비된 카드는 앞면, 소모한 카드는 뒷면. 마우스를 올리면(터치는 누르면) 카드 내용이 뜬다
 */
export function SideTray({
  game,
  side,
  name,
  color,
  res,
  selected,
  onTapUnit,
  pickable,
}: {
  game: Game
  side: Side
  name: string
  color: string
  /** 자원 약자 (CP·BM·PE) */
  res: string
  /** 지금 고르거나 정보를 보는 유닛 */
  selected: (string | null | undefined)[]
  onTapUnit: (uid: string) => void
  /** 지금 활성화할 수 있는 유닛 (테두리로 강조) */
  pickable: string[]
}) {
  const t = useT()
  const localize = useLocalize()
  const reserve = game.units.filter((u) => u.side === side && !u.onField && alive(u))
  const cards = game.cards?.[side] ?? []
  const ready = cards.filter((c) => c.ready).reduce((n, c) => n + c.card.resource, 0)
  const total = cards.reduce((n, c) => n + c.card.resource, 0)
  // 전개 현황 (사용자 2026-12-27): 이동 단계에 예비대가 남아 있으면 예비 유닛 바로 앞에 인구수 / 보급품 한도.
  // 지금 고른 예비 유닛의 인구수는 +로 붙이고, 한도를 넘으면 빨갛게
  const nextUid = reserve.find((u) => selected.includes(u.uid))?.uid ?? null
  const supply = game.phase === 'movement' && reserve.length > 0 ? supplyMarks(game, side, nextUid) : null
  const limitText = supply ? (supply.limit === Infinity ? '∞' : String(supply.limit)) : ''
  const over = !!supply && supply.used + supply.adding > supply.limit
  return (
    <div className={`sim-tray sim-tray-${side}`} style={{ '--side-color': color } as CSSProperties} aria-label={name}>
      <span className="sim-tray-who">
        <span className="sim-side-dot" style={{ background: color }} />
        <b style={{ color }}>{name}</b>
      </span>
      <div className="sim-tray-group">
        <span className="sim-tray-label">{t('예비대', 'Reserves')}</span>
        {supply && (
          <span
            className={`sim-tray-supply ${over ? 'is-over' : ''}`}
            title={t('전장의 인구수 / 이번 라운드 보급품 한도', 'Supply on the field / this Round\'s Supply Limit')}
            aria-label={t(
              `인구수 ${supply.used}${supply.adding ? ` 더하기 ${supply.adding}` : ''} / 보급품 한도 ${limitText}`,
              `Supply ${supply.used}${supply.adding ? ` plus ${supply.adding}` : ''} / Supply Limit ${limitText}`,
            )}
          >
            {t('인구수', 'Supply')} <b>{supply.used}</b>
            {supply.adding > 0 && <span className="sim-tray-supply-add">+{supply.adding}</span>}/{limitText}
          </span>
        )}
        {reserve.length === 0 && <span className="sim-tray-empty">{t('없음', 'none')}</span>}
        {reserve.map((u) => (
          <button
            key={u.uid}
            type="button"
            className={`sim-tray-unit ${selected.includes(u.uid) ? 'is-on' : ''} ${pickable.includes(u.uid) ? 'is-pickable' : ''}`}
            aria-pressed={selected.includes(u.uid)}
            onClick={() => onTapUnit(u.uid)}
          >
            {localize(u.card.name)} <small>{u.models.length}</small>
          </button>
        ))}
      </div>
      {cards.length > 0 && (
        <div className="sim-tray-group">
          <span className="sim-tray-label">
            {t('카드', 'Cards')}{' '}
            <b className="sim-tray-res">
              {ready}/{total} {res}
            </b>
          </span>
          {cards.map((c) => (
            <TrayCard key={c.key} c={c} res={res} />
          ))}
        </div>
      )}
    </div>
  )
}

/** 카드 한 장: 앞면(준비) / 뒷면(소모). 마우스를 올리면 내용, 누르면 고정해서 보기 (터치) */
function TrayCard({ c, res }: { c: CardState; res: string }) {
  const t = useT()
  const localize = useLocalize()
  const ref = useRef<HTMLButtonElement>(null)
  const [hover, setHoverNow] = useState(false)
  // 카드에서 떠 있는 내용으로 마우스를 옮기는 사이(6px 틈)에 닫히지 않게 조금 늦게 닫는다
  const leaveTimer = useRef<number | undefined>(undefined)
  const setHover = (v: boolean) => {
    window.clearTimeout(leaveTimer.current)
    if (v) setHoverNow(true)
    else leaveTimer.current = window.setTimeout(() => setHoverNow(false), 150)
  }
  useEffect(() => () => window.clearTimeout(leaveTimer.current), [])
  const [pinned, setPinned] = useState(false)
  const open = hover || pinned
  // 고정해 둔 카드 내용은 다른 곳을 누르면 닫힌다
  useEffect(() => {
    if (!pinned) return
    const off = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node)) return
      // 떠 있는 카드 내용 안을 눌러 스크롤할 때는 닫지 않는다 (사용자 2026-12-24)
      if ((e.target as Element | null)?.closest?.('.sim-tray-pop')) return
      setPinned(false)
    }
    document.addEventListener('pointerdown', off)
    return () => document.removeEventListener('pointerdown', off)
  }, [pinned])
  const name = localize(c.card.name)
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={`sim-tray-card ${c.ready ? 'is-front' : 'is-back'} ${open ? 'is-open' : ''}`}
        aria-expanded={open}
        aria-label={c.ready ? name : t(`${name} (소모함)`, `${name} (exhausted)`)}
        onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(false)}
        onClick={() => setPinned((v) => !v)}
      >
        {c.ready ? (
          <>
            <span className="sim-tray-card-top">
              <span className="sim-tray-card-res">
                {Array.from({ length: c.card.resource }).map((_, i) => (
                  <span className="game-ref-resource-square" key={i} />
                ))}
              </span>
              <span className="sim-tray-card-phases">
                {c.card.cardAbilities.map((a, i) => (
                  <PhaseBadge key={i} phase={a.phase} tone={abilityTypeTone(a)} />
                ))}
              </span>
            </span>
            <span className="sim-tray-card-name">{name}</span>
          </>
        ) : (
          <span className="sim-tray-card-name">{name}</span>
        )}
      </button>
      {open && ref.current && <CardPop anchor={ref.current} c={c} res={res} onHover={setHover} />}
    </>
  )
}

function CardPop({
  anchor,
  c,
  res,
  onHover,
}: {
  anchor: HTMLElement
  c: CardState
  res: string
  onHover: (v: boolean) => void
}) {
  const t = useT()
  const localize = useLocalize()
  const r = anchor.getBoundingClientRect()
  const W = Math.min(360, window.innerWidth - 16)
  const left = Math.max(8, Math.min(r.left + r.width / 2 - W / 2, window.innerWidth - W - 8))
  // 화면 아래쪽 카드면 위로, 위쪽이면 아래로 띄운다
  const below = r.top < window.innerHeight / 2
  const style: CSSProperties = below ? { left, top: r.bottom + 6, width: W } : { left, bottom: window.innerHeight - r.top + 6, width: W }
  return createPortal(
    <div
      className="sim-app sim-tray-pop"
      style={style}
      role="tooltip"
      // 마우스로 내용 위로 옮겨 휠로 스크롤해도 닫히지 않게
      onPointerEnter={(e) => e.pointerType === 'mouse' && onHover(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && onHover(false)}
    >
      <div className="sim-tray-pop-head">
        <b>{localize(c.card.name)}</b>
        <span className={c.ready ? 'sim-good' : 'sim-tray-pop-used'}>
          {c.ready ? t(`준비 · ${c.card.resource} ${res}`, `Ready · ${c.card.resource} ${res}`) : t('소모함', 'Exhausted')}
        </span>
      </div>
      {c.card.cardAbilities.length > 0 ? (
        <div className="game-card game-card-flat game-ref-card-abilities">
          <AbilitiesSection abilities={c.card.cardAbilities} resourceLabel={res} bare />
        </div>
      ) : (
        <p className="sim-help">{t('능력 없이 자원만 주는 카드예요.', 'Gives resources only.')}</p>
      )}
    </div>,
    document.body,
  )
}
