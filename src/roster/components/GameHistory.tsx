import { useEffect, useState } from 'react'
import { ChevronRight, Trophy } from 'lucide-react'
import type { GameRecord, GameResult, RaceData, Rule } from '../../types'
import { COLOR_LABEL, findBattlefieldCard, findMissionCard, scaleForMineralCap } from '../../data/scenario'
import { raceNameLabel } from '../../components/card/gameTerms'
import { terran } from '../../data/terran'
import { zerg } from '../../data/zerg'
import { protoss } from '../../data/protoss'
import { useLang, useLocalize, useT } from '../../LangContext'
import { useGameRecords } from '../gameRecords'
import { pointsTotal } from '../gameState'
import { Modal } from '../../components/Modal'
import { BattlefieldIcon, MissionIcon } from './scenarioIcons'
import { ScenarioDetailModal, type ScenarioDetail } from './ScenarioCardsSection'
import '../gameHistory.css'

const RACES: RaceData[] = [terran, zerg, protoss]

export const RESULT_LABEL: Record<GameResult, Rule> = {
  win: { ko: '승리', en: 'Win' },
  draw: { ko: '무승부', en: 'Draw' },
  loss: { ko: '패배', en: 'Loss' },
}

const RESULT_SHORT: Record<GameResult, Rule> = {
  win: { ko: '승', en: 'W' },
  draw: { ko: '무', en: 'D' },
  loss: { ko: '패', en: 'L' },
}

/** 기록 삭제를 두 번 눌러야 실행하도록, 첫 누름 뒤 기다리는 시간 */
const DELETE_ARM_MS = 3000

function useRaceName() {
  const { lang } = useLang()
  const t = useT()
  return (raceId: string | undefined) => {
    const race = RACES.find((r) => r.id === raceId)
    return race ? raceNameLabel(race.name, lang) : t('모름', 'Unknown')
  }
}

/** 진영 카드 이름, 모르면 종족 이름 */
function useSideLabel() {
  const localize = useLocalize()
  const raceName = useRaceName()
  return (raceId: string | undefined, factionCardId: string | undefined) => {
    const faction = factionName(raceId, factionCardId)
    return faction ? localize(faction) : raceName(raceId)
  }
}

function factionName(raceId: string | undefined, cardId: string | undefined): Rule | undefined {
  const race = RACES.find((r) => r.id === raceId)
  return race?.factionCards.find((c) => c.id === cardId)?.name
}

