import { useEffect, useRef, useState } from 'react'
import { showTopToast } from '../../components/TopToast'
import { josa } from '../../korean'
import type { GameResult, GameScore, RaceData, Roster, RoundPoints, RoundScore } from '../../types'
import { GameEndModal } from './GameEndModal'
import { RoundGuideModal } from './RoundGuideModal'
import { gameScoreTotals, pointsTotal, roundScoreAt, withRoundPoints } from '../gameState'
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
import { Modal } from '../../components/Modal'
import { Stepper } from '../../components/Stepper'
import { unitGameStatus } from './GameStatusPanel'
import { supplyPoolOverride } from '../rosterCalc'
import '../gameScore.css'

const DEFAULT_SCORE: GameScore = { round: 1, rounds: [] }

/**
 * 지금 전장에 전개한 유닛들의 현재 인구수 합 (보급품 한도와 비교한다).
 * 보급품 한도 계산에서 인구수를 다른 값으로 치는 능력(고급 의무관 시설 = 0)은 그 값으로 센다
 */
function deployedSupply(race: RaceData, roster: Roster): number {
  return roster.units.reduce((n, entry) => {
    const s = unitGameStatus(race, entry)
    if (s?.status !== 'deployed') return n
    return n + (supplyPoolOverride(s.unit, entry) ?? s.supply)
  }, 0)
}

/** 정해진 임무의 이번 교전 규모 면. 임무를 정하기 전이면 undefined */
function missionSideOf(roster: Roster): MissionSide | undefined {
  const mission = roster.scenario ? findMissionCard(roster.scenario.missionId) : undefined
  return mission?.sides[scaleForMineralCap(roster.mineralCap)]
}

/**
 * 화면에 쓸 라운드·승점. 임무를 정했으면 그 게임 길이 안으로 맞춘다(임무를 바꿔 길이가 줄었을 때 넘치는 라운드는 버린다)
 */
function scoreForMission(roster: Roster, side: MissionSide | undefined): GameScore {
  const score = roster.gameScore ?? DEFAULT_SCORE
  if (!side) return score
  return { round: Math.min(score.round, side.length), rounds: score.rounds.slice(0, side.length) }
}

/** 임무를 정하지 않았을 때 보여 줄 라운드 칸 수. 대부분의 임무가 5라운드다 (기본 규칙서 5.5 게임 길이) */
const DEFAULT_LENGTH = 5

