import type { RaceData, Roster } from '../../types'
import { findUnit, isCardConsumed, referenceCardSlots } from '../rosterCalc'
import { useLocalize, useT } from '../../LangContext'

/** 서플 버블을 눌렀을 때 스크롤해 갈 유닛 항목의 DOM id */
export function spawnAnchorId(entryId: string): string {
  return `game-ref-unit-${entryId}`
}

/** 전술 칩을 눌렀을 때 스크롤해 갈 카드 항목의 DOM id. 나란히 보기에서 두 로스터의 같은 카드가 겹치지 않게 로스터 id를 붙인다 */
export function cardAnchorId(rosterId: string, cardKey: string): string {
  return `game-ref-card-${rosterId}-${cardKey}`
}

/**
 * 플레이 모드 화면 상단에 고정되는 상태 패널. 두 줄로, 어느 탭을 보고 있든 항상 보인다.
 * - 서플: 맵에 스폰한(스쿼드 칩을 고른) 유닛의 서플라이 합계, 그리고 모든 유닛 버블. 투입한 유닛(파랑, 서플 네모),
 *   대기 중인 유닛(빈 네모, 투입 가능하다는 뜻으로 또렷하게), 사망한 유닛(해골, 흐린 빨강) 순서다. 버블을 누르면 그 유닛으로 스크롤한다.
 * - 자원(CP/BM/EN): 진영/전술 카드 중 아직 소모하지 않은 카드가 주는 자원 합계와 전체 합계, 그리고 카드 칩.
 *   소모한 카드는 흐리게 취소선으로 보인다. 칩을 누르면 전술 탭의 그 카드로 이동한다(소모 처리는 카드 행의 버튼에서만).
 * 각 줄은 높이를 일정하게 유지하도록 줄바꿈하지 않고, 넘치면 옆으로 밀어서 본다.
 */
type UnitStatus = 'deployed' | 'reserve' | 'dead'

const UNIT_STATUS_CLASS: Record<UnitStatus, string> = {
  deployed: '',
  reserve: 'game-ref-spawn-bubble-reserve',
  dead: 'game-ref-spawn-bubble-dead',
}

/** 사망한 유닛의 서플라이 표시에 쓰는 작은 해골 */
function SkullIcon() {
  return (
    <svg className="game-ref-skull" viewBox="0 0 16 16" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M8 1C4.1 1 1.5 3.6 1.5 7c0 2 .9 3.4 2.3 4.2V13c0 .6.4 1 1 1h1v-1.5h1V14h2v-1.5h1V14h1c.6 0 1-.4 1-1v-1.8c1.4-.8 2.3-2.2 2.3-4.2C14.5 3.6 11.9 1 8 1zM5.5 9.2a1.4 1.4 0 110-2.8 1.4 1.4 0 010 2.8zm5 0a1.4 1.4 0 110-2.8 1.4 1.4 0 010 2.8z"
      />
    </svg>
  )
}

/** 버블의 서플라이 표시: 투입은 채운 네모, 대기는 빈 네모, 사망은 해골. 서플라이 0이면 × (사망은 해골 하나) */
function SupplyMarks({ status, supply }: { status: UnitStatus; supply: number }) {
  if (status === 'dead') {
    return (
      <span className="roster-squad-tier-supply">
        {Array.from({ length: Math.max(supply, 1) }).map((_, j) => (
          <SkullIcon key={j} />
        ))}
      </span>
    )
  }
  return (
    <span className="roster-squad-tier-supply">
      {supply === 0 ? (
        <span className="roster-squad-tier-supply-empty">×</span>
      ) : (
        Array.from({ length: supply }).map((_, j) => (
          <span
            className={`roster-squad-tier-supply-square ${status === 'reserve' ? 'roster-squad-tier-supply-square-hollow' : ''}`}
            key={j}
          />
        ))
      )}
    </span>
  )
}

