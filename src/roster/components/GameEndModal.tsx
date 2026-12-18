import { useState } from 'react'
import type { GameResult, GameScore, RaceData, Roster } from '../../types'
import { COLOR_LABEL, findBattlefieldCard, findMissionCard, scaleForMineralCap } from '../../data/scenario'
import { raceNameLabel } from '../../components/card/gameTerms'
import { useLang, useLocalize, useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import { useOpponent } from '../opponent'
import { useGameRecords } from '../gameRecords'
import { gameScoreTotals } from '../gameState'
import { makeId } from '../makeId'
import { Modal } from '../../components/Modal'
import { RESULT_LABEL } from './GameHistory'
import '../gameHistory.css'

/**
 * 게임을 끝내고 결과를 전적에 기록하는 창. 승패는 승점으로 미리 골라 두고(바꿀 수 있다), 상대 종족·진영 카드는 상대 로스터를
 * 정했으면 그것으로 채운다. 기록하면 이번 게임의 플레이 기록(라운드·승점, 임무·전장, 유닛·카드 상태)을 지울 수 있다.
 */
export function GameEndModal({
  races,
  roster,
  score,
  suggested,
  onClose,
  onSaved,
}: {
  races: RaceData[]
  roster: Roster
  score: GameScore
  suggested: GameResult
  onClose: () => void
  onSaved: () => void
}) {
  const store = useRosterStore()
  const records = useGameRecords()
  const { lang } = useLang()
  const localize = useLocalize()
  const t = useT()
  const opponent = useOpponent(races, roster)
  const [result, setResult] = useState<GameResult>(suggested)
  const [opponentRaceId, setOpponentRaceId] = useState<string | null>(opponent?.race.id ?? null)
  const [opponentFactionId, setOpponentFactionId] = useState<string | null>(opponent?.roster.factionCardId ?? null)
  const [opponentName, setOpponentName] = useState(opponent?.roster.name ?? '')
  const [reset, setReset] = useState(true)

  const totals = gameScoreTotals(score)
  const scale = scaleForMineralCap(roster.mineralCap)
  const mission = roster.scenario ? findMissionCard(roster.scenario.missionId) : undefined
  const battlefield = roster.scenario ? findBattlefieldCard(roster.scenario.battlefieldId) : undefined

  const save = () => {
    const name = opponentName.trim()
    const opponentRace = races.find((r) => r.id === opponentRaceId)
    const opponentFaction = opponentRace?.factionCards.some((c) => c.id === opponentFactionId) ? opponentFactionId : null
    records.addRecord({
      id: makeId(),
      endedAt: Date.now(),
      result,
      myRosterName: roster.name,
      myRaceId: roster.raceId ?? '',
      ...(roster.factionCardId ? { myFactionCardId: roster.factionCardId } : {}),
      mineralCap: roster.mineralCap,
      opponent: {
        ...(opponentRaceId ? { raceId: opponentRaceId } : {}),
        ...(name ? { name } : {}),
        ...(opponentFaction ? { factionCardId: opponentFaction } : {}),
      },
      ...(roster.scenario
        ? { missionId: roster.scenario.missionId, battlefieldId: roster.scenario.battlefieldId, color: roster.scenario.color }
        : {}),
      rounds: score.rounds,
      myVp: totals.me.total,
      opponentVp: totals.opponent.total,
    })
    if (reset) store.resetGameState(roster.id)
    onSaved()
  }

  return (
    <Modal
      title={t('게임 종료', 'End game')}
      onClose={onClose}
      className="modal-panel-narrow"
      footer={
        <div className="scenario-draft-footer">
          <button type="button" className="btn scenario-draft-next" onClick={save}>
            {t('전적에 기록', 'Save to history')}
          </button>
        </div>
      }
    >
      <div className="game-end-summary">
        <span className="game-end-vp">
          {totals.me.total}
          <span className="game-score-bar-sep"> : </span>
          {totals.opponent.total}
        </span>
        <span className="game-end-scenario">
          {mission && battlefield
            ? `${localize(mission.name)} · ${localize(battlefield.sides[scale].name)}${
                roster.scenario ? ` · ${localize(COLOR_LABEL[roster.scenario.color])}` : ''
              }`
            : t('임무·전장 없음', 'No mission & deployment')}
        </span>
      </div>

      <div className="scenario-draft-field">
        <span className="scenario-draft-field-label">{t('결과', 'Result')}</span>
        <div className="scenario-seg">
          {(['win', 'draw', 'loss'] as const).map((r) => (
            <button
              key={r}
              type="button"
              className={`scenario-seg-btn game-end-result-${r} ${result === r ? 'scenario-seg-btn-on' : ''}`}
              aria-pressed={result === r}
              onClick={() => setResult(r)}
            >
              {localize(RESULT_LABEL[r])}
            </button>
          ))}
        </div>
      </div>

      <div className="scenario-draft-field">
        <span className="scenario-draft-field-label">{t('상대 종족', 'Opponent race')}</span>
        <div className="scenario-seg game-end-race-seg">
          {races.map((r) => (
            <button
              key={r.id}
              type="button"
              className={`scenario-seg-btn ${opponentRaceId === r.id ? 'scenario-seg-btn-on' : ''}`}
              aria-pressed={opponentRaceId === r.id}
              onClick={() => {
                setOpponentRaceId(opponentRaceId === r.id ? null : r.id)
                setOpponentFactionId(null)
              }}
            >
              {raceNameLabel(r.name, lang)}
            </button>
          ))}
        </div>
      </div>

      {opponentRaceId && (
        <div className="scenario-draft-field">
          <span className="scenario-draft-field-label">{t('상대 진영 카드', 'Opponent faction card')}</span>
          <div className="game-end-faction-list">
            {races
              .find((r) => r.id === opponentRaceId)
              ?.factionCards.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`scenario-seg-btn game-end-faction-btn ${opponentFactionId === c.id ? 'scenario-seg-btn-on' : ''}`}
                  aria-pressed={opponentFactionId === c.id}
                  onClick={() => setOpponentFactionId(opponentFactionId === c.id ? null : c.id)}
                >
                  {localize(c.name)}
                </button>
              ))}
          </div>
        </div>
      )}

      <label className="scenario-draft-field game-end-name">
        <span className="scenario-draft-field-label">{t('상대 이름 (선택)', 'Opponent name (optional)')}</span>
        <input
          type="text"
          className="game-end-input"
          value={opponentName}
          maxLength={40}
          placeholder={t('예: 철수', 'e.g. Alex')}
          onChange={(e) => setOpponentName(e.target.value)}
        />
      </label>

      <label className="game-end-check">
        <input type="checkbox" checked={reset} onChange={(e) => setReset(e.target.checked)} />
        {t(
          '기록한 뒤 이번 게임의 플레이 기록(라운드·승점, 임무·전장, 유닛·카드 상태)을 초기화',
          "After saving, reset this game's play records (round & VP, mission, units and cards)",
        )}
      </label>

      <p className="game-end-hint">
        {t('기록한 게임은 로스터 화면 위쪽의 전적 버튼에서 볼 수 있습니다.', 'Saved games appear under the History button at the top of the roster screen.')}
      </p>
    </Modal>
  )
}
