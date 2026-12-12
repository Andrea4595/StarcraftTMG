import { useState, type CSSProperties } from 'react'
import type { RaceData, Roster } from '../../types'
import {
  COLOR_LABEL,
  findBattlefieldCard,
  findMissionCard,
  scaleForMineralCap,
  type EngagementScale,
  type PlayerColor,
} from '../../data/scenario'
import { useLocalize, useT } from '../../LangContext'
import { raceNameLabel } from '../../components/card/gameTerms'
import { RACE_THEME_COLORS } from '../raceThemeColor'
import { useRosterStore } from '../RosterContext'
import { Modal } from './Modal'
import { ScenarioDetailModal, ScenarioPickList, type ScenarioDetail, type ScenarioKind } from './ScenarioCardsSection'
import { BattlefieldCardView, MissionCardView } from './ScenarioViews'
import { ScenarioIcon } from './scenarioIcons'
import { BigDie, DiceIcon } from './DiceHelperModal'

type Owner = 'me' | 'op'
type Step = 'opponent' | 'setup' | 'mission' | 'battlefield' | 'done'
const d6 = () => Math.floor(Math.random() * 6) + 1

type DieRoll = { value: number | null; id: number }

/** 굴림 대결(기본 규칙서 3.2) 주사위 칸. 굴린 결과만 그리고, 굴리기는 부모가 한다 (승자를 바로 골라 주려고) */
function SetupRollOff({
  rolls,
  who,
  onRoll,
}: {
  rolls: [DieRoll, DieRoll]
  who: (o: Owner) => string
  /** 0 = 나, 1 = 상대 */
  onRoll: (which: 0 | 1) => void
}) {
  const t = useT()
  const owners: Owner[] = ['me', 'op']
  const [a, b] = rolls.map((r) => r.value)
  const result =
    a === null || b === null
      ? t('각자 자기 주사위를 눌러 굴리세요.', 'Each player taps their die to roll.')
      : a === b
        ? t('동점이에요. 각자 다시 굴리세요.', 'Tie. Each player rolls again.')
        : t(`${who(a > b ? 'me' : 'op')} 승`, `${who(a > b ? 'me' : 'op')} win${a > b ? '' : 's'}`)
  return (
    <div className="scenario-rolloff">
      <div className="dice-rolloff-row">
        {owners.map((o, i) => (
          <div key={o} className="dice-rolloff-player">
            <BigDie
              key={rolls[i].id}
              value={rolls[i].value}
              color={o === 'me' ? 'var(--accent)' : '#64748b'}
              label={who(o)}
              onRoll={() => onRoll(i as 0 | 1)}
            />
            <span className="dice-rolloff-name">{who(o)}</span>
          </div>
        ))}
      </div>
      <p className="scenario-rolloff-result">{result}</p>
    </div>
  )
}

const STEPS: Step[] = ['opponent', 'setup', 'mission', 'battlefield', 'done']

/** 드래프트 한 줄(임무 또는 전장)의 진행 상태. 카드 키는 `${owner}:${id}` (두 플레이어가 같은 카드를 가져올 수 있다) */
interface DraftRow {
  removed: string[]
  picked: string | null
}

const keyOf = (owner: Owner, id: string) => `${owner}:${id}`
const idOfKey = (key: string) => key.slice(key.indexOf(':') + 1)

/**
 * 플레이 모드의 '게임 준비': 기본 규칙서 9.2 임무 선택 및 드래프트를 순서대로 진행한다.
 * 1) 상대 카드(다른 로스터에서 불러오거나 직접 고르기) 2) 굴림 대결 승자가 정한 색상과 선정권
 * 3) 임무 드래프트: 선정권이 없는 쪽이 2장 제거 → 선정권을 가진 쪽이 남은 2장 중 1장 4) 전장 드래프트(같은 방식) 5) 결과
 */
