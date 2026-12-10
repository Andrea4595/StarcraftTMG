import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { RaceData, Roster } from '../../types'
import { RACE_THEME_COLORS } from '../raceThemeColor'
import { abilitySelectionRefFor, findUnit, unitActiveAbilities } from '../rosterCalc'
import { useLang, localize, useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import { Modal } from './Modal'
import { GameReferenceCardsView } from './GameReferenceCardsView'
import { GameStatusPanel, sameTarget, type StatusJumpTarget } from './GameStatusPanel'
import { AbilityDetailModal } from './AbilityDetailModal'
import { WeaponSummaryModal } from './WeaponSummaryModal'
import type { AbilitySelectionRef } from './AbilityChipsRow'
import { UnitCardView } from '../../components/card/UnitCardView'
import '../gameReference.css'

/** 상태 패널에서 고른 버블: 유닛 또는 전술/팩션 카드. 그 정보가 상태 패널 아래 정보 칸에 나온다 */
export type ReferenceDetailTarget = StatusJumpTarget

/** 정보 칸이 보여주는 쪽: 전술/팩션 카드 또는 유닛 */
export type ReferenceTab = 'tactical' | 'units'

function GameReferencePane({
  race,
  roster,
  actions,
}: {
  race: RaceData
  roster: Roster
  /** 헤더 오른쪽 '초기화' 버튼 뒤에 붙는 버튼들 (한 로스터만 볼 때의 나란히 보기/닫기) */
  actions?: ReactNode
}) {
  const { lang } = useLang()
  const t = useT()
  const store = useRosterStore()
  /** 상태 패널에서 고른 버블. 같은 버블을 다시 누르면 선택을 푼다 */
  const [selected, setSelected] = useState<ReferenceDetailTarget | null>(null)
  function toggleSelected(target: ReferenceDetailTarget) {
    setSelected((cur) => (cur && sameTarget(cur, target) ? null : target))
  }

  /** '유닛 상세' 버튼으로 띄우는 유닛 카드 전체 모달 */
  const [detail, setDetail] = useState<{ entryId: string } | null>(null)
  const [abilityDetail, setAbilityDetail] = useState<AbilitySelectionRef | null>(null)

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
            <span className="game-ref-header-race">{race.name}</span>
          </div>
          <div className="game-ref-header-actions">
            {/* 한 게임의 진행 기록(유닛 스폰/사망, 카드 소모)을 모두 지운다 */}
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (window.confirm(
                    t(
                      '이번 게임의 플레이 기록(유닛 스폰/사망, 카드 소모)을 모두 초기화할까요?',
                      'Reset all play records for this game (unit spawns/deaths, used cards)?',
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
        {/* 서플/자원 현황: 상단 고정 바에 붙어 어느 탭에서든, 스크롤해도 항상 보인다 */}
        <GameStatusPanel race={race} roster={roster} selected={selected} onSelect={toggleSelected} />
      </div>

      <div className="game-ref-body">
        <GameReferenceCardsView
          race={race}
          roster={roster}
          selected={selected}
          onShowUnitDetail={(entryId) => setDetail({ entryId })}
          onSelectAbility={setAbilityDetail}
        />
      </div>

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
    const parsed = JSON.parse(localStorage.getItem(DUO_STORAGE_KEY) ?? 'null')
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

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = () => setMatches(mql.matches)
    onChange()
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [query])
  return matches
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
    localStorage.setItem(DUO_STORAGE_KEY, JSON.stringify(prefs))
  }, [prefs])

  /** 함께 띄울 수 있는 로스터: 지금 로스터가 아니고 종족을 고른 로스터 */
  const candidates = store.rosters.flatMap((r) => {
    const rRace = races.find((x) => x.id === r.raceId)
    return r.id !== roster.id && rRace ? [{ roster: r, race: rRace }] : []
  })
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
                <span className="game-ref-header-race">{c.race.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )

  if (!duoActive) {
    return (
      <>
        <GameReferencePane
          race={race}
          roster={roster}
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
          <GameReferencePane key={p.roster.id} race={p.race} roster={p.roster} />
        ))}
      </div>
      {picker}
    </div>
  )
}
