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
 * - 서플: 맵에 스폰한(스쿼드 칩을 고른) 유닛의 서플라이 합계와 그 유닛 버블. 버블을 누르면 그 유닛으로 스크롤한다.
 *   사망한 유닛은 스폰 기록이 지워지므로 자연히 빠진다.
 * - 자원(CP/BM/EN): 진영/전술 카드 중 아직 소모하지 않은 카드가 주는 자원 합계와 전체 합계, 그리고 카드 칩.
 *   소모한 카드는 흐리게 취소선으로 보인다. 칩을 누르면 전술 탭의 그 카드로 이동한다(소모 처리는 카드 행의 버튼에서만).
 * 각 줄은 높이를 일정하게 유지하도록 줄바꿈하지 않고, 넘치면 옆으로 밀어서 본다.
 */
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

  const spawned = roster.units.flatMap((entry) => {
    const unit = findUnit(race, entry.unitId)
    const tier = entry.spawnedTierIndex !== undefined ? unit?.squad[entry.spawnedTierIndex] : undefined
    if (!unit || !tier || entry.dead) return []
    return [{ entry, name: localize(unit.name), supply: tier.supply }]
  })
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
          {spawned.length === 0 && (
            <span className="game-ref-status-empty">{t('스폰한 유닛 없음', 'No units deployed')}</span>
          )}
          {spawned.map(({ entry, name, supply }) => (
            <button
              type="button"
              key={entry.id}
              className="game-ref-spawn-bubble"
              onClick={() =>
                document.getElementById(spawnAnchorId(entry.id))?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }
            >
              <span className="roster-squad-tier-supply">
                {supply === 0 ? (
                  <span className="roster-squad-tier-supply-empty">×</span>
                ) : (
                  Array.from({ length: supply }).map((_, j) => <span className="roster-squad-tier-supply-square" key={j} />)
                )}
              </span>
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
