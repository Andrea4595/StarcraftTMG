import type { RaceData, Roster } from '../../types'
import { findUnit, isCardConsumed, referenceCardSlots } from '../rosterCalc'
import { useLocalize, useT } from '../../LangContext'

/** 정보 칸에 띄운 유닛 항목의 DOM id */
export function spawnAnchorId(entryId: string): string {
  return `game-ref-unit-${entryId}`
}

/** 정보 칸에 띄운 카드 항목의 DOM id. 나란히 보기에서 두 로스터의 같은 카드가 겹치지 않게 로스터 id를 붙인다 */
export function cardAnchorId(rosterId: string, cardKey: string): string {
  return `game-ref-card-${rosterId}-${cardKey}`
}

/**
 * 플레이 모드 화면 상단에 고정되는 상태 패널. 어느 탭을 보고 있든 항상 보인다.
 * 맨 위 요약 줄(서플 게이지 · 자원) 아래로 유닛 버블 줄과 카드 칩 줄이 패널 폭을 다 쓰고 이어진다.
 * - 서플: 맵에 스폰한(스쿼드 칩을 고른) 유닛의 서플라이 합계, 그리고 모든 유닛 버블. 투입한 유닛(파랑, 서플 네모),
 *   대기 중인 유닛(빈 네모, 투입 가능하다는 뜻으로 또렷하게), 사망한 유닛(해골, 흐린 빨강) 순서다. 모델을 잃어 로스터보다
 *   서플라이가 줄어든 유닛은 남은 서플라이 뒤에 잃은 만큼 ×를 붙인다(투입 ■×, 그대로 복귀한 예비 병력 □×). 버블을 누르면 아래 정보 칸에 그 유닛이 나온다.
 * - 자원(CP/BM/EN): 진영/전술 카드 중 아직 소모하지 않은 카드가 주는 자원 합계와 전체 합계, 그리고 카드 칩.
 *   소모한 카드는 흐리게 취소선으로 보인다. 칩을 누르면 아래 정보 칸에 그 카드가 나온다(소모 처리는 정보 칸의 버튼에서만).
 * 각 줄은 높이를 일정하게 유지하도록 줄바꿈하지 않고, 넘치면 옆으로 밀어서 본다.
 */
/** 상태 패널에서 고르는 대상: 유닛 항목 또는 카드 항목 */
export type StatusJumpTarget = { kind: 'unit'; entryId: string } | { kind: 'card'; key: string }

export function sameTarget(a: StatusJumpTarget, b: StatusJumpTarget): boolean {
  if (a.kind === 'unit') return b.kind === 'unit' && a.entryId === b.entryId
  return b.kind === 'card' && a.key === b.key
}

type UnitStatus = 'deployed' | 'reserve' | 'dead'

const UNIT_STATUS_CLASS: Record<UnitStatus, string> = {
  deployed: '',
  reserve: 'game-ref-spawn-bubble-reserve',
  dead: 'game-ref-spawn-bubble-dead',
}

/** 사망한 유닛의 서플라이 표시에 쓰는 작은 해골 */
export function SkullIcon() {
  return (
    <svg className="game-ref-skull" viewBox="0 0 16 16" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M8 1C4.1 1 1.5 3.6 1.5 7c0 2 .9 3.4 2.3 4.2V13c0 .6.4 1 1 1h1v-1.5h1V14h2v-1.5h1V14h1c.6 0 1-.4 1-1v-1.8c1.4-.8 2.3-2.2 2.3-4.2C14.5 3.6 11.9 1 8 1zM5.5 9.2a1.4 1.4 0 110-2.8 1.4 1.4 0 010 2.8zm5 0a1.4 1.4 0 110-2.8 1.4 1.4 0 010 2.8z"
      />
    </svg>
  )
}

/**
 * 버블의 서플라이 표시: 투입은 채운 네모, 대기는 빈 네모, 사망은 해골. 서플라이 0이면 × (사망은 해골 하나).
 * 모델을 잃어 로스터 서플라이보다 lost만큼 줄었으면(투입 중이든, 그대로 예비 병력으로 복귀했든) 남은 네모 뒤에
 * 잃은 만큼 빨간 ×를 붙인다
 */
export function SupplyMarks({ status, supply, lost }: { status: UnitStatus; supply: number; lost: number }) {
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
      {supply === 0 && lost === 0 ? (
        <span className="roster-squad-tier-supply-empty">×</span>
      ) : (
        Array.from({ length: supply }).map((_, j) => (
          <span
            className={`roster-squad-tier-supply-square ${status === 'reserve' ? 'roster-squad-tier-supply-square-hollow' : ''}`}
            key={j}
          />
        ))
      )}
      {Array.from({ length: lost }).map((_, j) => (
        <span className="game-ref-spawn-bubble-lost" key={`lost-${j}`}>
          ×
        </span>
      ))}
    </span>
  )
}

/** ■■■□□ □□✕✕ 형태의 서플 게이지. 세기 쉽도록 5칸마다 틈을 둔다 */
function SupplyGauge({ deployed, reserve, lost }: { deployed: number; reserve: number; lost: number }) {
  const marks = [
    ...Array<'deployed'>(deployed).fill('deployed'),
    ...Array<'reserve'>(reserve).fill('reserve'),
    ...Array<'lost'>(lost).fill('lost'),
  ]
  const groups: (typeof marks)[] = []
  for (let i = 0; i < marks.length; i += 5) groups.push(marks.slice(i, i + 5))
  return (
    <span className="game-ref-supply-gauge" aria-hidden="true">
      {groups.map((group, g) => (
        <span className="game-ref-supply-gauge-group" key={g}>
          {group.map((mark, i) =>
            mark === 'lost' ? (
              <span className="game-ref-supply-gauge-lost" key={i}>
                ×
              </span>
            ) : (
              <span className={`game-ref-supply-gauge-square game-ref-supply-gauge-${mark}`} key={i} />
            ),
          )}
        </span>
      ))}
    </span>
  )
}

