import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { RaceData, Roster } from '../../types'
import { RACE_THEME_COLORS } from '../raceThemeColor'
import { abilitySelectionRefFor, findUnit, isCardConsumed, referenceCardSlots, unitActiveAbilities } from '../rosterCalc'
import { useLang, localize, useT } from '../../LangContext'
import { raceNameLabel } from '../../components/card/gameTerms'
import { useRosterStore } from '../RosterContext'
import { Modal } from '../../components/Modal'
import { GameReferenceItemModal } from './GameReferenceItemModal'
import { CardButtonGrid, ResourceSummary, SupplySummary, UnitButtonGrid, type StatusJumpTarget } from './GameStatusPanel'
import { AbilityDetailModal } from './AbilityDetailModal'
import { WeaponSummaryModal } from './WeaponSummaryModal'
import { DiceHelperModal, DiceIcon } from './DiceHelperModal'
import { RosterMemoButton } from './RosterMemo'
import type { AbilitySelectionRef } from './AbilityChipsRow'
import { UnitCardView } from '../../components/card/UnitCardView'
import { ScenarioBar } from './ScenarioBar'
import { GameScoreBar } from './GameScoreBar'
import { OpponentBar, OpponentViewBar } from './OpponentBar'
import { useOpponent } from '../opponent'
import { AlertsButton } from './OpponentAlerts'
import { readLocalPref, writeLocalPref } from '../localPrefs'
import { useMediaQuery } from '../useMediaQuery'
import '../gameReference.css'

/** '전체 복구'를 한 번 누른 뒤 두 번째 누름을 기다리는 시간 */
const RESTORE_ARM_MS = 3000

/**
 * 소모 처리한 카드를 한 번에 되돌리는 버튼. 실수로 누르지 않도록 두 번 눌러야 실행된다: 첫 번째 누름에서 문구가
 * 바뀌고, RESTORE_ARM_MS 안에 한 번 더 누르면 복구한다. 소모한 카드가 없으면 아예 보이지 않는다
 */
function RestoreAllButton({ roster, consumedCount }: { roster: Roster; consumedCount: number }) {
  const store = useRosterStore()
  const t = useT()
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const timer = window.setTimeout(() => setArmed(false), RESTORE_ARM_MS)
    return () => window.clearTimeout(timer)
  }, [armed])
  return (
    <button
      type="button"
      className={`game-ref-consume-btn game-ref-restore-all-btn ${armed && consumedCount > 0 ? 'game-ref-consume-btn-active' : ''}`}
      disabled={consumedCount === 0}
      onClick={() => {
        if (!armed) {
          setArmed(true)
          return
        }
        setArmed(false)
        store.restoreConsumedCards(roster.id)
      }}
    >
      {armed && consumedCount > 0
        ? t('한 번 더 눌러 갱신', 'Tap again to refresh')
        : `${t('전체 갱신', 'Refresh all')}${consumedCount > 0 ? ` (${consumedCount})` : ''}`}
    </button>
  )
}

