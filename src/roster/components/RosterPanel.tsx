import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { RaceData, Roster } from '../../types'
import { useRosterStore } from '../RosterContext'
import { RACE_THEME_COLORS } from '../raceThemeColor'
import { useLocalize, useT } from '../../LangContext'
import { raceNameLabel } from '../../components/card/gameTerms'
import {
  findFactionCard,
  findUnit,
  rosterGasCap,
  rosterGasTotal,
  rosterMineralTotal,
  rosterResourceTotal,
  rosterSlotUsage,
  rosterSupplyTotal,
  CARD_GROUP_LABELS,
  requiredCardGroupOf,
  rosterGroupCard,
  sortedUnitEntries,
  tacticalCardGroupMismatch,
} from '../rosterCalc'
import { BudgetGauge, gasGaugeSegments, mineralGaugeSegments } from './BudgetGauge'
import { UnitEntryRow } from './UnitEntryRow'
import { ScenarioCardsSection } from './ScenarioCardsSection'
import { TacticalCardModal } from './TacticalCardModal'
import { UnitModal } from './UnitModal'
import { UnitConfigureView } from './UnitConfigureView'
import { Modal } from '../../components/Modal'
import { SlotUsageRow } from './SlotUsageRow'
import { RosterWarnings } from './RosterWarnings'
import { CardChangedBadge, RosterCardChanges } from './RosterCardChanges'
import { rosterCardChanges, type StampedCard } from '../cardChanges'
import { rosterTarget } from '../rosterTargets'
import { RosterMemoSection } from './RosterMemo'
import { OwnedModelsCheck } from './OwnedModelsCheck'
import { ExpandablePicker } from './ExpandablePicker'
import { MineralIcon } from './MineralIcon'
import { FactionCardStep, GroupCardChoice } from './FactionCardStep'
import { AbilityChipsRow, type AbilitySelectionRef } from './AbilityChipsRow'
import { CardArt } from '../../components/card/CardArt'
import { cardImageUrl } from '../../components/card/cardImages'

type ModalState =
  | { kind: 'tactical'; focusCardId?: string }
  | { kind: 'faction' }
  | { kind: 'group' }
  | { kind: 'unit-add' }
  | { kind: 'unit-detail'; entryId: string }
  | null

/** 카드가 제공하는 자원(CP/BM/PE) 양만큼 노란 사각형을 나열한다. 보통 최대 2개 정도라 텍스트 배지보다 훨씬 작게 보여준다 */
function ResourceSquares({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <span className="roster-tactical-chip-resource-squares">
      {Array.from({ length: count }).map((_, i) => (
        <span className="roster-tactical-chip-resource-square" key={i} />
      ))}
    </span>
  )
}

/** 광물 예산 빠른 설정 버튼 값 */
const MINERAL_CAP_PRESETS = [500, 1000, 2000] as const

/** 단계 안내 1단계: 로스터 이름 입력. Enter나 확인 버튼으로 확정한다 */
function RosterNameStep({
  value,
  onChange,
  onConfirm,
}: {
  value: string
  onChange: (text: string) => void
  onConfirm: () => void
}) {
  const t = useT()
  return (
    <form
      className="roster-name-step roster-step-reveal"
      onSubmit={(e) => {
        e.preventDefault()
        onConfirm()
      }}
    >
      <label className="roster-empty roster-step-hint" htmlFor="roster-name-step-input">
        {t('새 로스터의 이름을 정해 주세요.', 'Name your new roster.')}
      </label>
      <div className="roster-name-step-row">
        <input
          id="roster-name-step-input"
          className="roster-name-step-input"
          type="text"
          autoFocus
          autoComplete="off"
          maxLength={40}
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => onChange(e.target.value)}
        />
        <button type="submit" className="roster-name-step-confirm">
          {t('확인', 'OK')}
        </button>
      </div>
    </form>
  )
}