function formatDate(ms: number, lang: string): string {
  return new Date(ms).toLocaleDateString(lang === 'ko' ? 'ko-KR' : 'en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

/** 상대 진영 카드별로 게임을 묶는다. 진영 카드를 모르는 게임은 종족별로 묶는다. 종족 순서(테란·저그·프로토스·모름)대로 */
function opponentGroups(records: GameRecord[]) {
  const groups = new Map<string, { key: string; raceId?: string; factionCardId?: string; games: GameRecord[] }>()
  for (const r of records) {
    const { raceId, factionCardId } = r.opponent
    const known = factionCardId && factionName(raceId, factionCardId) ? factionCardId : undefined
    const key = `${raceId ?? '?'}/${known ?? ''}`
    const g = groups.get(key) ?? { key, raceId, factionCardId: known, games: [] }
    g.games.push(r)
    groups.set(key, g)
  }
  const raceOrder = (id?: string) => {
    const i = RACES.findIndex((r) => r.id === id)
    return i < 0 ? RACES.length : i
  }
  return [...groups.values()].sort(
    (a, b) => raceOrder(a.raceId) - raceOrder(b.raceId) || Number(!a.factionCardId) - Number(!b.factionCardId),
  )
}

type Tally = { win: number; draw: number; loss: number }

function tally(records: GameRecord[]): Tally {
  const t: Tally = { win: 0, draw: 0, loss: 0 }
  records.forEach((r) => t[r.result]++)
  return t
}

function TallyText({ value }: { value: Tally }) {
  const localize = useLocalize()
  const games = value.win + value.draw + value.loss
  const rate = games > 0 ? Math.round((value.win / games) * 100) : 0
  return (
    <span className="game-history-tally">
      <span className="game-history-result-win">
        {value.win}
        {localize(RESULT_SHORT.win)}
      </span>{' '}
      <span className="game-history-result-draw">
        {value.draw}
        {localize(RESULT_SHORT.draw)}
      </span>{' '}
      <span className="game-history-result-loss">
        {value.loss}
        {localize(RESULT_SHORT.loss)}
      </span>
      <span className="game-history-rate">{rate}%</span>
    </span>
  )
}

function ResultBadge({ result }: { result: GameResult }) {
  const localize = useLocalize()
  return <span className={`game-history-badge game-history-badge-${result}`}>{localize(RESULT_SHORT[result])}</span>
}

function RecordDetailModal({ record, onClose }: { record: GameRecord; onClose: () => void }) {
  const { deleteRecord } = useGameRecords()
  const { lang } = useLang()
  const localize = useLocalize()
  const t = useT()
  const raceName = useRaceName()
  const [armed, setArmed] = useState(false)
  const [detail, setDetail] = useState<ScenarioDetail | null>(null)
  useEffect(() => {
    if (!armed) return
    const timer = window.setTimeout(() => setArmed(false), DELETE_ARM_MS)
    return () => window.clearTimeout(timer)
  }, [armed])
  const scale = scaleForMineralCap(record.mineralCap)
  const mission = record.missionId ? findMissionCard(record.missionId) : undefined
  const battlefield = record.battlefieldId ? findBattlefieldCard(record.battlefieldId) : undefined
  const myFaction = factionName(record.myRaceId, record.myFactionCardId)
  const opponentFaction = factionName(record.opponent.raceId, record.opponent.factionCardId)
  const opponentColor = record.color && (record.color === 'red' ? 'blue' : 'red')

  return (
    <Modal
      title={
        <span className="game-history-detail-title">
          <ResultBadge result={record.result} />
          {formatDate(record.endedAt, lang)}
        </span>
      }
      onClose={onClose}
      className="modal-panel-narrow"
      footer={
        <div className="scenario-draft-footer">
          <button
            type="button"
            className={`btn scenario-redo-btn ${armed ? 'game-history-delete-armed' : ''}`}
            onClick={() => {
              if (!armed) {
                setArmed(true)
                return
              }
              deleteRecord(record.id)
              onClose()
            }}
          >
            {armed ? t('한 번 더 눌러 삭제', 'Tap again to delete') : t('기록 삭제', 'Delete record')}
          </button>
        </div>
      }
    >
      <div className="game-history-versus">
        <div className={`game-history-side ${record.color ? `game-history-side-${record.color}` : ''}`}>
          <span className="game-history-side-who">
            {t('나', 'You')}
            {record.color && <span className="game-history-side-color">{localize(COLOR_LABEL[record.color])}</span>}
          </span>
          <span className="game-history-side-name">{record.myRosterName}</span>
          <span className="game-history-side-race">
            {raceName(record.myRaceId)}
            {myFaction && ` · ${localize(myFaction)}`}
          </span>
          <span className="game-history-side-vp">{record.myVp}</span>
        </div>
        <div className={`game-history-side ${opponentColor ? `game-history-side-${opponentColor}` : ''}`}>
          <span className="game-history-side-who">
            {t('상대', 'Opponent')}
            {opponentColor && <span className="game-history-side-color">{localize(COLOR_LABEL[opponentColor])}</span>}
          </span>
          <span className="game-history-side-name">{record.opponent.name ?? '–'}</span>
          <span className="game-history-side-race">
            {raceName(record.opponent.raceId)}
            {opponentFaction && ` · ${localize(opponentFaction)}`}
          </span>
          <span className="game-history-side-vp">{record.opponentVp}</span>
        </div>
      </div>

      <div className="game-history-scenario">
        {mission && battlefield ? (
          <>
            <button
              type="button"
              className="game-history-scenario-item"
              onClick={() => setDetail({ kind: 'mission', id: mission.id })}
            >
              <MissionIcon id={mission.id} size={16} />
              {localize(mission.name)}
              <ChevronRight size={14} aria-hidden="true" className="game-history-scenario-more" />
            </button>
            <button
              type="button"
              className="game-history-scenario-item"
              onClick={() => setDetail({ kind: 'battlefield', id: battlefield.id })}
            >
              <BattlefieldIcon id={battlefield.id} scale={scale} size={16} />
              {localize(battlefield.sides[scale].name)}
              <ChevronRight size={14} aria-hidden="true" className="game-history-scenario-more" />
            </button>
          </>
        ) : (
          <span className="game-history-muted">{t('임무·전장 없음', 'No mission & deployment')}</span>
        )}
      </div>

      {record.rounds.length > 0 && (
        <table className="game-history-rounds">
          <thead>
            <tr>
              <th rowSpan={2}>{t('라운드', 'Round')}</th>
              <th colSpan={2}>{t('나', 'You')}</th>
              <th colSpan={2}>{t('상대', 'Opponent')}</th>
            </tr>
            <tr>
              <th>{t('임무', 'Mission')}</th>
              <th>{t('파괴', 'Destr.')}</th>
              <th>{t('임무', 'Mission')}</th>
              <th>{t('파괴', 'Destr.')}</th>
            </tr>
          </thead>
          <tbody>
            {record.rounds.map((r, i) => (
              <tr key={i}>
                <td>{t(`${i + 1}R`, `R${i + 1}`)}</td>
                <td>{r.me.mission}</td>
                <td>{r.me.kill}</td>
                <td>{r.opponent.mission}</td>
                <td>{r.opponent.kill}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>{t('합계', 'Total')}</td>
              <td colSpan={2}>{record.rounds.reduce((n, r) => n + pointsTotal(r.me), 0)}</td>
              <td colSpan={2}>{record.rounds.reduce((n, r) => n + pointsTotal(r.opponent), 0)}</td>
            </tr>
          </tfoot>
        </table>
      )}
      {detail && (
        <ScenarioDetailModal detail={detail} scale={scale} myColor={record.color} onClose={() => setDetail(null)} />
      )}
    </Modal>
  )
}

/** 전적 창: 전체·상대 진영 카드별 성적과 게임 목록. 목록을 누르면 그 게임의 라운드별 승점을 본다 */
function GameHistoryModal({ onClose }: { onClose: () => void }) {
  const { records } = useGameRecords()
  const { lang } = useLang()
  const localize = useLocalize()
  const t = useT()
  const raceName = useRaceName()
  const sideLabel = useSideLabel()
  const [myRace, setMyRace] = useState<string | null>(null)
  const [myFaction, setMyFaction] = useState<string | null>(null)
  const [opened, setOpened] = useState<GameRecord | null>(null)
  const raceShown = myRace ? records.filter((r) => r.myRaceId === myRace) : records
  // 고른 종족의 기록에 나온 내 진영 카드만, 그 종족의 진영 카드 순서대로
  const factionOptions = myRace
    ? (RACES.find((r) => r.id === myRace)?.factionCards ?? []).filter((c) =>
        raceShown.some((r) => r.myFactionCardId === c.id),
      )
    : []
  const shown = myFaction ? raceShown.filter((r) => r.myFactionCardId === myFaction) : raceShown

  return (
    <Modal title={t('전적', 'Game history')} onClose={onClose} className="modal-panel-narrow">
      {records.length === 0 ? (
        <div className="game-ref-empty">
          {t(
            '아직 기록한 게임이 없습니다. 플레이 화면의 라운드·승점 창에서 게임 종료를 누르면 여기에 기록됩니다.',
            'No games yet. Tap End game in the Round & VP window of the play screen to record one here.',
          )}
        </div>
      ) : (
        <>
          <div className="game-history-filter">
            <span className="game-history-filter-label">{t('내 종족', 'My race')}</span>
            <div className="scenario-seg">
              {[null, ...RACES.map((r) => r.id)].map((id) => (
                <button
                  key={id ?? 'all'}
                  type="button"
                  className={`scenario-seg-btn ${myRace === id ? 'scenario-seg-btn-on' : ''}`}
                  aria-pressed={myRace === id}
                  onClick={() => {
                    setMyRace(id)
                    setMyFaction(null)
                  }}
                >
                  {id ? raceName(id) : t('전체', 'All')}
                </button>
              ))}
            </div>
            {factionOptions.length > 0 && (
              <div className="game-history-chips" role="group" aria-label={t('내 진영', 'My faction')}>
                {[null, ...factionOptions.map((c) => c.id)].map((id) => (
                  <button
                    key={id ?? 'all'}
                    type="button"
                    className={`game-history-chip ${myFaction === id ? 'game-history-chip-on' : ''}`}
                    aria-pressed={myFaction === id}
                    onClick={() => setMyFaction(id)}
                  >
                    {id ? localize(factionOptions.find((c) => c.id === id)!.name) : t('모든 진영', 'All factions')}
                  </button>
                ))}
              </div>
            )}
          </div>

          <table className="game-history-stats">
            <tbody>
              <tr className="game-history-stats-total">
                <th>{t(`전체 ${shown.length}전`, `All ${shown.length} games`)}</th>
                <td>
                  <TallyText value={tally(shown)} />
                </td>
              </tr>
              {opponentGroups(shown).map((g) => (
                <tr key={g.key}>
                  <th>
                    {t(
                      `vs ${sideLabel(g.raceId, g.factionCardId)} ${g.games.length}전`,
                      `vs ${sideLabel(g.raceId, g.factionCardId)} (${g.games.length})`,
                    )}
                  </th>
                  <td>
                    <TallyText value={tally(g.games)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <ul className="game-history-list">
            {shown.map((r) => {
              const mission = r.missionId ? findMissionCard(r.missionId) : undefined
              return (
                <li key={r.id}>
                  <button type="button" className="game-history-item" onClick={() => setOpened(r)}>
                    <ResultBadge result={r.result} />
                    <span className="game-history-item-main">
                      <span className="game-history-item-title">
                        {sideLabel(r.myRaceId, r.myFactionCardId)} vs {sideLabel(r.opponent.raceId, r.opponent.factionCardId)}
                        {r.opponent.name && <span className="game-history-item-opponent"> · {r.opponent.name}</span>}
                      </span>
                      <span className="game-history-item-sub">
                        {formatDate(r.endedAt, lang)} · {r.myRosterName}
                        {mission && ` · ${localize(mission.name)}`}
                      </span>
                    </span>
                    <span className="game-history-item-vp">
                      {r.myVp}:{r.opponentVp}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
      {opened && <RecordDetailModal record={opened} onClose={() => setOpened(null)} />}
    </Modal>
  )
}

/** 로스터 화면 위쪽의 전적 버튼 */
export function GameHistoryButton() {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="btn roster-icon-btn game-history-btn"
        onClick={() => setOpen(true)}
        aria-label={t('전적', 'Game history')}
        title={t('전적', 'Game history')}
      >
        <Trophy size={17} aria-hidden="true" />
      </button>
      {open && <GameHistoryModal onClose={() => setOpen(false)} />}
    </>
  )
}