function GameReferencePane({
  races,
  race,
  roster,
  actions,
  subBar,
  showScore = true,
}: {
  races: RaceData[]
  race: RaceData
  roster: Roster
  /** 헤더 오른쪽 '초기화' 버튼 뒤에 붙는 버튼들 (한 로스터만 볼 때의 나란히 보기/닫기) */
  actions?: ReactNode
  /** 헤더 아래 줄. 없으면 임무·전장 줄만 둔다 */
  subBar?: ReactNode
  /** 라운드·승점 줄을 보일지. 좁은 화면에서 상대 로스터를 보는 동안은 숨긴다 */
  showScore?: boolean
}) {
  const { lang } = useLang()
  const t = useT()
  const store = useRosterStore()
  /** 유닛/전술 카드 버튼을 눌러 띄운 창의 대상 */
  const [opened, setOpened] = useState<StatusJumpTarget | null>(null)
  const cardSlots = referenceCardSlots(race, roster)
  const consumedCount = cardSlots.filter(({ key }) => isCardConsumed(roster, key)).length

  /** '유닛 상세' 버튼으로 띄우는 유닛 카드 전체 모달 */
  const [detail, setDetail] = useState<{ entryId: string } | null>(null)
  const [abilityDetail, setAbilityDetail] = useState<AbilitySelectionRef | null>(null)
  const [diceOpen, setDiceOpen] = useState(false)

  const detailContent = (() => {
    if (!detail) return null

    const entry = roster.units.find((e) => e.id === detail.entryId)
    const unit = entry ? findUnit(race, entry.unitId) : undefined
    if (!entry || !unit) return null

    return {
      title: localize(unit.name, lang),
      node: (
        <UnitCardView
          unit={unit}
          resourceLabel={race.resourceLabel.abbr}
          abilitiesOverride={unitActiveAbilities(unit, entry)}
          squadHighlightIndex={entry.squadTierIndex}
          onSelectAbility={(ability) =>
            setAbilityDetail(
              abilitySelectionRefFor(unit, ability, {
                sourceId: unit.id,
                sourceLabel: localize(unit.name, lang),
                unitType: unit.type,
                entryId: entry.id,
                localize: (rule) => localize(rule, lang),
                interactive: false,
              }),
            )
          }
        />
      ),
    }
  })()

  return (
    <div
      className="game-ref-page"
      style={{ '--pane-color': RACE_THEME_COLORS[race.id] } as CSSProperties}
    >
      <div className="game-ref-top-bar">
        <div className="game-ref-header">
          <div className="game-ref-header-title">
            <span className="game-ref-header-name">{roster.name}</span>
            <span className="game-ref-header-race">{t(raceNameLabel(race.name, 'ko'), race.name)}</span>
          </div>
          <div className="game-ref-header-actions">
            <button type="button" className="btn dice-open-btn" onClick={() => setDiceOpen(true)} aria-label={t('주사위', 'Dice')} title={t('주사위', 'Dice')}>
              <DiceIcon />
            </button>
            {/* 상대 전용 로스터(공유 링크로 받은 것)에는 내 메모가 없다 */}
            {!roster.opponentOnly && <RosterMemoButton roster={roster} />}
            {/* 반응형 능력·시점 효과·은신 유닛 모아 보기 (상대를 정했으면 상대 것도 탭으로) */}
            {!roster.opponentOnly && <AlertsButton races={races} race={race} roster={roster} />}
            {/* 한 게임의 진행 기록(유닛 스폰/사망, 카드 소모)을 모두 지운다 */}
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (window.confirm(
                    t(
                      '이번 게임의 플레이 기록(유닛 전개/파괴, 카드 소모, 임무·전장, 라운드·승점)을 모두 초기화할까요?',
                      'Reset all play records for this game (unit spawns/deaths, used cards, mission & deployment, round & VP)?',
                    ),
                  )) {
                  store.resetGameState(roster.id)
                }
              }}
            >
              {t('초기화', 'Reset')}
            </button>
            {actions}
          </div>
        </div>
        {subBar ?? <ScenarioBar races={races} roster={roster} />}
        {showScore && <GameScoreBar races={races} race={race} roster={roster} />}
      </div>

      {/*
        위쪽은 유닛 버튼 격자(남는 높이를 다 쓰고 따로 스크롤), 아래 일부는 전술 카드 버튼 격자(높이 제한, 따로 스크롤).
        버튼을 누르면 그 항목을 창으로 띄운다
      */}
      <section className="game-ref-units">
        <div className="game-ref-section-title game-ref-section-title-with-action game-ref-area-header">
          <span className="game-ref-section-title-text">
            {t('유닛', 'Units')} ({roster.units.length})
          </span>
          <SupplySummary race={race} roster={roster} />
        </div>
        <UnitButtonGrid race={race} roster={roster} onOpen={setOpened} />
      </section>

      {cardSlots.length > 0 && (
        <section className="game-ref-cards-area">
          <div className="game-ref-section-title game-ref-section-title-with-action game-ref-area-header">
            <span className="game-ref-section-title-text">{t('전술 카드', 'Tactical Cards')}</span>
            <span className="game-ref-area-header-right">
              <ResourceSummary race={race} roster={roster} />
              {/* 소모한 카드가 있을 때만 (없으면 누를 일이 없다) */}
              {consumedCount > 0 && <RestoreAllButton roster={roster} consumedCount={consumedCount} />}
            </span>
          </div>
          <CardButtonGrid race={race} roster={roster} onOpen={setOpened} />
        </section>
      )}

      {opened && (
        <GameReferenceItemModal
          race={race}
          roster={roster}
          target={opened}
          onClose={() => setOpened(null)}
          onShowUnitDetail={(entryId) => setDetail({ entryId })}
          onSelectAbility={setAbilityDetail}
        />
      )}

      {diceOpen && <DiceHelperModal onClose={() => setDiceOpen(false)} races={races} roster={roster} />}
      {detailContent && (
        <Modal title={detailContent.title} onClose={() => setDetail(null)}>
          {detailContent.node}
        </Modal>
      )}

      {abilityDetail?.kind === 'ability' && (
        <AbilityDetailModal
          detail={abilityDetail}
          onClose={() => setAbilityDetail(null)}
          roster={roster}
          race={race}
          resourceLabel={race.resourceLabel.abbr}
          readOnly
          onSelectAbility={setAbilityDetail}
        />
      )}
      {abilityDetail?.kind === 'weapon-summary' && (
        <WeaponSummaryModal
          detail={abilityDetail}
          onClose={() => setAbilityDetail(null)}
          roster={roster}
          race={race}
          onSelectAbility={setAbilityDetail}
        />
      )}
    </div>
  )
}