/** 광물 예산 직접 입력칸. 입력하는 대로 바로 반영하고, Enter/Esc/포커스 이탈 시 편집을 마친다 */
function MineralCapEditor({
  initial,
  onChange,
  onDone,
}: {
  initial: number
  onChange: (cap: number) => void
  onDone: () => void
}) {
  const [text, setText] = useState(String(initial))
  const t = useT()
  return (
    <input
      className="roster-mineral-cap-input"
      type="number"
      inputMode="numeric"
      min={0}
      step={50}
      aria-label={t('광물 한도 직접 입력', 'Enter mineral limit')}
      autoFocus
      value={text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        setText(e.target.value)
        const cap = Number(e.target.value)
        if (e.target.value !== '' && Number.isInteger(cap) && cap >= 0) onChange(cap)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onDone()
        }
      }}
      onBlur={onDone}
    />
  )
}

export function RosterPanel({
  races,
  race,
  roster,
  onSelectAbility,
}: {
  races: RaceData[]
  /** roster.raceId에 해당하는 종족. 아직 선택 전이면 undefined */
  race: RaceData | undefined
  roster: Roster
  /** 어빌리티/무기 칩을 누르면 이 콜백으로 상세 모달을 요청한다 (모달 자체는 공통 조상인 RosterBuilderPage가 그린다) */
  onSelectAbility: (ref: AbilitySelectionRef) => void
}) {
  const store = useRosterStore()
  const t = useT()
  // 처음 쓰는 사람을 위한 단계 안내: 로스터 이름 → 광물 예산 → 종족 → 진영 카드 → 나머지 정보 순서로 하나씩 보여준다.
  // "이 로스터의 이름을 확정했는지/광물 예산을 골랐는지"는 저장(클라우드/공유 링크) 스키마를 건드리지 않도록
  // 화면 상태로만 기억한다. 종족과 진영 카드가 이미 정해진 로스터는 안내 없이 바로 전부 보여준다
  const [nameConfirmedIds, setNameConfirmedIds] = useState<ReadonlySet<string>>(() => new Set())
  const [mineralPickedIds, setMineralPickedIds] = useState<ReadonlySet<string>>(() => new Set())
  // 단계 안내 중에 진영 카드를 고른 로스터. 그 진영이 점막/바이러스 카드를 요구하면 이어서 그 카드를 고르는 단계를 보여준다.
  // (이미 다 짜인 로스터에서 진영 카드를 바꿨을 때는 단계 화면으로 돌아가지 않고, 로스터 화면의 빈 칸으로 안내한다)
  const [groupStepIds, setGroupStepIds] = useState<ReadonlySet<string>>(() => new Set())
  const needsGroupStep =
    race !== undefined &&
    groupStepIds.has(roster.id) &&
    requiredCardGroupOf(race, roster) !== undefined &&
    rosterGroupCard(race, roster) === undefined
  const step: 'name' | 'mineral' | 'race' | 'faction' | 'group' | 'done' = race
    ? roster.factionCardId
      ? needsGroupStep
        ? 'group'
        : 'done'
      : 'faction'
    : mineralPickedIds.has(roster.id)
      ? 'race'
      : nameConfirmedIds.has(roster.id)
        ? 'mineral'
        : 'name'
  const markMineralPicked = () =>
    setMineralPickedIds((prev) => (prev.has(roster.id) ? prev : new Set(prev).add(roster.id)))

  /** 이름 단계에서 입력 중인 이름. 어느 로스터의 것인지 함께 들고 있다 */
  const [nameDraft, setNameDraft] = useState<{ rosterId: string; text: string } | null>(null)
  const draftText = nameDraft?.rosterId === roster.id ? nameDraft.text : roster.name

  /** 이름을 확정한다: 입력한 이름을 반영(비어 있으면 기존 이름 유지)하고 다음 단계(광물 예산)로 넘어간다 */
  const confirmName = (rosterId: string, text: string) => {
    const name = text.trim()
    if (name) store.renameRoster(rosterId, name)
    setNameConfirmedIds((prev) => (prev.has(rosterId) ? prev : new Set(prev).add(rosterId)))
    setNameDraft(null)
  }

  // 이름을 입력하던 중 다른 로스터로 넘어가면, 그때까지 입력한 이름으로 자동 확정한다.
  // (입력칸이 사라질 때가 아니라 활성 로스터가 바뀐 시점에 처리한다 - StrictMode의 개발용 재마운트에 영향받지 않게)
  const prevRosterId = useRef(roster.id)
  useEffect(() => {
    const prevId = prevRosterId.current
    prevRosterId.current = roster.id
    if (prevId === roster.id || nameConfirmedIds.has(prevId)) return
    const prev = store.rosters.find((r) => r.id === prevId)
    if (!prev || prev.raceId) return
    confirmName(prevId, nameDraft?.rosterId === prevId ? nameDraft.text : prev.name)
    // 활성 로스터가 바뀔 때만 돈다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster.id])

  if (step === 'name') {
    return (
      <div className="roster-panel">
        <RosterNameStep
          key={roster.id}
          value={draftText}
          onChange={(text) => setNameDraft({ rosterId: roster.id, text })}
          onConfirm={() => confirmName(roster.id, draftText)}
        />
      </div>
    )
  }

  return (
    <div className="roster-panel">
      <div className="roster-top-row">
        <div className="roster-top-field">
          <ExpandablePicker
            ariaLabel={t(`광물 한도: ${roster.mineralCap}`, `Mineral limit: ${roster.mineralCap}`)}
            leading={<MineralIcon size={20} title={t('광물 한도', 'Mineral limit')} />}
            style={race ? ({ '--chip-color': RACE_THEME_COLORS[race.id] } as CSSProperties) : undefined}
            options={MINERAL_CAP_PRESETS.map((preset) => ({ value: preset, label: preset }))}
            value={roster.mineralCap}
            onChange={(cap) => store.setMineralCap(roster.id, cap)}
            // key: 로스터를 바꾸면 펼침 상태도 새로 시작한다
            key={`mineral-${roster.id}`}
            autoOpen={step === 'mineral'}
            onPicked={markMineralPicked}
            custom={{
              active: !MINERAL_CAP_PRESETS.some((preset) => preset === roster.mineralCap),
              label: roster.mineralCap,
              ariaLabel: t('광물 한도 직접 입력', 'Enter mineral limit'),
              icon: <span className="roster-icon roster-icon-pencil" aria-hidden="true" />,
              renderEditor: (done) => (
                <MineralCapEditor
                  initial={roster.mineralCap}
                  onChange={(cap) => store.setMineralCap(roster.id, cap)}
                  onDone={done}
                />
              ),
            }}
          />
        </div>
        {step !== 'mineral' && (
        <div className="roster-top-field roster-step-reveal">
          <ExpandablePicker
            key={`race-${roster.id}`}
            autoOpen={step === 'race'}
            ariaLabel={t(`종족: ${race ? raceNameLabel(race.name, 'ko') : '선택 안 됨'}`, `Race: ${race?.name ?? 'not selected'}`)}
            placeholder={t('종족 선택', 'Select race')}
            style={race ? ({ '--chip-color': RACE_THEME_COLORS[race.id] } as CSSProperties) : undefined}
            options={races.map((r) => ({
              value: r.id,
              label: (
                <>
                  <span className="roster-race-dot" aria-hidden="true" />
                  {t(raceNameLabel(r.name, 'ko'), r.name)}
                </>
              ),
              style: { '--chip-color': RACE_THEME_COLORS[r.id] } as CSSProperties,
            }))}
            value={roster.raceId}
            // 종족을 바꾸면 카드/유닛 선택이 초기화된다. 같은 종족을 다시 고르면 ExpandablePicker가 onChange를 부르지 않는다
            onChange={(raceId) => store.setRosterRace(roster.id, raceId)}
          />
        </div>
        )}
      </div>

      {step === 'mineral' ? (
        <div className="roster-empty roster-step-hint">
          {t('이번 게임의 광물 한도를 골라 주세요.', 'Choose the mineral limit for this game.')}
        </div>
      ) : !race ? (
        <div className="roster-empty roster-step-hint">
          {t('이제 플레이할 종족을 골라 주세요.', 'Now choose the race you will play.')}
        </div>
      ) : step === 'faction' ? (
        <FactionCardStep
          race={race}
          roster={roster}
          onPicked={() => setGroupStepIds((prev) => (prev.has(roster.id) ? prev : new Set(prev).add(roster.id)))}
          onSelectAbility={onSelectAbility}
        />
      ) : step === 'group' ? (
        <GroupCardChoice
          race={race}
          roster={roster}
          hint
          // 한 번 고르고 나면 단계 안내는 끝난다. 이후 진영 카드를 바꿔 칸이 비면 로스터 화면의 빈 칸으로 안내한다
          onPicked={() =>
            setGroupStepIds((prev) => {
              if (!prev.has(roster.id)) return prev
              const next = new Set(prev)
              next.delete(roster.id)
              return next
            })
          }
          onSelectAbility={onSelectAbility}
        />
      ) : (
        <div className="roster-step-reveal" style={{ '--chip-color': RACE_THEME_COLORS[race.id] } as CSSProperties}>
          <RosterPanelBody race={race} roster={roster} onSelectAbility={onSelectAbility} />
        </div>
      )}
    </div>
  )
}

function RosterPanelBody({
  race,
  roster,
  onSelectAbility,
}: {
  race: RaceData
  roster: Roster
  onSelectAbility: (ref: AbilitySelectionRef) => void
}) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()
  const [modal, setModal] = useState<ModalState>(null)
  const mineralTotal = rosterMineralTotal(race, roster)
  const gasTotal = rosterGasTotal(race, roster)
  const gasCap = rosterGasCap(roster)
  const resourceTotal = rosterResourceTotal(race, roster)
  const supplyTotal = rosterSupplyTotal(race, roster)
  const slotUsage = rosterSlotUsage(race, roster)
  const factionCard = findFactionCard(race, roster)
  const requiredGroup = requiredCardGroupOf(race, roster)
  const groupCard = rosterGroupCard(race, roster)
  const groupLabel = requiredGroup ? localize(CARD_GROUP_LABELS[requiredGroup]) : ''

  const cardChanges = rosterCardChanges(race, roster)
  const changedIds = new Set(cardChanges.map((c) => c.target.card.id))
  const openChangedCard = (target: StampedCard) => {
    if (target.kind === 'unit') {
      const entry = roster.units.find((e) => e.unitId === target.card.id)
      if (entry) setModal({ kind: 'unit-detail', entryId: entry.id })
    } else if (target.card.id === factionCard?.id) setModal({ kind: 'faction' })
    else if (target.card.id === groupCard?.id) setModal({ kind: 'group' })
    else setModal({ kind: 'tactical', focusCardId: target.card.id })
  }

  const tacticalCardCounts = new Map<string, number>()
  for (const id of roster.tacticalCardIds) {
    tacticalCardCounts.set(id, (tacticalCardCounts.get(id) ?? 0) + 1)
  }

  return (
    <>
      <RosterWarnings race={race} roster={roster} />
      <RosterCardChanges roster={roster} changes={cardChanges} onOpen={openChangedCard} />

      <div className="roster-section-title-row">
        <span className="roster-section-title">{t('전술 카드', 'Tactical Cards')}</span>
      </div>
      <div className="roster-resource-cp-row">
        <div className="roster-target-wrap" data-roster-target={rosterTarget.gas}>
          <BudgetGauge
            label={t('가스', 'Gas')}
            kind="gas"
            total={gasTotal}
            cap={gasCap}
            segments={gasGaugeSegments(race, roster, localize)}
          />
        </div>
        <span className="roster-cp-badge">
          <span className="roster-cp-badge-icon" />
          {resourceTotal}
        </span>
      </div>
      <div className="roster-tactical-list">
        {factionCard ? (
          <div
            className="roster-tactical-chip roster-tactical-chip-faction roster-tactical-chip-clickable card-art-chip"
            role="button"
            tabIndex={0}
            data-roster-target={rosterTarget.faction}
            onClick={() => setModal({ kind: 'faction' })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') setModal({ kind: 'faction' })
            }}
          >
            <CardArt src={cardImageUrl(factionCard.id)} className="card-art-chip-art" />
            <div className="roster-tactical-chip-header">
              <ResourceSquares count={factionCard.resource} />
              {localize(factionCard.name)}
              {changedIds.has(factionCard.id) && <CardChangedBadge />}
              <button
                type="button"
                className="roster-tactical-chip-remove"
                onClick={(e) => {
                  e.stopPropagation()
                  store.setFactionCard(roster.id, null)
                }}
                aria-label={t('진영 카드 제거', 'Remove faction card')}
              >
                ✕
              </button>
            </div>
            <AbilityChipsRow
              abilities={factionCard.cardAbilities}
              sourceId={factionCard.id}
              sourceLabel={localize(factionCard.name)}
              onSelectAbility={onSelectAbility}
              localize={localize}
              resourceLabel={race.resourceLabel.abbr}
            />
          </div>
        ) : (
          <div
            className="roster-tactical-chip roster-tactical-chip-faction roster-tactical-chip-faction-empty roster-tactical-chip-clickable"
            role="button"
            tabIndex={0}
            data-roster-target={rosterTarget.faction}
            onClick={() => setModal({ kind: 'faction' })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') setModal({ kind: 'faction' })
            }}
          >
            {t('진영 카드 선택', 'Select faction card')}
          </div>
        )}
        {/* 진영 카드가 요구하는 점막/바이러스 카드: 정확히 한 장이라 진영 카드 바로 옆 전용 칸에 둔다. 누르면 다른 카드로 바꿀 수 있다 */}
        {requiredGroup &&
          (groupCard ? (
            <div
              className="roster-tactical-chip roster-tactical-chip-group roster-tactical-chip-clickable card-art-chip"
              role="button"
              tabIndex={0}
              data-roster-target={rosterTarget.group}
              onClick={() => setModal({ kind: 'group' })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setModal({ kind: 'group' })
              }}
            >
              <CardArt src={cardImageUrl(groupCard.id)} className="card-art-chip-art" />
              <div className="roster-tactical-chip-header">
                <span className="roster-tactical-chip-group-label">{groupLabel}</span>
                {localize(groupCard.name)}
                {changedIds.has(groupCard.id) && <CardChangedBadge />}
              </div>
              <AbilityChipsRow
                abilities={groupCard.cardAbilities}
                sourceId={groupCard.id}
                sourceLabel={localize(groupCard.name)}
                onSelectAbility={onSelectAbility}
                localize={localize}
                resourceLabel={race.resourceLabel.abbr}
              />
            </div>
          ) : (
            <div
              className="roster-tactical-chip roster-tactical-chip-faction-empty roster-tactical-chip-group-empty roster-tactical-chip-clickable"
              role="button"
              tabIndex={0}
              data-roster-target={rosterTarget.group}
              onClick={() => setModal({ kind: 'group' })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setModal({ kind: 'group' })
              }}
            >
              {t(`${groupLabel} 선택`, `Select ${groupLabel}`)}
            </div>
          ))}
        {[...tacticalCardCounts.entries()].map(([id, count]) => {
          const card = race.tacticalCards.find((c) => c.id === id)
          // 지금 진영에 맞는 점막/바이러스 카드는 위의 전용 칸에서 보여준다 (맞지 않는 카드는 경고와 함께 여기 남는다)
          if (card?.cardGroup && !tacticalCardGroupMismatch(race, card, roster)) return null
          const cardName = card ? localize(card.name) : id
          return (
            <div
              className="roster-tactical-chip roster-tactical-chip-clickable card-art-chip"
              key={id}
              role="button"
              tabIndex={0}
              data-roster-target={rosterTarget.card(id)}
              onClick={() => setModal({ kind: 'tactical', focusCardId: id })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setModal({ kind: 'tactical', focusCardId: id })
              }}
            >
              <CardArt src={cardImageUrl(id)} className="card-art-chip-art" />
              <div className="roster-tactical-chip-header">
                {card && <ResourceSquares count={card.resource} />}
                {cardName}
                {count > 1 ? ` x${count}` : ''}
                {changedIds.has(id) && <CardChangedBadge />}
                <button
                  type="button"
                  className="roster-tactical-chip-remove"
                  onClick={(e) => {
                    e.stopPropagation()
                    store.removeTacticalCard(roster.id, id)
                  }}
                  aria-label={t(`${cardName} 제거`, `Remove ${cardName}`)}
                >
                  ✕
                </button>
              </div>
              {card && (
                <AbilityChipsRow
                  abilities={card.cardAbilities}
                  sourceId={card.id}
                  sourceLabel={cardName}
                  onSelectAbility={onSelectAbility}
                  localize={localize}
                  resourceLabel={race.resourceLabel.abbr}
                />
              )}
            </div>
          )
        })}
        <button type="button" className="btn" onClick={() => setModal({ kind: 'tactical' })}>
          {t('+ 카드 추가', '+ Add card')}
        </button>
      </div>

      {factionCard && (
        <>
          <div className="roster-section-title-row">
            <span className="roster-section-title">
              {t('유닛', 'Units')} ({roster.units.length})
            </span>
            <OwnedModelsCheck race={race} roster={roster} />
          </div>
          <div className="roster-sticky-summary">
            <div className="roster-resource-row">
              <div className="roster-target-wrap" data-roster-target={rosterTarget.mineral}>
                <BudgetGauge
                  label={t('광물', 'Minerals')}
                  kind="mineral"
                  total={mineralTotal}
                  cap={roster.mineralCap}
                  segments={mineralGaugeSegments(race, roster, localize)}
                />
              </div>
              <span className="roster-cp-badge roster-cp-badge-supply">
                <span className="roster-cp-badge-icon" />
                {supplyTotal}
              </span>
            </div>
            <div className="roster-target-wrap" data-roster-target={rosterTarget.slots}>
              <SlotUsageRow slotUsage={slotUsage} />
            </div>
          </div>
          <div className="roster-unit-list">
            {roster.units.length === 0 && <div className="roster-empty">{t('유닛을 추가하세요.', 'Add units.')}</div>}
            {sortedUnitEntries(race, roster.units).map((entry) => {
              const unit = findUnit(race, entry.unitId)
              if (!unit) return null
              return (
                <div
                  key={entry.id}
                  className="roster-target-wrap"
                  data-roster-target={`${rosterTarget.unit(unit.id)} ${rosterTarget.unitType(unit.type)}`}
                >
                  <UnitEntryRow
                    race={race}
                    roster={roster}
                    unit={unit}
                    entry={entry}
                    changed={changedIds.has(unit.id)}
                    onShowDetail={() => setModal({ kind: 'unit-detail', entryId: entry.id })}
                    onSelectAbility={onSelectAbility}
                  />
                </div>
              )
            })}
            <button type="button" className="btn btn-block" onClick={() => setModal({ kind: 'unit-add' })}>
              {t('+ 새 유닛 추가', '+ Add new unit')}
            </button>
          </div>
        </>
      )}

      <ScenarioCardsSection roster={roster} />

      <RosterMemoSection roster={roster} />

      {modal?.kind === 'tactical' && (
        <TacticalCardModal
          race={race}
          roster={roster}
          focusCardId={modal.focusCardId}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === 'faction' && (
        <Modal title={t('진영 카드 선택', 'Select Faction Card')} onClose={() => setModal(null)}>
          <FactionCardStep
            race={race}
            roster={roster}
            hint={false}
            onPicked={() => setModal(null)}
            onSelectAbility={onSelectAbility}
          />
        </Modal>
      )}
      {modal?.kind === 'group' && requiredGroup && (
        <Modal title={t(`${groupLabel} 선택`, `Select ${groupLabel}`)} onClose={() => setModal(null)}>
          <GroupCardChoice
            race={race}
            roster={roster}
            onPicked={() => setModal(null)}
            onSelectAbility={onSelectAbility}
          />
        </Modal>
      )}
      {modal?.kind === 'unit-add' && (
        <UnitModal
          race={race}
          roster={roster}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === 'unit-detail' &&
        (() => {
          const entry = roster.units.find((e) => e.id === modal.entryId)
          const unit = entry ? findUnit(race, entry.unitId) : undefined
          if (!entry || !unit) return null
          return (
            <Modal title={localize(unit.name)} onClose={() => setModal(null)}>
              <UnitConfigureView
                roster={roster}
                unit={unit}
                entry={entry}
                resourceLabel={race.resourceLabel.abbr}
                onSelectAbility={onSelectAbility}
              />
            </Modal>
          )
        })()}
    </>
  )
}