function ScoreModal({
  race,
  roster,
  onClose,
  onEndGame,
}: {
  race: RaceData
  roster: Roster
  onClose: () => void
  /** '게임 종료'를 눌렀을 때. 이번 게임의 결과를 기록하는 창을 연다 */
  onEndGame: (score: GameScore, suggested: GameResult) => void
}) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()
  const side = missionSideOf(roster)
  const score = scoreForMission(roster, side)
  const myColor: PlayerColor | undefined = roster.scenario?.color
  const opponentColor: PlayerColor | undefined = myColor && (myColor === 'red' ? 'blue' : 'red')
  const save = (next: GameScore) => store.setGameScore(roster.id, next)

  const length = side?.length
  // 임무를 정했으면 게임 길이만큼 고정, 아니면 5칸에서 시작해 다음 라운드로 넘어갈 때 늘어난다
  const boxCount = length ?? Math.max(DEFAULT_LENGTH, score.round, score.rounds.length)
  const index = score.round - 1
  const current = roundScoreAt(score, index)
  const totals = gameScoreTotals(score)
  const limit = side ? supplyLimitForRound(side, score.round) : undefined
  const deployed = deployedSupply(race, roster)
  const lead = side ? specialWinLead(side) : null
  const diff = Math.abs(totals.me.total - totals.opponent.total)
  const specialWinReached = lead !== null && diff >= lead
  const isFinalRound = length !== undefined && score.round >= length
  // 기록 창에 미리 골라 둘 결과: 승점이 높은 쪽이 승리 (특수 승리 조건도 승점이 앞선 쪽이 이긴다)
  const suggestedResult: GameResult =
    totals.me.total > totals.opponent.total ? 'win' : totals.me.total < totals.opponent.total ? 'loss' : 'draw'

  /** 다음 라운드로 넘어갈 때 그 라운드에 할 일(주도권, 마지막 라운드)을 화면 위쪽 알림으로 알린다 */
  const announceRoundStart = (round: number) => {
    const me = totals.me.total
    const op = totals.opponent.total
    const initiative =
      me === op
        ? t('승점이 같아 굴림 대결로 선공 마커를 가져갈 플레이어를 정해요.', 'Tied on VPs: roll off for the First Player Marker.')
        : t(
            `승점이 적은 ${me < op ? '내가' : '상대가'} 선공 마커를 가져가요.`,
            `${me < op ? 'You have' : 'Your opponent has'} fewer VPs and takes the First Player Marker.`,
          )
    const final = length !== undefined && round >= length
    showTopToast({
      key: 'round-start',
      lines: [
        final ? t(`${round}라운드 (마지막 라운드)`, `Round ${round} (final round)`) : t(`${round}라운드 시작`, `Round ${round} begins`),
        initiative,
        ...(final ? [t('이 라운드가 끝나면 승점이 높은 플레이어가 이겨요.', 'After this round, the player with more VPs wins.')] : []),
      ],
    })
  }

  // 특수 승리 조건을 막 채웠으면 알린다 (창 안의 줄은 그대로 남는다)
  const wasSpecialWin = useRef(specialWinReached)
  useEffect(() => {
    if (specialWinReached && !wasSpecialWin.current) {
      showTopToast({
        key: 'special-win',
        tone: 'warn',
        lines: [
          t('특수 승리 조건 충족', 'Special winning condition met'),
          t(
            `${totals.me.total > totals.opponent.total ? '내가' : '상대가'} 승점 ${diff}점 차로 앞서 게임이 즉시 끝나요.`,
            `${totals.me.total > totals.opponent.total ? 'You lead' : 'Your opponent leads'} by ${diff} VPs; the game ends at once.`,
          ),
        ],
      })
    }
    wasSpecialWin.current = specialWinReached
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specialWinReached])

  const players: { key: keyof RoundScore; name: string; color?: PlayerColor }[] = [
    { key: 'me', name: t('나', 'You'), color: myColor },
    { key: 'opponent', name: t('상대', 'Opponent'), color: opponentColor },
  ]
  const kinds: { key: keyof RoundPoints; label: string }[] = [
    { key: 'mission', label: t('임무', 'Mission') },
    { key: 'kill', label: t('파괴', 'Destroyed') },
  ]

  return (
    <Modal
      title={t('라운드·승점', 'Round & VP')}
      onClose={onClose}
      className="modal-panel-narrow"
      footer={
        <div className="scenario-draft-footer">
          {isFinalRound ? (
            <button type="button" className="btn scenario-draft-next" onClick={() => onEndGame(score, suggestedResult)}>
              {t('게임 종료', 'End game')}
            </button>
          ) : (
            <>
              <button type="button" className="btn scenario-redo-btn" onClick={() => onEndGame(score, suggestedResult)}>
                {t('게임 종료', 'End game')}
              </button>
              <button
                type="button"
                className="btn scenario-draft-next"
                onClick={() => {
                  const next = score.round + 1
                  save({ ...score, round: next })
                  announceRoundStart(next)
                }}
              >
                {t('다음 라운드', 'Next round')}
              </button>
            </>
          )}
        </div>
      }
    >
      {/* 라운드 칸: 게임 길이만큼 놓고, 칸마다 그 라운드에 양쪽이 얻은 승점을 보여 준다. 메모용이라 어느 칸이든 눌러 오간다.
          임무가 없으면 다음 라운드로 칸이 늘어난다 (한 줄에 6칸까지, 넘치면 다음 줄) */}
      <div className="game-score-rounds" style={{ gridTemplateColumns: `repeat(${Math.min(boxCount, 6)}, 1fr)` }}>
        {Array.from({ length: boxCount }, (_, i) => {
          const r = roundScoreAt(score, i)
          const isCurrent = i === index
          return (
            <button
              key={i}
              type="button"
              className={`game-score-round-box ${isCurrent ? 'game-score-round-box-current' : ''}`}
              aria-pressed={isCurrent}
              onClick={() => save({ ...score, round: i + 1 })}
            >
              <span className="game-score-round-box-num">{t(`${i + 1}R`, `R${i + 1}`)}</span>
              <span className="game-score-round-box-vp">
                <span className={myColor ? `game-score-vp-${myColor}` : ''}>{pointsTotal(r.me)}</span>
                <span className="game-score-bar-sep">:</span>
                <span className={opponentColor ? `game-score-vp-${opponentColor}` : ''}>{pointsTotal(r.opponent)}</span>
              </span>
            </button>
          )
        })}
      </div>

      {side && (
        <div className="game-score-note">
          {limit === null ? (
            <>
              <strong>{t('최종 라운드', 'Final round')}</strong>
              {t(': 보급품 한도가 무제한입니다.', ': Supply Limit is unlimited.')}
            </>
          ) : (
            <>
              {t(`${score.round}라운드 보급품 한도`, `Round ${score.round} Supply Limit`)} <strong>{limit}</strong>
              <span className="game-score-note-sub">
                {t(
                  ` (시작 보급품 ${side.supply}, 라운드마다 +${side.escalation})`,
                  ` (starts at ${side.supply}, +${side.escalation} each round)`,
                )}
              </span>
              {limit !== undefined && deployed > limit && (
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
      )}

      <div className="game-score-section">
        <div className="game-score-section-title">{t(`${score.round}라운드에 얻은 승점`, `VPs scored in round ${score.round}`)}</div>
        <div className="game-score-players">
          {players.map((p) => (
            <div key={p.key} className={`game-score-player ${p.color ? `game-score-player-${p.color}` : ''}`}>
              <div className="game-score-player-name">
                {p.name}
                {p.color && <span className="game-score-player-color">{localize(COLOR_LABEL[p.color])}</span>}
              </div>
              {kinds.map((k) => (
                <div key={k.key} className="game-score-kind">
                  <span className="game-score-kind-label">{k.label}</span>
                  <Stepper
                    value={current[p.key][k.key]}
                    label={`${p.name} ${k.label}`}
                    min={0}
                    onChange={(v) => save(withRoundPoints(score, index, p.key, k.key, v))}
                    className="game-score-stepper-vp"
                  />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="game-score-section">
        <div className="game-score-section-title">{t('합계', 'Total')}</div>
        <div className="game-score-totals">
          {players.map((p) => (
            <div key={p.key} className="game-score-total">
              <span className={`game-score-total-num ${p.color ? `game-score-vp-${p.color}` : ''}`}>
                {totals[p.key].total}
              </span>
              <span className="game-score-total-sub">
                {t(
                  `임무 ${totals[p.key].mission} · 파괴 ${totals[p.key].kill}`,
                  `Mission ${totals[p.key].mission} · Destroyed ${totals[p.key].kill}`,
                )}
              </span>
            </div>
          ))}
        </div>
        {(specialWinReached || lead !== null) && (
          <ul className="game-score-notes">
            {specialWinReached ? (
              <li className="game-score-warn">
                {t(
                  `특수 승리 조건 충족: ${totals.me.total > totals.opponent.total ? '내가' : '상대가'} 승점 ${diff}점 차로 앞서 게임이 즉시 종료됩니다.`,
                  `Special winning condition met: ${totals.me.total > totals.opponent.total ? 'you lead' : 'opponent leads'} by ${diff} VPs, the game ends immediately.`,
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
          </ul>
        )}
      </div>
    </Modal>
  )
}

/**
 * 플레이 모드 헤더의 라운드·승점 요약 줄. 누르면 라운드와 양쪽 승점을 바꾸는 창을 연다.
 * 임무를 정했으면 게임 길이와 이번 라운드의 보급품 한도(최종 라운드는 무제한)도 함께 보여 준다.
 */
export function GameScoreBar({ races, race, roster }: { races: RaceData[]; race: RaceData; roster: Roster }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [ending, setEnding] = useState<{ score: GameScore; suggested: GameResult } | null>(null)
  const side = missionSideOf(roster)
  const score = scoreForMission(roster, side)
  const limit = side ? supplyLimitForRound(side, score.round) : undefined
  const over = limit !== undefined && limit !== null && deployedSupply(race, roster) > limit
  const myColor = roster.scenario?.color
  const opponentColor = myColor && (myColor === 'red' ? 'blue' : 'red')
  const totals = gameScoreTotals(score)

  // 유닛을 전개할 때마다 지금 인구수와 잔여 보급품을 한 번 알린다 (사용자 2026-12-27).
  // 보급품 한도를 넘었으면 경고로 띄운다 (막대의 보급품 한도 칸은 계속 빨갛게 남는다)
  const deployed = deployedSupply(race, roster)
  const lastDeployed = useRef(deployed)
  useEffect(() => {
    const before = lastDeployed.current
    lastDeployed.current = deployed
    if (deployed <= before) return
    let lines: string[]
    if (limit === undefined) {
      lines = [
        t(`전장의 인구수 ${deployed}`, `Deployed Supply ${deployed}`),
        t('임무를 정하면 보급품 한도와 함께 보여 드려요.', 'Pick a mission to see it against the Supply Limit.'),
      ]
    } else if (limit === null) {
      lines = [
        t(`전장의 인구수 ${deployed}`, `Deployed Supply ${deployed}`),
        t(`${score.round}라운드는 최종 라운드라 보급품 한도가 무제한이에요.`, `Round ${score.round} is the final round: no Supply Limit.`),
      ]
    } else if (deployed > limit) {
      lines = [
        t(`보급품 한도 초과: 인구수 ${deployed} / ${limit}`, `Over the Supply Limit: ${deployed} / ${limit}`),
        t(
          `${score.round}라운드에는 전장의 인구수 합이 ${josa(String(limit), '을/를')} 넘을 수 없어요.`,
          `In round ${score.round}, deployed Supply can't exceed ${limit}.`,
        ),
      ]
    } else {
      lines = [
        t(`인구수 ${deployed} / 보급품 한도 ${limit}`, `Supply ${deployed} / Supply Limit ${limit}`),
        t(
          `${score.round}라운드 잔여 보급품 ${limit - deployed}`,
          `Round ${score.round}: ${limit - deployed} Supply left`,
        ),
      ]
    }
    showTopToast({ key: 'supply-deploy', tone: over ? 'warn' : 'info', lines })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deployed])

  return (
    <>
      <div className="game-score-row">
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
            <span className={`game-score-bar-value ${myColor ? `game-score-vp-${myColor}` : ''}`}>{totals.me.total}</span>
            <span className="game-score-bar-sep">:</span>
            <span className={`game-score-bar-value ${opponentColor ? `game-score-vp-${opponentColor}` : ''}`}>{totals.opponent.total}</span>
          </span>
        </button>
        {/* 라운드의 단계마다 확인할 것을 보여 주는 안내 창 (정보만, 게임 상태는 바꾸지 않는다) */}
        <button
          type="button"
          className="round-guide-btn"
          onClick={() => setGuideOpen(true)}
          aria-label={t('라운드 진행 안내', 'Round guide')}
          title={t('라운드 진행 안내', 'Round guide')}
        >
          ?
        </button>
      </div>
      {guideOpen && <RoundGuideModal race={race} roster={roster} onClose={() => setGuideOpen(false)} />}
      {open && (
        <ScoreModal
          race={race}
          roster={roster}
          onClose={() => setOpen(false)}
          onEndGame={(score, suggested) => setEnding({ score, suggested })}
        />
      )}
      {ending && (
        <GameEndModal
          races={races}
          roster={roster}
          score={ending.score}
          suggested={ending.suggested}
          onClose={() => setEnding(null)}
          onSaved={() => {
            setEnding(null)
            setOpen(false)
          }}
        />
      )}
    </>
  )
}