/** 나란히 보기 버튼을 보여주는 화면 폭. 반으로 나눠도 각 칸이 휴대폰 화면 정도는 되는 폭이다 */
const DUO_MEDIA = '(min-width: 1000px)'
const DUO_STORAGE_KEY = 'tmg-play-duo'

/** 나란히 보기 설정. 이 기기에만 기억한다 (로스터 데이터가 아니라 화면 배치 설정이라 동기화하지 않는다) */
type DuoPrefs = {
  /** 오른쪽(기본)에 함께 띄울 로스터. null이면 나란히 보기를 끈 상태 */
  partnerId: string | null
  /** true면 나중에 띄운 로스터를 왼쪽, 지금 로스터를 오른쪽에 둔다 */
  swapped: boolean
}

function loadDuoPrefs(): DuoPrefs {
  try {
    const parsed = JSON.parse(readLocalPref(DUO_STORAGE_KEY) ?? 'null')
    if (parsed && typeof parsed === 'object') {
      return {
        partnerId: typeof parsed.partnerId === 'string' ? parsed.partnerId : null,
        swapped: parsed.swapped === true,
      }
    }
  } catch {
    // 손상된 값이면 기본값으로 시작한다
  }
  return { partnerId: null, swapped: false }
}

/**
 * 플레이 모드 화면. 평소에는 지금 로스터 하나를 보여준다.
 * 가로로 넓은 화면(태블릿 가로 모드 등)에서는 '나란히 보기'로 다른 로스터 하나를 골라 좌우로 함께 띄울 수 있다
 * (튜토리얼처럼 기기 한 대로 두 사람이 게임할 때). 각 칸은 따로 스크롤한다.
 */
