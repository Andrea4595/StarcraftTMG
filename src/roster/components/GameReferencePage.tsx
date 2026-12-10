import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { RaceData, Roster } from '../../types'
import { RACE_THEME_COLORS } from '../raceThemeColor'
import { abilitySelectionRefFor, findUnit, unitActiveAbilities } from '../rosterCalc'
import { useLang, localize, useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import { Modal } from './Modal'
import { GameReferenceCardsView } from './GameReferenceCardsView'
import { GameStatusPanel, cardAnchorId, spawnAnchorId, type StatusJumpTarget } from './GameStatusPanel'
import { AbilityDetailModal } from './AbilityDetailModal'
import { WeaponSummaryModal } from './WeaponSummaryModal'
import type { AbilitySelectionRef } from './AbilityChipsRow'
import { UnitCardView } from '../../components/card/UnitCardView'
import '../gameReference.css'

/** 플레이 모드 카드 목록에서 상세 모달을 띄울 수 있는 건 유닛뿐이다 (택티컬/팩션 카드는 클릭해도
 *  아무 반응이 없다 — 어빌리티 칩만으로 필요한 정보가 다 보여서, 카드 자체를 눌러 여는 상세 모달은
 *  더 이상 필요 없다) */
export type ReferenceDetailTarget = { kind: 'unit'; entryId: string }

/** 좁은 화면에서 택티컬 카드/유닛 중 어느 쪽을 보여줄지. 넓은 화면에서는 두 열로 둘 다 보여서 쓰이지 않는다 */
export type ReferenceTab = 'tactical' | 'units'

function GameReferencePane({
  race,
  roster,
  duo = false,
  actions,
}: {
  race: RaceData
  roster: Roster
  /** 나란히 보기의 한 칸이면 true: 칸이 따로 스크롤한다 */
  duo?: boolean
  /** 헤더 오른쪽 '초기화' 버튼 뒤에 붙는 버튼들 (한 로스터만 볼 때의 나란히 보기/닫기) */
  actions?: ReactNode
}) {
  const { lang } = useLang()
  const t = useT()
  const store = useRosterStore()
  const [tab, setTab] = useState<ReferenceTab>('units')
  /**
   * 좁은 화면에서 탭마다 마지막 스크롤 위치. 탭을 떠날 때 저장했다가 돌아오면 복원해, 탭을 오가며
   * 보던 위치를 잃지 않게 한다. 한 번도 안 본 탭은 맨 위에서 시작한다. 이 화면을 닫으면 잊는다.
   */
  const tabScrollRef = useRef<Record<ReferenceTab, number>>({ tactical: 0, units: 0 })

  /** 나란히 보기에서는 칸 자신이, 아니면 페이지 전체가 스크롤한다 */
  const paneRef = useRef<HTMLDivElement>(null)

  function switchTab(next: ReferenceTab) {
    if (next === tab) return
    tabScrollRef.current[tab] = duo ? (paneRef.current?.scrollTop ?? 0) : window.scrollY
    setTab(next)
  }

  // 새 탭의 내용이 그려진 직후, 화면에 나타나기 전에 스크롤을 옮겨야 깜빡임 없이 복원된다
  const isFirstRender = useRef(true)
  useLayoutEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }
    if (duo) paneRef.current?.scrollTo(0, tabScrollRef.current[tab])
    else window.scrollTo(0, tabScrollRef.current[tab])
  }, [tab, duo])
  /**
   * 상태 패널의 유닛 버블/전술 칩을 누르면 그 탭(유닛/전술)으로 넘어가 해당 항목으로 스크롤한다. 탭 전환 시 스크롤
   * 복원(위의 useLayoutEffect)이 먼저 끝난 뒤에 스크롤해야 하므로, 이동할 항목을 기억해 뒀다가 그린 뒤(useEffect)에
   * 옮긴다. 같은 항목을 다시 눌러도 동작하도록 매번 새 객체로 둔다.
   */
  const [jumpTarget, setJumpTarget] = useState<{ anchorId: string } | null>(null)
  function jumpTo(target: StatusJumpTarget) {
    if (target.kind === 'card') {
      switchTab('tactical')
      setJumpTarget({ anchorId: cardAnchorId(roster.id, target.key) })
    } else {
      switchTab('units')
      setJumpTarget({ anchorId: spawnAnchorId(target.entryId) })
    }
  }
  const topBarRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!jumpTarget) return
    const el = document.getElementById(jumpTarget.anchorId)
    if (!el) return
    // 항목 맨 위(이름)가 보이도록 위에서부터 맞춘다. 상단 고정 바가 같은 스크롤 영역 위에 떠 있는 경우(좁은 화면,
    // 나란히 보기)에는 그 높이만큼 비워 두어 바 밑에 가려지지 않게 한다. 넓은 화면은 열이 바 아래에서 따로 스크롤한다
    const barOverlaps = duo || !window.matchMedia('(min-width: 900px)').matches
    const offset = (barOverlaps ? (topBarRef.current?.offsetHeight ?? 0) : 0) + 8
    el.style.scrollMarginTop = `${offset}px`
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [jumpTarget, duo])

  const [detail, setDetail] = useState<ReferenceDetailTarget | null>(null)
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
      ref={paneRef}
      className="game-ref-page"
      style={{ '--pane-color': RACE_THEME_COLORS[race.id] } as CSSProperties}
    >
      <div className="game-ref-top-bar" ref={topBarRef}>
        <div className="game-ref-header">
          <div className="game-ref-header-title">
            <span className="game-ref-header-name">{roster.name}</span>
            <span className="game-ref-header-race">{race.name}</span>
            <div className="game-ref-tabs">
              <button
                type="button"
                className={`game-ref-tab ${tab === 'tactical' ? 'game-ref-tab-active' : ''}`}
                onClick={() => switchTab('tactical')}
              >
                {t('전술', 'Tactical')}
              </button>
              <button
                type="button"
                className={`game-ref-tab ${tab === 'units' ? 'game-ref-tab-active' : ''}`}
                onClick={() => switchTab('units')}
              >
                {t('유닛', 'Units')}
              </button>
            </div>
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
        <GameStatusPanel race={race} roster={roster} onJump={jumpTo} />
      </div>

      <div className="game-ref-body">
        <GameReferenceCardsView race={race} roster={roster} tab={tab} onSelect={setDetail} onSelectAbility={setAbilityDetail} />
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
 * (튜토리얼처럼 기기 한 대로 두 사람이 게임할 때). 각 칸은 따로 스크롤하고, 좁은 화면처럼 전술/유닛 탭으로 본다.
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
          <GameReferencePane key={p.roster.id} race={p.race} roster={p.roster} duo />
        ))}
      </div>
      {picker}
    </div>
  )
}