export function GameStatusPanel({
  race,
  roster,
  onJumpToCard,
}: {
  race: RaceData
  roster: Roster
  onJumpToCard: (cardKey: string) => void
}) {
  const localize = useLocalize()
  const t = useT()

  /**
   * 로스터의 모든 유닛을 상태별로 나눈다: 투입(맵에 스폰함) → 대기(아직 투입 가능) → 사망.
   * 대기 병력이 한눈에 보여야 다음에 무엇을 투입할 수 있는지 바로 알 수 있다.
   */
  const units = roster.units.flatMap((entry) => {
    const unit = findUnit(race, entry.unitId)
    if (!unit) return []
    const tier = entry.spawnedTierIndex !== undefined ? unit.squad[entry.spawnedTierIndex] : undefined
    const status: UnitStatus = entry.dead ? 'dead' : tier ? 'deployed' : 'reserve'
    // 투입한 유닛은 실제로 깐 등급, 대기/사망 유닛은 로스터에서 정한 등급의 서플라이 (사망하면 스폰 기록이 지워진다)
    const supply = (tier ?? unit.squad[entry.squadTierIndex])?.supply ?? 0
    return [{ entry, name: localize(unit.name), status, supply }]
  })
  const order: Record<UnitStatus, number> = { deployed: 0, reserve: 1, dead: 2 }
  units.sort((a, b) => order[a.status] - order[b.status])
  const spawned = units.filter((u) => u.status === 'deployed')
  const supplyTotal = spawned.reduce((sum, s) => sum + s.supply, 0)

  const cards = referenceCardSlots(race, roster).map((slot) => ({ ...slot, consumed: isCardConsumed(roster, slot.key) }))
  const resourceTotal = cards.reduce((sum, c) => sum + c.card.resource, 0)
  const resourceLeft = cards.reduce((sum, c) => sum + (c.consumed ? 0 : c.card.resource), 0)

  return (
    <div className="game-ref-status">
      <div className="game-ref-status-row">
        <span className="game-ref-status-total">
          {t('서플', 'Supply')} <strong>{supplyTotal}</strong>
        </span>
        <div className="game-ref-status-items">
          {units.length === 0 && <span className="game-ref-status-empty">{t('유닛 없음', 'No units')}</span>}
          {units.map(({ entry, name, status, supply }) => (
            <button
              type="button"
              key={entry.id}
              className={`game-ref-spawn-bubble ${UNIT_STATUS_CLASS[status]}`}
              aria-label={
                status === 'deployed'
                  ? undefined
                  : status === 'reserve'
                    ? t(`${name} (대기)`, `${name} (in reserve)`)
                    : t(`${name} (사망)`, `${name} (destroyed)`)
              }
              onClick={() =>
                document.getElementById(spawnAnchorId(entry.id))?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }
            >
              <SupplyMarks status={status} supply={supply} />
              {name}
            </button>
          ))}
        </div>
      </div>
      {cards.length > 0 && (
        <div className="game-ref-status-row">
          <span className="game-ref-status-total game-ref-status-total-resource">
            {race.resourceLabel.abbr} <strong>{resourceLeft}</strong>
            <span className="game-ref-status-total-max">/{resourceTotal}</span>
          </span>
          <div className="game-ref-status-items">
            {cards.map(({ card, key, consumed }) => (
              <button
                type="button"
                key={key}
                className={`game-ref-card-bubble ${consumed ? 'game-ref-card-bubble-consumed' : ''}`}
                aria-label={consumed ? t(`${localize(card.name)} (소모함)`, `${localize(card.name)} (used)`) : undefined}
                onClick={() => onJumpToCard(key)}
              >
                {card.resource > 0 && (
                  <span className="game-ref-supply">
                    {Array.from({ length: card.resource }).map((_, i) => (
                      <span className="game-ref-resource-square" key={i} />
                    ))}
                  </span>
                )}
                <span className="game-ref-card-bubble-name">{localize(card.name)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