export function GameReferencePage({
  races,
  race,
  roster,
  onClose,
}: {
  races: RaceData[]
  race: RaceData
  roster: Roster
  onClose: () => void
}) {
  const t = useT()
  const store = useRosterStore()
  const wide = useMediaQuery(DUO_MEDIA)
  const [prefs, setPrefs] = useState<DuoPrefs>(loadDuoPrefs)
  const [pickerOpen, setPickerOpen] = useState(false)

  useEffect(() => {
    writeLocalPref(DUO_STORAGE_KEY, JSON.stringify(prefs))
  }, [prefs])

  const opponent = useOpponent(races, roster)
  /** 좁은 화면에서 'VS 상대'를 눌러 상대 로스터를 보고 있는지 */
  const [viewOpponent, setViewOpponent] = useState(false)

  /** 함께 띄울 수 있는 로스터: 지금 로스터가 아니고 종족을 고른 로스터. 상대로 정한 로스터를 맨 앞에 둔다 */
  const candidates = store.rosters
    .flatMap((r) => {
      const rRace = races.find((x) => x.id === r.raceId)
      const pickable = !r.opponentOnly || r.id === roster.opponentRosterId
      return r.id !== roster.id && pickable && rRace ? [{ roster: r, race: rRace }] : []
    })
    .sort((a, b) => Number(b.roster.id === roster.opponentRosterId) - Number(a.roster.id === roster.opponentRosterId))

  /** 넓은 화면이면 상대를 나란히 띄우고, 좁으면 화면을 상대 로스터로 바꾼다 */
  const showOpponent = () => {
    if (!opponent) return
    if (wide) setPrefs((p) => ({ ...p, partnerId: opponent.roster.id }))
    else setViewOpponent(true)
  }
  const subBarOf = (r: Roster) => (
    <div className="game-ref-subbar">
      <ScenarioBar races={races} roster={r} />
      <OpponentBar races={races} roster={r} onShowOpponent={showOpponent} />
    </div>
  )
  const partner = candidates.find((c) => c.roster.id === prefs.partnerId)
  // 화면이 좁아지면(세로로 돌리는 등) 설정은 그대로 두고 지금 로스터만 보여준다
  const duoActive = wide && partner !== undefined

  const picker = pickerOpen && (
    <Modal title={t('함께 볼 로스터 고르기', 'Choose a roster to show alongside')} onClose={() => setPickerOpen(false)} className="modal-panel-narrow">
      {candidates.length === 0 ? (
        <div className="game-ref-empty">
          {t(
            '함께 볼 로스터가 없습니다. 로스터를 하나 더 만들고 종족을 골라 주세요.',
            'There is no other roster to show. Create another roster and choose its race first.',
          )}
        </div>
      ) : (
        <ul className="game-ref-list">
          {candidates.map((c) => (
            <li key={c.roster.id}>
              <button
                type="button"
                className={`game-ref-item game-ref-duo-option ${c.roster.id === prefs.partnerId ? 'game-ref-duo-option-active' : ''}`}
                style={{ '--pane-color': RACE_THEME_COLORS[c.race.id] } as CSSProperties}
                onClick={() => {
                  setPrefs((p) => ({ ...p, partnerId: c.roster.id }))
                  setPickerOpen(false)
                }}
              >
                <span className="game-ref-item-name">{c.roster.name}</span>
                <span className="game-ref-header-race">{t(raceNameLabel(c.race.name, 'ko'), c.race.name)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )

  if (!duoActive) {
    const viewing = viewOpponent && opponent ? opponent : null
    return (
      <>
        <GameReferencePane
          key={viewing ? viewing.roster.id : roster.id}
          races={races}
          race={viewing ? viewing.race : race}
          roster={viewing ? viewing.roster : roster}
          showScore={!viewing}
          subBar={
            viewing ? (
              <OpponentViewBar races={races} me={roster} onBack={() => setViewOpponent(false)} />
            ) : (
              subBarOf(roster)
            )
          }
          actions={
            <>
              {wide && (
                <button type="button" className="btn" onClick={() => setPickerOpen(true)}>
                  {t('나란히 보기', 'Side by side')}
                </button>
              )}
              <button type="button" className="btn btn-danger" onClick={onClose}>
                {t('닫기', 'Close')}
              </button>
            </>
          }
        />
        {picker}
      </>
    )
  }

  const panes = [{ race, roster }, partner]
  if (prefs.swapped) panes.reverse()

  return (
    <div className="game-ref-duo">
      <div className="game-ref-duo-bar">
        <span className="game-ref-duo-title">{t('나란히 보기', 'Side by side')}</span>
        <div className="game-ref-header-actions">
          <button type="button" className="btn" onClick={() => setPrefs((p) => ({ ...p, swapped: !p.swapped }))}>
            {t('좌우 바꾸기', 'Swap sides')}
          </button>
          <button type="button" className="btn" onClick={() => setPickerOpen(true)}>
            {t('다른 로스터 고르기', 'Change roster')}
          </button>
          <button type="button" className="btn" onClick={() => setPrefs((p) => ({ ...p, partnerId: null }))}>
            {t('나란히 보기 끄기', 'Exit side by side')}
          </button>
          <button type="button" className="btn btn-danger" onClick={onClose}>
            {t('닫기', 'Close')}
          </button>
        </div>
      </div>
      <div className="game-ref-duo-panes">
        {panes.map((p) => (
          <GameReferencePane
            key={p.roster.id}
            races={races}
            race={p.race}
            roster={p.roster}
            subBar={p.roster.id === roster.id ? subBarOf(roster) : undefined}
          />
        ))}
      </div>
      {picker}
    </div>
  )
}
