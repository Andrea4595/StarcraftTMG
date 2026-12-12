import { useState, type CSSProperties } from 'react'
import type { RaceData, Roster } from '../../types'
import { findMissionCard, scaleForMineralCap } from '../../data/scenario'
import { useLocalize, useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import {
  isOverLimit,
  missionSideFor,
  planMissionIds,
  planRounds,
  planUnits,
  plannedRound,
  type PlanRound,
  type PlanUnit,
} from '../deployPlan'
import { Modal } from './Modal'
import { ScenarioIcon } from './scenarioIcons'
import '../deployPlan.css'

function useUnitLabel() {
  const localize = useLocalize()
  return (u: PlanUnit) => `${localize(u.unit.name)}${u.ordinal ? ` ${u.ordinal}` : ''}`
}

/** 라운드 머리칸: 1R, 전장 인구수/보급품 한도 */
function RoundHead({ r }: { r: PlanRound }) {
  const t = useT()
  const over = isOverLimit(r)
  return (
    <div className={`deploy-plan-head ${over ? 'deploy-plan-over' : ''}`}>
      <span className="deploy-plan-head-round">{t(`${r.round}R`, `R${r.round}`)}</span>
      <span className="deploy-plan-head-supply">
        {r.limit === null ? (
          <>
            {r.used}/<span aria-label={t('무제한', 'unlimited')}>∞</span>
          </>
        ) : (
          `${r.used}/${r.limit}`
        )}
      </span>
    </div>
  )
}

/** 라운드별 전개 계획 창: 유닛마다 전개할 라운드를 눌러 정한다 */
export function DeployPlanModal({
  race,
  roster,
  initialMissionId,
  onClose,
}: {
  race: RaceData
  roster: Roster
  initialMissionId?: string
  onClose: () => void
}) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()
  const label = useUnitLabel()
  const missionIds = planMissionIds(roster)
  const [missionId, setMissionId] = useState(
    initialMissionId && missionIds.includes(initialMissionId) ? initialMissionId : missionIds[0],
  )
  const side = missionSideFor(roster, missionId)
  const units = planUnits(race, roster)
  if (!side) return null
  const rounds = planRounds(roster, missionId, side, units)
  const firstOver = rounds.find(isOverLimit)
  const columns = { '--deploy-plan-rounds': side.length } as CSSProperties
  const chosenOnly = !roster.missionCardIds?.length && !roster.scenario && !roster.deployPlans

  return (
    <Modal
      title={t('라운드별 전개 계획', 'Deployment Plan by Round')}
      onClose={onClose}
      className="modal-panel-narrow"
      subHeader={
        <div className="deploy-plan-sub">
          {chosenOnly ? (
            <label className="deploy-plan-mission-select">
              <span>{t('임무', 'Mission')}</span>
              <select value={missionId} onChange={(e) => setMissionId(e.target.value)}>
                {missionIds.map((id) => (
                  <option key={id} value={id}>
                    {localize(findMissionCard(id)!.name)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            missionIds.length > 1 && (
              <div className="deploy-plan-missions" role="tablist">
                {missionIds.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={id === missionId}
                    className={`btn deploy-plan-mission ${id === missionId ? 'deploy-plan-mission-on' : ''}`}
                    onClick={() => setMissionId(id)}
                  >
                    <ScenarioIcon kind="mission" id={id} scale={scaleForMineralCap(roster.mineralCap)} size={15} />
                    {localize(findMissionCard(id)!.name)}
                  </button>
                ))}
              </div>
            )
          )}
          <div className="deploy-plan-stats">
            {missionIds.length === 1 && !chosenOnly && <strong>{localize(findMissionCard(missionId)!.name)} · </strong>}
            {t(
              `시작 보급품 ${side.supply}, 라운드마다 +${side.escalation}, ${side.length}라운드`,
              `Starting supply ${side.supply}, +${side.escalation} each round, ${side.length} rounds`,
            )}
          </div>
          <div className="deploy-plan-row deploy-plan-head-row" style={columns}>
            <div className="deploy-plan-head-label">
              <span>{t('전장 인구수', 'Fielded supply')}</span>
              <span>{t('/ 보급품 한도', '/ Limit')}</span>
            </div>
            {rounds.map((r) => (
              <RoundHead key={r.round} r={r} />
            ))}
          </div>
        </div>
      }
    >
      {units.length === 0 ? (
        <div className="roster-empty">{t('유닛을 먼저 추가하세요.', 'Add units first.')}</div>
      ) : (
        <div className="deploy-plan-grid">
          {units.map((u) => {
            const planned = plannedRound(roster, missionId, u.entry.id, side.length)
            const name = label(u)
            return (
              <div key={u.entry.id} className="deploy-plan-row" style={columns}>
                <div className="deploy-plan-unit">
                  <span className="deploy-plan-unit-name">{name}</span>
                  <span className="deploy-plan-unit-supply">
                    {t(`인구수 ${u.supply}`, `Supply ${u.supply}`)}
                  </span>
                </div>
                {rounds.map((r) => {
                  const on = planned === r.round
                  const fielded = planned !== undefined && r.round > planned
                  const fallback = planned === undefined && r.round === side.length
                  // 이 라운드에 전개하면 그 라운드부터 끝까지 넘치는지 (보급품 한도는 라운드마다 늘기만 하므로 이 라운드만 보면 된다)
                  const extra = planned !== undefined && planned <= r.round ? 0 : u.supply
                  const wouldOver = !on && r.limit !== null && r.used + extra > r.limit
                  return (
                    <button
                      key={r.round}
                      type="button"
                      className={[
                        'deploy-plan-cell',
                        on && 'deploy-plan-cell-on',
                        fielded && 'deploy-plan-cell-field',
                        fallback && 'deploy-plan-cell-final',
                        on && isOverLimit(r) && 'deploy-plan-cell-over',
                        wouldOver && 'deploy-plan-cell-tight',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      aria-pressed={on}
                      aria-label={t(`${name} ${r.round}라운드에 전개`, `Deploy ${name} in round ${r.round}`)}
                      onClick={() => store.setDeployRound(roster.id, missionId, u.entry.id, on ? null : r.round)}
                    >
                      {on ? t('전개', 'Deploy') : ''}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      )}

      {firstOver && (
        <div className="deploy-plan-warn">
          {t(
            `${firstOver.round}라운드에 전장의 인구수 ${firstOver.used}가 보급품 한도 ${firstOver.limit}를 넘습니다.`,
            `Round ${firstOver.round}: supply on the battlefield (${firstOver.used}) is over the Supply Limit (${firstOver.limit}).`,
          )}
        </div>
      )}
      <ul className="deploy-plan-notes">
        <li>
          {t(
            '칸을 누르면 그 라운드에 전개합니다. 다시 누르면 계획에서 뺍니다.',
            'Tap a cell to deploy in that round. Tap again to remove it from the plan.',
          )}
        </li>
        <li>
          {t(
            '계획에 없는 유닛은 최종 라운드(보급품 한도 무제한)에 전개합니다.',
            'Units not in the plan deploy in the final round (unlimited Supply Limit).',
          )}
        </li>
        <li>
          {t(
            '전개한 유닛은 파괴되지 않는다고 보고 계산합니다. 파괴되면 그만큼 잔여 보급품이 생깁니다.',
            'Assumes deployed units survive. Losses free up remaining supply.',
          )}
        </li>
      </ul>
    </Modal>
  )
}

/** 로스터 편집 화면의 '라운드별 전개 계획' 칸: 임무마다 계획 요약 한 줄, 누르면 계획 창 */
export function DeployPlanSection({ race, roster }: { race: RaceData; roster: Roster }) {
  const localize = useLocalize()
  const t = useT()
  const [open, setOpen] = useState<string | null>(null)
  const units = planUnits(race, roster)
  if (units.length === 0) return null
  const missionIds = planMissionIds(roster)
  const listed = roster.missionCardIds?.length || roster.scenario || roster.deployPlans ? missionIds : []
  const scale = scaleForMineralCap(roster.mineralCap)

  return (
    <>
      <div className="roster-section-title-row scenario-roster-divider">
        <span className="roster-section-title">{t('라운드별 전개 계획', 'Deployment Plan')}</span>
      </div>
      <div className="deploy-plan-summary">
        {listed.map((id) => {
          const side = missionSideFor(roster, id)
          if (!side) return null
          const rounds = planRounds(roster, id, side, units)
          const planned = units.filter((u) => plannedRound(roster, id, u.entry.id, side.length) !== undefined).length
          return (
            <button key={id} type="button" className="deploy-plan-summary-row" onClick={() => setOpen(id)}>
              <span className="deploy-plan-summary-name">
                <ScenarioIcon kind="mission" id={id} scale={scale} size={15} />
                {localize(findMissionCard(id)!.name)}
              </span>
              {planned === 0 ? (
                <span className="deploy-plan-summary-empty">{t('계획 없음', 'No plan')}</span>
              ) : (
                <span className="deploy-plan-summary-rounds">
                  {rounds.map((r) => (
                    <span key={r.round} className={`deploy-plan-summary-round ${isOverLimit(r) ? 'deploy-plan-over' : ''}`}>
                      <span className="deploy-plan-summary-r">{t(`${r.round}R`, `R${r.round}`)}</span>
                      {r.limit === null ? `${r.used}` : `${r.used}/${r.limit}`}
                    </span>
                  ))}
                </span>
              )}
            </button>
          )
        })}
        {listed.length === 0 && (
          <button type="button" className="btn" onClick={() => setOpen(missionIds[0])}>
            {t('+ 계획 짜기', '+ Make a plan')}
          </button>
        )}
      </div>
      {open && (
        <DeployPlanModal race={race} roster={roster} initialMissionId={open} onClose={() => setOpen(null)} />
      )}
    </>
  )
}

/** 플레이 모드 라운드·승점 창에 넣는 한 줄: 이번 라운드에 전개하기로 한 유닛 */
export function DeployPlanRoundNote({ race, roster, round }: { race: RaceData; roster: Roster; round: number }) {
  const t = useT()
  const label = useUnitLabel()
  const missionId = roster.scenario?.missionId
  const side = missionId ? missionSideFor(roster, missionId) : undefined
  if (!missionId || !side || !roster.deployPlans?.[missionId]) return null
  const units = planUnits(race, roster)
  const r = planRounds(roster, missionId, side, units)[round - 1]
  if (!r) return null
  const listed = r.round === side.length ? r.deploying.filter((u) => !u.entry.dead) : r.deploying
  return (
    <div className="deploy-plan-round-note">
      <span className="deploy-plan-round-note-label">{t('전개 계획', 'Plan')}</span>
      {listed.length === 0
        ? t('이번 라운드에 전개할 유닛 없음', 'Nothing to deploy this round')
        : listed.map((u) => (
            <span
              key={u.entry.id}
              className={`deploy-plan-round-chip ${u.entry.spawnedTierIndex !== undefined || u.entry.dead ? 'deploy-plan-round-chip-done' : ''}`}
            >
              {(u.entry.spawnedTierIndex !== undefined || u.entry.dead) && '✓ '}
              {label(u)}
            </span>
          ))}
    </div>
  )
}