export function GameStatusPanel({
  race,
  roster,
  selected,
  onSelect,
}: {
  race: RaceData
  roster: Roster
  /** 지금 아래 정보 칸에 띄운 항목. 그 버블을 강조한다 */
  selected: StatusJumpTarget | null
  /** 버블/칩을 눌렀을 때: 아래 정보 칸에 그 항목을 띄운다 */
  onSelect: (target: StatusJumpTarget) => void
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
    // 로스터에서 정한 서플라이. 서플 게이지의 칸 수는 이 값의 합이라 게임이 어떻게 흘러가든 변하지 않는다
    const rosterSupply = unit.squad[entry.squadTierIndex]?.supply ?? 0
    // 지금 서플라이: 투입한 유닛은 실제로 깐 등급, 모델을 잃고 복귀한 예비 병력은 그 줄어든 등급, 나머지는 로스터 등급
    const reserveTier = entry.reserveTierIndex !== undefined ? unit.squad[entry.reserveTierIndex] : undefined
    const current = tier ?? (status === 'reserve' ? reserveTier : undefined)
    const supply = current ? Math.min(current.supply, rosterSupply) : rosterSupply
    return [{ entry, name: localize(unit.name), status, supply, rosterSupply }]
  })
  const order: Record<UnitStatus, number> = { deployed: 0, reserve: 1, dead: 2 }
  units.sort((a, b) => order[a.status] - order[b.status])
  /** 서플 게이지: 투입(■), 대기(□), 손실(✕: 사망 유닛 전부 + 모델을 잃어 등급이 내려간 만큼) */
  const deployed = units.reduce((n, u) => n + (u.status === 'deployed' ? u.supply : 0), 0)
  const reserve = units.reduce((n, u) => n + (u.status === 'reserve' ? u.supply : 0), 0)
  const lost = units.reduce((n, u) => n + (u.status === 'dead' ? u.rosterSupply : u.rosterSupply - u.supply), 0)

  const cards = referenceCardSlots(race, roster).map((slot) => ({ ...slot, consumed: isCardConsumed(roster, slot.key) }))
  const resourceTotal = cards.reduce((sum, c) => sum + c.card.resource, 0)
  const resourceLeft = cards.reduce((sum, c) => sum + (c.consumed ? 0 : c.card.resource), 0)

  return (
    <div className="game-ref-status">
      {/* 요약 줄: 왼쪽 서플 게이지, 오른쪽 자원 */}
      <div className="game-ref-status-summary">
        <span
          className="game-ref-status-total"
          aria-label={t(
            `서플 투입 ${deployed}, 대기 ${reserve}, 손실 ${lost}`,
            `Supply: ${deployed} deployed, ${reserve} in reserve, ${lost} lost`,
          )}
        >
          {t('서플', 'Supply')}
          <SupplyGauge deployed={deployed} reserve={reserve} lost={lost} />
        </span>
        {cards.length > 0 && (
          <span className="game-ref-status-total game-ref-status-total-resource">
            {race.resourceLabel.abbr}
            <span>
              <strong>{resourceLeft}</strong>
              <span className="game-ref-status-total-max">/{resourceTotal}</span>
            </span>
          </span>
        )}
      </div>
      {/* 유닛 버블 줄과 카드 칩 줄은 패널 폭을 다 쓴다 */}
      <div className="game-ref-status-items">
        {units.length === 0 && <span className="game-ref-status-empty">{t('유닛 없음', 'No units')}</span>}
        {units.map(({ entry, name, status, supply, rosterSupply }) => (
          <button
            type="button"
            key={entry.id}
            className={`game-ref-spawn-bubble ${UNIT_STATUS_CLASS[status]} ${
              selected?.kind === 'unit' && selected.entryId === entry.id ? 'game-ref-bubble-selected' : ''
            }`}
            aria-pressed={selected?.kind === 'unit' && selected.entryId === entry.id}
            aria-label={
              status === 'deployed'
                ? undefined
                : status === 'reserve'
                  ? t(`${name} (대기)`, `${name} (in reserve)`)
                  : t(`${name} (사망)`, `${name} (destroyed)`)
            }
            onClick={() => onSelect({ kind: 'unit', entryId: entry.id })}
          >
            <SupplyMarks status={status} supply={supply} lost={status === 'dead' ? 0 : rosterSupply - supply} />
            {name}
          </button>
        ))}
      </div>
      {cards.length > 0 && (
        <div className="game-ref-status-items">
          {cards.map(({ card, key, consumed }) => (
            <button
              type="button"
              key={key}
              className={`game-ref-card-bubble ${consumed ? 'game-ref-card-bubble-consumed' : ''} ${
                selected?.kind === 'card' && selected.key === key ? 'game-ref-bubble-selected' : ''
              }`}
              aria-pressed={selected?.kind === 'card' && selected.key === key}
              aria-label={consumed ? t(`${localize(card.name)} (소모함)`, `${localize(card.name)} (used)`) : undefined}
              onClick={() => onSelect({ kind: 'card', key })}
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
      )}
    </div>
  )
}
