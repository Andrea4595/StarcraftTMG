import { useState } from 'react'
import type { GameScore, RaceData, Roster } from '../../types'
import {
  COLOR_LABEL,
  findMissionCard,
  scaleForMineralCap,
  specialWinLead,
  supplyLimitForRound,
  type MissionSide,
  type PlayerColor,
} from '../../data/scenario'
import { useLocalize, useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import { Modal } from './Modal'
import { unitGameStatus } from './GameStatusPanel'
import '../gameScore.css'

const DEFAULT_SCORE: GameScore = { round: 1, myVp: 0, opponentVp: 0 }

/** 지금 전장에 전개한 유닛들의 현재 인구수 합 (보급품 한도와 비교한다) */
function deployedSupply(race: RaceData, roster: Roster): number {
  return roster.units.reduce((n, entry) => {
    const s = unitGameStatus(race, entry)
    return n + (s?.status === 'deployed' ? s.supply : 0)
  }, 0)
}

/** 정해진 임무의 이번 교전 규모 면. 임무를 정하기 전이면 undefined */
function missionSideOf(roster: Roster): MissionSide | undefined {
  const mission = roster.scenario ? findMissionCard(roster.scenario.missionId) : undefined
  return mission?.sides[scaleForMineralCap(roster.mineralCap)]
}

function Stepper({
  value,
  label,
  onChange,
  min,
  max,
  className,
}: {
  value: number
  label: string
  onChange: (next: number) => void
  min: number
  max?: number
  className?: string
}) {
  const t = useT()
  return (
    <div className={`game-score-stepper ${className ?? ''}`}>
      <button
        type="button"
        className="btn game-score-step-btn"
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
        aria-label={t(`${label} 1 줄이기`, `${label} minus 1`)}
      >
        −
      </button>
      <span className="game-score-step-value" aria-live="polite">
        {value}
      </span>
      <button
        type="button"
        className="btn game-score-step-btn"
        disabled={max !== undefined && value >= max}
        onClick={() => onChange(value + 1)}
        aria-label={t(`${label} 1 늘리기`, `${label} plus 1`)}
      >
        +
      </button>
    </div>
  )
}

function ScoreModal({ race, roster, onClose }: { race: RaceData; roster: Roster; onClose: () => void }) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()
  const score = roster.gameScore ?? DEFAULT_SCORE
  const side = missionSideOf(roster)
  const myColor: PlayerColor | undefined = roster.scenario?.color
  const opponentColor: PlayerColor | undefined = myColor && (myColor === 'red' ? 'blue' : 'red')
  const set = (patch: Partial<GameScore>) => store.setGameScore(roster.id, { ...score, ...patch })

  const length = side?.length
  const limit = side ? supplyLimitForRound(side, score.round) : undefined
  const deployed = deployedSupply(race, roster)
  const lead = side ? specialWinLead(side) : null
  const diff = Math.abs(score.myVp - score.opponentVp)
  const specialWinReached = lead !== null && diff >= lead
  const isFinalRound = length !== undefined && score.round >= length

  const players: { key: 'myVp' | 'opponentVp'; name: string; color?: PlayerColor }[] = [
    { key: 'myVp', name: t('나', 'You'), color: myColor },
    { key: 'opponentVp', name: t('상대', 'Opponent'), color: opponentColor },
  ]

  return (
    <Modal
      title={t('라운드·승점', 'Round & VP')}
      onClose={onClose}
      className="modal-panel-narrow"
      footer={
        <div className="scenario-draft-footer">
          <button
            type="button"
            className="btn scenario-draft-next"
            disabled={isFinalRound}
            onClick={() => set({ round: score.round + 1 })}
          >
            {t('다음 라운드', 'Next round')}
          </button>
        </div>
      }
    >
      <div className="game-score-section">
        <div className="game-score-section-title">{t('라운드', 'Round')}</div>
        <div className="game-score-round">
          <Stepper
            value={score.round}
            label={t('라운드', 'Round')}
            min={1}
            max={length}
            onChange={(round) => set({ round })}
            className="game-score-stepper-round"
          />
          {length !== undefined && (
            <span className="game-score-round-length">
              / {length} {t('라운드', 'rounds')}
            </span>
          )}
        </div>
        {side ? (
          <div className="game-score-note">
            {limit === null ? (
              <>
                <strong>{t('최종 라운드', 'Final round')}</strong>
                {t(': 보급품 한도가 무제한입니다.', ': Supply Limit is unlimited.')}
              </>
            ) : (
              <>
                {t('보급품 한도', 'Supply Limit')} <strong>{limit}</strong>
                <span className="game-score-note-sub">
                  {t(
                    ` (시작 보급품 ${side.supply}, 라운드마다 +${side.escalation})`,
                    ` (starts at ${side.supply}, +${side.escalation} each round)`,
                  )}
                </span>
                {limit !== undefined && limit !== null && deployed > limit && (
                  <div className="game-score-warn">
                    {t(
                      `전장의 인구수 ${deployed}가 보급품 한도를 넘었습니다.`,
                      `Deployed supply ${deployed} is over the Supply Limit.`,
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="game-score-note game-score-note-sub">
            {t(
              '임무를 정하면 보급품 한도와 게임 길이도 함께 보여 줍니다.',
              'Choose a mission to also see the Supply Limit and game length.',
            )}
          </div>
        )}
      </div>

      <div className="game-score-section">
        <div className="game-score-section-title">{t('승점', 'Victory Points')}</div>
        <div className="game-score-players">
          {players.map((p) => (
            <div key={p.key} className={`game-score-player ${p.color ? `game-score-player-${p.color}` : ''}`}>
              <div className="game-score-player-name">
                {p.name}
                {p.color && <span className="game-score-player-color">{localize(COLOR_LABEL[p.color])}</span>}
              </div>
              <Stepper
                value={score[p.key]}
                label={`${p.name} ${t('승점', 'VP')}`}
                min={0}
                onChange={(v) => set({ [p.key]: v })}
                className="game-score-stepper-vp"
              />
            </div>
          ))}
        </div>
        <ul className="game-score-notes">
          {specialWinReached ? (
            <li className="game-score-warn">
              {t(
                `특수 승리 조건 충족: ${score.myVp > score.opponentVp ? '내가' : '상대가'} 승점 ${diff}점 차로 앞서 게임이 즉시 종료됩니다.`,
                `Special winning condition met: ${score.myVp > score.opponentVp ? 'you lead' : 'opponent leads'} by ${diff} VPs, the game ends immediately.`,
              )}
            </li>
          ) : (
            lead !== null && (
              <li>
                {t(
                  `특수 승리 조건: 승점 ${lead}점 이상 차이로 앞서면 즉시 승리 (지금 ${diff}점 차)`,
                  `Special winning condition: lead by ${lead}+ VPs to win at once (now ${diff})`,
                )}
              </li>
            )
          )}
          {!specialWinReached && (
            <li>
              {score.myVp === score.opponentVp
                ? t(
                    '주도권: 승점이 같으면 굴림 대결로 선공 마커를 가져갈 플레이어를 정합니다.',
                    'Initiative: tied on VPs, so roll off for the First Player Marker.',
                  )
                : t(
                    `주도권: 승점이 적은 ${score.myVp < score.opponentVp ? '내가' : '상대가'} 선공 마커를 가져갑니다.`,
                    `Initiative: ${score.myVp < score.opponentVp ? 'you have' : 'your opponent has'} fewer VPs and takes the First Player Marker.`,
                  )}
            </li>
          )}
          {isFinalRound && !specialWinReached && (
            <li>
              {t(
                '이 라운드가 끝나면 게임이 끝납니다. 승점이 높은 플레이어가 승리합니다.',
                'The game ends after this round. The player with more VPs wins.',
              )}
            </li>
          )}
        </ul>
      </div>
    </Modal>
  )
}

/**
 * 플레이 모드 헤더의 라운드·승점 요약 줄. 누르면 라운드와 양쪽 승점을 바꾸는 창을 연다.
 * 임무를 정했으면 게임 길이와 이번 라운드의 보급품 한도(최종 라운드는 무제한)도 함께 보여 준다.
 */
export function GameScoreBar({ race, roster }: { race: RaceData; roster: Roster }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const score = roster.gameScore ?? DEFAULT_SCORE
  const side = missionSideOf(roster)
  const limit = side ? supplyLimitForRound(side, score.round) : undefined
  const over = limit !== undefined && limit !== null && deployedSupply(race, roster) > limit
  const myColor = roster.scenario?.color
  const opponentColor = myColor && (myColor === 'red' ? 'blue' : 'red')

  return (
    <>
      <button type="button" className="game-score-bar" onClick={() => setOpen(true)}>
        <span className="game-score-bar-item">
          <span className="game-score-bar-label">{t('라운드', 'Round')}</span>
          <span className="game-score-bar-value">
            {score.round}
            {side && <span className="game-score-bar-of">/{side.length}</span>}
          </span>
        </span>
        {limit !== undefined && (
          <span className={`game-score-bar-item ${over ? 'game-score-bar-over' : ''}`}>
            <span className="game-score-bar-label">{t('보급품 한도', 'Supply Limit')}</span>
            <span className="game-score-bar-value">{limit === null ? t('무제한', '∞') : limit}</span>
          </span>
        )}
        <span className="game-score-bar-item game-score-bar-vp">
          <span className="game-score-bar-label">{t('승점', 'VP')}</span>
          <span className={`game-score-bar-value ${myColor ? `game-score-vp-${myColor}` : ''}`}>{score.myVp}</span>
          <span className="game-score-bar-sep">:</span>
          <span className={`game-score-bar-value ${opponentColor ? `game-score-vp-${opponentColor}` : ''}`}>
            {score.opponentVp}
          </span>
        </span>
      </button>
      {open && <ScoreModal race={race} roster={roster} onClose={() => setOpen(false)} />}
    </>
  )
}
