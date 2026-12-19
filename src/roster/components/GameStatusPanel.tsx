import type { CSSProperties } from 'react'
import type { RaceData, Roster, RosterUnitEntry } from '../../types'
import { findUnit, isCardConsumed, referenceCardSlots, sortedUnitEntries } from '../rosterCalc'
import { useLang, useLocalize, useT } from '../../LangContext'
import { statLabel } from '../../components/card/gameTerms'
import { unitStatEntries } from '../../components/card/StatBoxes'
import { PhaseBadge } from '../../components/card/PhaseBadge'
import { abilityTypeTone } from './AbilityChipsRow'
import { cardImageFocus, cardImageUrl } from '../../components/card/cardImages'
import '../cardArtPlay.css'

/**
 * 플레이 모드 화면의 상태 표시들.
 * - SupplySummary / ResourceSummary: 유닛 헤더의 서플 게이지(투입 ■, 대기 □, 손실 ×), 전술 카드 헤더의 남은 자원(CP/BM/PE).
 * - UnitButtonGrid / CardButtonGrid: 유닛과 전술/팩션 카드를 직사각형 버튼 격자로 보여주고, 누르면 그 항목 창을 띄운다.
 *   유닛 버튼은 투입(파랑, 채운 네모), 대기(빈 네모), 사망(해골, 흐린 빨강)으로 구분하고, 모델을 잃어 로스터보다
 *   서플라이가 줄었으면 남은 네모 뒤에 잃은 만큼 ×를 붙인다(투입 ■×, 그대로 복귀한 예비 병력 □×).
 *   소모한 카드는 흐리게 취소선으로 보인다.
 */
/** 버튼을 눌러 창으로 띄울 대상: 유닛 항목 또는 카드 항목 */
export type StatusJumpTarget = { kind: 'unit'; entryId: string } | { kind: 'card'; key: string }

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

/** 유닛 하나의 게임 상태와 서플라이(지금 값, 로스터 값) */
export function unitGameStatus(race: RaceData, entry: RosterUnitEntry) {
  const unit = findUnit(race, entry.unitId)
  if (!unit) return undefined
  const tier = entry.spawnedTierIndex !== undefined ? unit.squad[entry.spawnedTierIndex] : undefined
  const status: UnitStatus = entry.dead ? 'dead' : tier ? 'deployed' : 'reserve'
  // 로스터에서 정한 서플라이. 서플 게이지의 칸 수는 이 값의 합이라 게임이 어떻게 흘러가든 변하지 않는다
  const rosterSupply = unit.squad[entry.squadTierIndex]?.supply ?? 0
  // 지금 서플라이: 투입한 유닛은 실제로 깐 등급, 모델을 잃고 복귀한 예비 병력은 그 줄어든 등급, 나머지는 로스터 등급
  const reserveTier = entry.reserveTierIndex !== undefined ? unit.squad[entry.reserveTierIndex] : undefined
  const current = tier ?? (status === 'reserve' ? reserveTier : undefined)
  const supply = current ? Math.min(current.supply, rosterSupply) : rosterSupply
  return { unit, status, supply, rosterSupply }
}

/** 유닛 헤더에 붙는 서플 게이지: 투입(■), 대기(□), 손실(✕: 사망 유닛 전부 + 모델을 잃어 등급이 내려간 만큼) */
export function SupplySummary({ race, roster }: { race: RaceData; roster: Roster }) {
  const t = useT()
  const units = roster.units.flatMap((entry) => {
    const s = unitGameStatus(race, entry)
    return s ? [s] : []
  })
  const deployed = units.reduce((n, u) => n + (u.status === 'deployed' ? u.supply : 0), 0)
  const reserve = units.reduce((n, u) => n + (u.status === 'reserve' ? u.supply : 0), 0)
  const lost = units.reduce((n, u) => n + (u.status === 'dead' ? u.rosterSupply : u.rosterSupply - u.supply), 0)
  return (
    <span
      className="game-ref-status-total"
      aria-label={t(
        `인구수: 전개 ${deployed}, 예비 병력 ${reserve}, 손실 ${lost}`,
        `Supply: ${deployed} deployed, ${reserve} in reserve, ${lost} lost`,
      )}
    >
      {t('인구수', 'Supply')}
      <SupplyGauge deployed={deployed} reserve={reserve} lost={lost} />
    </span>
  )
}

/** 전술 카드 헤더에 붙는 자원(CP/BM/PE): 아직 소모하지 않은 카드가 주는 자원 / 전체 */
export function ResourceSummary({ race, roster }: { race: RaceData; roster: Roster }) {
  const cards = referenceCardSlots(race, roster).map((slot) => ({ ...slot, consumed: isCardConsumed(roster, slot.key) }))
  const resourceTotal = cards.reduce((sum, c) => sum + c.card.resource, 0)
  const resourceLeft = cards.reduce((sum, c) => sum + (c.consumed ? 0 : c.card.resource), 0)
  return (
    <span className="game-ref-status-total game-ref-status-total-resource">
      {race.resourceLabel.abbr}
      <span>
        <strong>{resourceLeft}</strong>
        <span className="game-ref-status-total-max">/{resourceTotal}</span>
      </span>
    </span>
  )
}

