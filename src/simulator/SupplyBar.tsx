/**
 * 전개 현황 (사용자 2026-12-18): 게임 화면 로스터의 인구수 네모처럼 ■ 전장 · □ 예비 병력을 한 줄에 보이고,
 * 이번 라운드 보급품 한도를 넘는 칸은 회색으로 둔다. 지금 전개하려는 유닛의 칸은 깜빡인다.
 */
import type { Game, Side, Unit } from '../engine'
import { alive, currentSupply, supplyLimit } from '../engine'
import { freeSupply } from '../engine/abilities'
import { useLocalize, useT } from '../LangContext'

const supplyOf = (u: Unit) => (freeSupply(u) ? 0 : currentSupply(u))

type Mark = { kind: 'field' | 'next' | 'reserve'; over: boolean; uid: string }

export function supplyMarks(game: Game, side: Side, nextUid?: string | null) {
  const mine = game.units.filter((u) => u.side === side && alive(u))
  const field = mine.filter((u) => u.onField)
  const next = mine.filter((u) => !u.onField && u.uid === nextUid)
  const reserve = mine.filter((u) => !u.onField && u.uid !== nextUid)
  const limit = supplyLimit(game)
  const marks: Mark[] = []
  const push = (units: Unit[], kind: Mark['kind']) => {
    for (const u of units) for (let i = 0; i < supplyOf(u); i++) marks.push({ kind, over: marks.length >= limit, uid: u.uid })
  }
  push(field, 'field')
  push(next, 'next')
  push(reserve, 'reserve')
  const used = field.reduce((n, u) => n + supplyOf(u), 0)
  const adding = next.reduce((n, u) => n + supplyOf(u), 0)
  return { marks, used, adding, limit, hasReserve: next.length + reserve.length > 0 }
}

/** 예비 병력이 남아 있을 때만 보인다. nextUid = 지금 고른(전개하려는) 예비 유닛 */
export function SupplyBar({ game, side, nextUid }: { game: Game; side: Side; nextUid?: string | null }) {
  const t = useT()
  const localize = useLocalize()
  const { marks, used, adding, limit, hasReserve } = supplyMarks(game, side, nextUid)
  if (!hasReserve) return null
  const names = new Map(game.units.map((u) => [u.uid, localize(u.card.name)]))
  const groups: Mark[][] = []
  for (let i = 0; i < marks.length; i += 5) groups.push(marks.slice(i, i + 5))
  const lim = limit === Infinity ? '∞' : String(limit)
  return (
    <div
      className={`sim-supply-bar sim-supply-bar-${side}`}
      role="img"
      aria-label={t(`인구수: 전장 ${used} / 보급품 한도 ${lim}`, `Supply: ${used} on the field / limit ${lim}`)}
    >
      <span className="sim-supply-bar-label">{t('인구수', 'Supply')}</span>
      <span className="sim-supply-bar-marks">
        {groups.map((g, gi) => (
          <span className="sim-supply-bar-group" key={gi}>
            {g.map((m, i) => (
              <span
                key={i}
                className={`sim-supply-sq is-${m.kind}${m.over ? ' is-over' : ''}`}
                title={names.get(m.uid)}
              />
            ))}
          </span>
        ))}
      </span>
      <span className="sim-supply-bar-num">
        <b>{used}</b>
        {adding > 0 && <span className="sim-supply-bar-add">+{adding}</span>}/{lim}
      </span>
    </div>
  )
}