export function ScenarioDraftModal({
  races,
  roster,
  onClose,
}: {
  races: RaceData[]
  roster: Roster
  onClose: () => void
}) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()
  const scale: EngagementScale = scaleForMineralCap(roster.mineralCap)
  const myMissions = roster.missionCardIds ?? []
  const myBattlefields = roster.battlefieldCardIds ?? []
  const ready = myMissions.length === 2 && myBattlefields.length === 2

  const [step, setStep] = useState<Step>('opponent')
  const [opMissions, setOpMissions] = useState<string[]>([])
  const [opBattlefields, setOpBattlefields] = useState<string[]>([])
  const [opSource, setOpSource] = useState<string | null>(null)
  /** 굴림 대결에서 이긴 쪽, 그쪽이 고른 색상, 그쪽이 고른 선정권(임무 드래프트 또는 전장 드래프트) */
  const [winner, setWinner] = useState<Owner | null>(null)
  const [winnerColor, setWinnerColor] = useState<PlayerColor | null>(null)
  const [winnerControl, setWinnerControl] = useState<ScenarioKind | null>(null)
  /** 굴림 대결 주사위 결과. 주사위 버튼을 누르기 전에는 null (주사위 칸을 띄우지 않는다) */
  const [rolloff, setRolloff] = useState<[DieRoll, DieRoll] | null>(null)
  const [missionRow, setMissionRow] = useState<DraftRow>({ removed: [], picked: null })
  const [battlefieldRow, setBattlefieldRow] = useState<DraftRow>({ removed: [], picked: null })
  const [detail, setDetail] = useState<ScenarioDetail | null>(null)

  /** 상대 카드로 불러올 수 있는 로스터: 지금 로스터가 아니고 임무 2장·전장 2장을 다 고른 로스터 */
  const candidates = store.rosters.filter(
    (r) => r.id !== roster.id && (r.missionCardIds ?? []).length === 2 && (r.battlefieldCardIds ?? []).length === 2,
  )

  /** 상대 카드를 목록에서 직접 고르는 칸. 불러올 로스터가 없으면 처음부터 펼친다 */
  const [manualOpen, setManualOpen] = useState(candidates.length === 0)

  const who = (o: Owner) => (o === 'me' ? t('나', 'You') : t('상대', 'Opponent'))
  const other = (o: Owner): Owner => (o === 'me' ? 'op' : 'me')
  /** 굴림 대결 주사위를 굴리고, 승패가 나면 승자를 고른다 (동점이면 그대로 두고 다시 굴리게 한다) */
  const rollOff = (which: 0 | 1) => {
    const prev: [DieRoll, DieRoll] = rolloff ?? [
      { value: null, id: 0 },
      { value: null, id: 0 },
    ]
    const next = prev.map((r, i) => (which === i ? { value: d6(), id: r.id + 1 } : r)) as [DieRoll, DieRoll]
    setRolloff(next)
    const [a, b] = next.map((r) => r.value)
    if (a !== null && b !== null && a !== b) {
      const o: Owner = a > b ? 'me' : 'op'
      if (winner !== o) resetDraftRows()
      setWinner(o)
    }
  }
  const otherColor = (c: PlayerColor): PlayerColor => (c === 'red' ? 'blue' : 'red')
  /** 내 색상과 임무 선정권을 가진 쪽 (전장 선정권은 다른 쪽) */
  const color: PlayerColor | null =
    winner && winnerColor ? (winner === 'me' ? winnerColor : otherColor(winnerColor)) : null
  const missionControl: Owner | null =
    winner && winnerControl ? (winnerControl === 'mission' ? winner : other(winner)) : null

  const missionName = (id: string) => {
    const c = findMissionCard(id)
    return c ? localize(c.name) : id
  }
  const battlefieldName = (id: string) => {
    const c = findBattlefieldCard(id)
    return c ? localize(c.sides[scale].name) : id
  }

  const resetDraftRows = () => {
    setMissionRow({ removed: [], picked: null })
    setBattlefieldRow({ removed: [], picked: null })
  }

  const draftStep = (kind: ScenarioKind) => {
    const control: Owner = kind === 'mission' ? missionControl! : other(missionControl!)
    const remover = other(control)
    const row = kind === 'mission' ? missionRow : battlefieldRow
    const setRow = kind === 'mission' ? setMissionRow : setBattlefieldRow
    const entries: { key: string; owner: Owner; id: string }[] = [
      ...(kind === 'mission' ? myMissions : myBattlefields).map((id) => ({
        key: keyOf('me', id),
        owner: 'me' as Owner,
        id,
      })),
      ...(kind === 'mission' ? opMissions : opBattlefields).map((id) => ({
        key: keyOf('op', id),
        owner: 'op' as Owner,
        id,
      })),
    ]
    const removing = row.removed.length < 2
    const name = kind === 'mission' ? missionName : battlefieldName
    const kindLabel = kind === 'mission' ? t('임무 카드', 'Mission Card') : t('전장 카드', 'Deployment Card')
    return (
      <>
        <div className="scenario-draft-instruction">
          {removing
            ? t(
                `${who(remover)}: ${kindLabel} 2장을 빼세요 (${row.removed.length}/2)`,
                `${who(remover)}: remove 2 ${kindLabel}s (${row.removed.length}/2)`,
              )
            : t(`${who(control)}: 남은 2장 중 1장을 고르세요`, `${who(control)}: choose 1 of the remaining 2`)}
        </div>
        <div className="scenario-draft-sub">
          {t(
            `${who(control)}에게 ${kind === 'mission' ? '임무' : '전장'} 선정권이 있습니다. 카드 이름을 누르면 내용을 볼 수 있어요.`,
            `${who(control)} ${control === 'me' ? 'have' : 'has'} ${kind === 'mission' ? 'Mission' : 'Deployment'} Draft control. Tap a card name to read it.`,
          )}
        </div>
        <ul className="scenario-draft-list">
          {entries.map((e) => {
            const isRemoved = row.removed.includes(e.key)
            const isPicked = row.picked === e.key
            const selectable = removing ? true : !isRemoved
            return (
              <li
                key={e.key}
                className={`scenario-draft-item ${isRemoved ? 'scenario-draft-item-removed' : ''} ${isPicked ? 'scenario-draft-item-picked' : ''}`}
              >
                <span className={`scenario-owner-tag scenario-owner-tag-${e.owner}`}>{who(e.owner)}</span>
                <button type="button" className="scenario-draft-name" onClick={() => setDetail({ kind, id: e.id })}>
                  <ScenarioIcon kind={kind} id={e.id} scale={scale} />
                  {name(e.id)}
                </button>
                <button
                  type="button"
                  className={`btn scenario-draft-action ${isPicked ? 'scenario-draft-action-picked' : ''}`}
                  disabled={!selectable}
                  onClick={() => {
                    if (removing) {
                      setRow({
                        removed: isRemoved ? row.removed.filter((k) => k !== e.key) : [...row.removed, e.key],
                        picked: null,
                      })
                    } else if (isRemoved) {
                      // 고르는 단계에서 제거한 카드를 누르면 제거를 되돌린다
                      setRow({ removed: row.removed.filter((k) => k !== e.key), picked: null })
                    } else {
                      setRow({ ...row, picked: isPicked ? null : e.key })
                    }
                  }}
                >
                  {removing
                    ? isRemoved
                      ? t('되돌리기', 'Undo')
                      : t('빼기', 'Remove')
                    : isPicked
                      ? t('선택됨', 'Chosen')
                      : t('고르기', 'Choose')}
                </button>
              </li>
            )
          })}
        </ul>
        {!removing && (
          <button
            type="button"
            className="btn scenario-draft-undo"
            onClick={() => setRow({ removed: [], picked: null })}
          >
            {t('빼기부터 다시', 'Redo removals')}
          </button>
        )}
      </>
    )
  }

  const body = (() => {
    if (!ready) {
      return (
        <div className="scenario-draft-empty">
          {t(
            `먼저 로스터 편집 화면 맨 아래 '임무·전장 카드'에서 임무 카드 2장과 전장 카드 2장을 골라 주세요. (지금 임무 ${myMissions.length}장, 전장 ${myBattlefields.length}장)`,
            `First choose 2 Mission Cards and 2 Deployment Cards under 'Mission & Deployment' at the bottom of the roster editor. (Now: ${myMissions.length} mission, ${myBattlefields.length} deployment)`,
          )}
        </div>
      )
    }
    switch (step) {
      case 'opponent':
        return (
          <>
            <div className="scenario-draft-instruction">{t('상대가 가져온 카드', "Opponent's cards")}</div>
            <div className="scenario-draft-sub">
              {t(
                '각 플레이어는 임무 카드 2장과 전장 카드 2장을 가져옵니다. 상대 로스터를 불러오거나 직접 고르세요.',
                'Each player brings 2 Mission Cards and 2 Deployment Cards. Load them from a roster or choose them here.',
              )}
            </div>
            {candidates.length > 0 && (
              <ul className="scenario-draft-rosters">
                {candidates.map((r) => {
                  const rRace = races.find((x) => x.id === r.raceId)
                  return (
                    <li key={r.id}>
                      <button
                        type="button"
                        className={`scenario-draft-roster ${opSource === r.id ? 'scenario-draft-roster-on' : ''}`}
                        style={{ '--pane-color': rRace ? RACE_THEME_COLORS[rRace.id] : undefined } as CSSProperties}
                        onClick={() => {
                          setOpSource(r.id)
                          setOpMissions(r.missionCardIds ?? [])
                          setOpBattlefields(r.battlefieldCardIds ?? [])
                          resetDraftRows()
                        }}
                      >
                        <span className="scenario-draft-roster-name">
                          {r.name}
                          {rRace && (
                            <span className="game-ref-header-race">
                              {t(raceNameLabel(rRace.name, 'ko'), rRace.name)}
                            </span>
                          )}
                        </span>
                        <span className="scenario-draft-roster-cards">
                          {(r.missionCardIds ?? []).map((id) => (
                            <span key={`m-${id}`} className="scenario-draft-roster-card">
                              <ScenarioIcon kind="mission" id={id} scale={scale} size={14} />
                              {missionName(id)}
                            </span>
                          ))}
                          {(r.battlefieldCardIds ?? []).map((id) => (
                            <span key={`b-${id}`} className="scenario-draft-roster-card">
                              <ScenarioIcon kind="battlefield" id={id} scale={scale} size={14} />
                              {battlefieldName(id)}
                            </span>
                          ))}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            {!manualOpen ? (
              <button type="button" className="btn scenario-draft-manual-toggle" onClick={() => setManualOpen(true)}>
                {t('또는 직접 고르기', 'Or choose here')}
              </button>
            ) : (
              <>
                <div className="scenario-draft-manual-title">{t('직접 고르기', 'Choose here')}</div>
                <div className="scenario-draft-manual-label">
                  {t('임무 카드', 'Mission Cards')} ({opMissions.length}/2)
                </div>
                <ScenarioPickList
                  kind="mission"
                  scale={scale}
                  selected={opMissions}
                  onChange={(ids) => {
                    setOpSource(null)
                    setOpMissions(ids)
                    resetDraftRows()
                  }}
                />
                <div className="scenario-draft-manual-label">
                  {t('전장 카드', 'Deployment Cards')} ({opBattlefields.length}/2)
                </div>
                <ScenarioPickList
                  kind="battlefield"
                  scale={scale}
                  selected={opBattlefields}
                  onChange={(ids) => {
                    setOpSource(null)
                    setOpBattlefields(ids)
                    resetDraftRows()
                  }}
                />
              </>
            )}
          </>
        )
      case 'setup':
        return (
          <>
            <div className="scenario-draft-instruction">{t('굴림 대결 승자의 선택', 'Roll-off winner chooses')}</div>
            <div className="scenario-draft-sub">
              {t(
                '굴림 대결에서 이긴 플레이어가 색상(적색/청색)을 정하고, 임무 드래프트와 전장 드래프트 중 하나의 선정권을 고릅니다. 다른 쪽 선정권은 상대가 가집니다.',
                'The Roll-Off winner declares Red or Blue, then chooses to control either the Mission Draft or the Deployment Draft. The opponent controls the other.',
              )}
            </div>
            <div className="scenario-draft-field">
              <span className="scenario-draft-field-label">{t('굴림 대결 승자', 'Roll-off winner')}</span>
              <div className="scenario-draft-field-controls">
                <button
                  type="button"
                  className="btn scenario-rolloff-btn"
                  aria-label={t('주사위로 굴림 대결', 'Roll off with dice')}
                  title={t('주사위로 굴림 대결', 'Roll off with dice')}
                  aria-pressed={rolloff !== null}
                  onClick={() =>
                    setRolloff(
                      rolloff
                        ? null
                        : [
                            { value: null, id: 0 },
                            { value: null, id: 0 },
                          ],
                    )
                  }
                >
                  <DiceIcon />
                </button>
                <div className="scenario-seg">
                  {(['me', 'op'] as const).map((o) => (
                    <button
                      key={o}
                      type="button"
                      className={`scenario-seg-btn ${winner === o ? 'scenario-seg-btn-on' : ''}`}
                      aria-pressed={winner === o}
                      onClick={() => {
                        if (winner !== o) resetDraftRows()
                        setWinner(o)
                      }}
                    >
                      {who(o)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {rolloff && <SetupRollOff rolls={rolloff} who={who} onRoll={rollOff} />}
            <div className="scenario-draft-field">
              <span className="scenario-draft-field-label">{t('승자의 색상', "Winner's colour")}</span>
              <div className="scenario-seg">
                {(['red', 'blue'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`scenario-seg-btn scenario-seg-btn-${c} ${winnerColor === c ? 'scenario-seg-btn-on' : ''}`}
                    aria-pressed={winnerColor === c}
                    onClick={() => setWinnerColor(c)}
                  >
                    {localize(COLOR_LABEL[c])}
                  </button>
                ))}
              </div>
            </div>
            <div className="scenario-draft-field">
              <span className="scenario-draft-field-label">{t('승자의 선정권', "Winner's draft control")}</span>
              <div className="scenario-seg">
                {(['mission', 'battlefield'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`scenario-seg-btn ${winnerControl === k ? 'scenario-seg-btn-on' : ''}`}
                    aria-pressed={winnerControl === k}
                    onClick={() => {
                      if (winnerControl !== k) resetDraftRows()
                      setWinnerControl(k)
                    }}
                  >
                    {k === 'mission' ? t('임무', 'Mission') : t('전장', 'Deployment')}
                  </button>
                ))}
              </div>
            </div>
            {color && missionControl && (
              <ul className="scenario-draft-summary">
                {(['me', 'op'] as const).map((o) => (
                  <li key={o}>
                    <b>{who(o)}</b>
                    <span className={`scenario-bar-color scenario-bar-color-${o === 'me' ? color : otherColor(color)}`}>
                      {localize(COLOR_LABEL[o === 'me' ? color : otherColor(color)])}
                    </span>
                    {o === missionControl
                      ? t('임무 선정권', 'Mission Draft control')
                      : t('전장 선정권', 'Deployment Draft control')}
                  </li>
                ))}
              </ul>
            )}
            <div className="scenario-draft-sub">
              {t(
                '드래프트는 룰북 순서대로 임무를 먼저, 전장을 나중에 정합니다. 어느 쪽이든 선정권이 없는 플레이어가 먼저 2장을 뺍니다.',
                'Per the rulebook the Mission Draft is resolved first, then the Deployment Draft. In each, the player without control removes 2 cards first.',
              )}
            </div>
          </>
        )
      case 'mission':
        return draftStep('mission')
      case 'battlefield':
        return draftStep('battlefield')
      case 'done': {
        const mission = findMissionCard(idOfKey(missionRow.picked!))
        const battlefield = findBattlefieldCard(idOfKey(battlefieldRow.picked!))
        return (
          <>
            <div className="scenario-draft-instruction">
              {t('이번 게임', 'This game')}: {localize(COLOR_LABEL[color!])} {t('플레이어', 'Player')}
            </div>
            <div className="scenario-draft-sub">
              {t(
                '마커 1·3번은 적색, 2·4번은 청색, 5번은 중립입니다. 친화도는 점령권을 주지 않습니다.',
                'Markers 1 and 3 are Red, 2 and 4 are Blue, 5 is Neutral. Affinity does not grant control.',
              )}
            </div>
            {mission && <MissionCardView card={mission} scale={scale} />}
            {battlefield && <BattlefieldCardView card={battlefield} scale={scale} myColor={color!} />}
          </>
        )
      }
    }
  })()

  const canNext = (() => {
    switch (step) {
      case 'opponent':
        return opMissions.length === 2 && opBattlefields.length === 2
      case 'setup':
        return color !== null && missionControl !== null
      case 'mission':
        return missionRow.removed.length === 2 && missionRow.picked !== null
      case 'battlefield':
        return battlefieldRow.removed.length === 2 && battlefieldRow.picked !== null
      case 'done':
        return true
    }
  })()

  const stepIndex = STEPS.indexOf(step)
  const stepLabels = [
    t('상대 카드', 'Opponent'),
    t('선정권', 'Control'),
    t('임무', 'Mission'),
    t('전장', 'Deployment'),
    t('확인', 'Confirm'),
  ]

  return (
    <>
      <Modal
        title={t('게임 준비: 임무 선택 및 드래프트', 'Game setup: Mission Draft')}
        onClose={onClose}
        className="modal-panel-narrow"
        subHeader={
          ready && (
            <ol className="scenario-steps">
              {stepLabels.map((label, i) => (
                <li
                  key={label}
                  className={`scenario-step ${i === stepIndex ? 'scenario-step-on' : ''} ${i < stepIndex ? 'scenario-step-done' : ''}`}
                >
                  {label}
                </li>
              ))}
            </ol>
          )
        }
        footer={
          ready ? (
            <div className="scenario-draft-footer">
              <button
                type="button"
                className="btn scenario-draft-prev"
                disabled={stepIndex === 0}
                onClick={() => setStep(STEPS[stepIndex - 1])}
              >
                {t('이전', 'Back')}
              </button>
              <button
                type="button"
                className="btn scenario-draft-next"
                disabled={!canNext}
                onClick={() => {
                  if (step === 'done') {
                    store.setGameScenario(roster.id, {
                      missionId: idOfKey(missionRow.picked!),
                      battlefieldId: idOfKey(battlefieldRow.picked!),
                      color: color!,
                    })
                    onClose()
                    return
                  }
                  setStep(STEPS[stepIndex + 1])
                }}
              >
                {step === 'done' ? t('이대로 시작', 'Start with this') : t('다음', 'Next')}
              </button>
            </div>
          ) : undefined
        }
      >
        {body}
      </Modal>
      {detail && <ScenarioDetailModal detail={detail} scale={scale} onClose={() => setDetail(null)} />}
    </>
  )
}