/**
 * 유닛 버튼 격자. 로스터 화면과 같은 순서(유닛 종류 순, 소환된 유닛은 소환한 유닛 뒤)로, 직사각형 버튼마다
 * 지금 서플라이(투입 ■, 대기 □, 잃은 만큼 ×, 사망은 해골)와 이름을 보여준다. 누르면 그 유닛 창을 띄운다.
 */
export function UnitButtonGrid({
  race,
  roster,
  onOpen,
}: {
  race: RaceData
  roster: Roster
  onOpen: (target: StatusJumpTarget) => void
}) {
  const localize = useLocalize()
  const t = useT()
  const { lang } = useLang()
  const units = sortedUnitEntries(race, roster.units).flatMap((entry) => {
    const s = unitGameStatus(race, entry)
    return s ? [{ entry, name: localize(s.unit.name), ...s }] : []
  })
  if (units.length === 0) return <div className="empty-note">{t('선택한 유닛이 없습니다.', 'No units selected.')}</div>
  return (
    <div className="game-ref-grid">
      {units.map(({ entry, unit, name, status, supply, rosterSupply }) => {
        const art = cardImageUrl(unit.id)
        return (
        <button
          type="button"
          key={entry.id}
          className={`game-ref-grid-btn game-ref-spawn-bubble ${UNIT_STATUS_CLASS[status]} ${art ? 'game-ref-grid-btn-has-art' : ''}`}
          aria-label={
            status === 'deployed'
              ? undefined
              : status === 'reserve'
                ? t(`${name} (예비 병력)`, `${name} (in reserve)`)
                : t(`${name} (파괴됨)`, `${name} (destroyed)`)
          }
          onClick={() => onOpen({ kind: 'unit', entryId: entry.id })}
        >
          {/* 유닛 사진: 버튼 오른쪽에 깔고 왼쪽(이름·서플라이 쪽)으로 갈수록 흐려진다 */}
          {art && (
            <img
              className="game-ref-grid-art game-ref-grid-art-unit"
              src={art}
              alt=""
              loading="lazy"
              decoding="async"
              style={{ '--focus-y': cardImageFocus(unit.id) } as CSSProperties}
            />
          )}
          <SupplyMarks status={status} supply={supply} lost={status === 'dead' ? 0 : rosterSupply - supply} />
          <span className="game-ref-grid-btn-name">{name}</span>
          <span className="game-ref-grid-btn-stats" aria-hidden="true">
            {unitStatEntries(unit).map(({ label, value }) => (
              <span className="game-ref-grid-btn-stat" key={label}>
                <span className="game-ref-grid-btn-stat-value">{value}</span>
                <span className="game-ref-grid-btn-stat-label">{statLabel(label, lang)}</span>
              </span>
            ))}
          </span>
        </button>
        )
      })}
    </div>
  )
}

/** 전술/팩션 카드 버튼 격자. 버튼마다 주는 자원(노란 네모)과 이름. 소모한 카드는 흐리게 취소선. 누르면 그 카드 창을 띄운다 */
export function CardButtonGrid({
  race,
  roster,
  onOpen,
}: {
  race: RaceData
  roster: Roster
  onOpen: (target: StatusJumpTarget) => void
}) {
  const localize = useLocalize()
  const t = useT()
  const cards = referenceCardSlots(race, roster).map((slot) => ({ ...slot, consumed: isCardConsumed(roster, slot.key) }))
  return (
    <div className="game-ref-grid">
      {cards.map(({ card, key, consumed }) => {
        const art = cardImageUrl(card.id)
        return (
        <button
          type="button"
          key={key}
          className={`game-ref-grid-btn game-ref-card-bubble ${consumed ? 'game-ref-card-bubble-consumed' : ''} ${art ? 'game-ref-grid-btn-has-art' : ''}`}
          aria-label={consumed ? t(`${localize(card.name)} (소모함)`, `${localize(card.name)} (used)`) : undefined}
          onClick={() => onOpen({ kind: 'card', key })}
        >
          {/* 카드 일러스트(배경이 투명한 오려낸 그림): 버튼 오른쪽 아래에 통째로 흐리게 깐다 */}
          {art && <img className="game-ref-grid-art game-ref-grid-art-card" src={art} alt="" loading="lazy" decoding="async" />}
          {/* 윗줄: 주는 자원(노란 네모)과 카드 능력마다 그 페이즈 아이콘(색은 액티브/패시브/리액션 구분) */}
          <span className="game-ref-grid-btn-top">
            {card.resource > 0 && (
              <span className="game-ref-supply">
                {Array.from({ length: card.resource }).map((_, i) => (
                  <span className="game-ref-resource-square" key={i} />
                ))}
              </span>
            )}
            <span className="game-ref-grid-btn-phases">
              {card.cardAbilities.map((ability, i) => (
                <PhaseBadge key={i} phase={ability.phase} tone={abilityTypeTone(ability)} />
              ))}
            </span>
          </span>
          <span className="game-ref-grid-btn-name game-ref-card-bubble-name">{localize(card.name)}</span>
        </button>
        )
      })}
    </div>
  )
}
