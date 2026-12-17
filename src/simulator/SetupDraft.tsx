import { useEffect, useState, type CSSProperties } from 'react'
import { BATTLEFIELD_CARDS, MISSION_CARDS, findBattlefieldCard, findMissionCard, type EngagementScale } from '../data/scenario'
import { engineRng, rollOff, type Side } from '../engine'
import { useLocalize, useT } from '../LangContext'
import { Modal } from '../roster/components/Modal'
import { ScenarioDetailModal, type ScenarioDetail, type ScenarioKind } from '../roster/components/ScenarioCardsSection'
import { ScenarioDraftRowStep } from '../roster/components/ScenarioDraftRowStep'
import { ScenarioIcon } from '../roster/components/scenarioIcons'
import { BattlefieldMap, ScenarioGlance } from '../roster/components/ScenarioViews'
import { DieFace } from '../roster/components/DiceHelperModal'
import { EMPTY_DRAFT_ROWS, clickDraftCard, idOfKey, isRemoving, isRowDone, keyOf, type DraftRow, type DraftRows, type Owner } from '../roster/scenarioDraft'
import '../roster/scenario.css'

/** 드래프트 화면의 me/op = 청색(A)/적색(B) */
const sideOf = (o: Owner): Side => (o === 'me' ? 'A' : 'B')
const ownerOf = (s: Side): Owner => (s === 'A' ? 'me' : 'op')

/** 가져온 카드 2장: 로스터에 정해 둔 카드, 모자라면 무작위로 채운다 (같은 카드 두 장은 안 됨, 9.2) */
function bringCards(kind: ScenarioKind, fromRoster: string[] | undefined): { ids: string[]; random: boolean } {
  const all = (kind === 'mission' ? MISSION_CARDS : BATTLEFIELD_CARDS).map((c) => c.id)
  const ids = [...new Set((fromRoster ?? []).filter((id) => all.includes(id)))].slice(0, 2)
  const random = ids.length < 2
  while (ids.length < 2) {
    const rest = all.filter((id) => !ids.includes(id))
    ids.push(rest[Math.floor(Math.random() * rest.length)])
  }
  return { ids, random }
}

/** 무작위로 고르기: 빼기 단계면 아직 안 뺀 카드, 고르기 단계면 남은 카드 중 하나 */
function randomClick(row: DraftRow, keys: string[]): DraftRow {
  const pool = keys.filter((k) => !row.removed.includes(k))
  return clickDraftCard(row, pool[Math.floor(Math.random() * pool.length)])
}

type Step = 'cards' | 'rolloff' | 'mission' | 'battlefield' | 'done'

/**
 * 시작 화면의 '카드 드래프트' (기본 규칙서 9.2 임무 선택 및 드래프트).
 * 양쪽이 임무 2장 + 전장 2장을 가져오고, 굴림 대결(2D6) 승자가 임무 또는 전장 선정권을 고른다. 선정권이 없는 쪽이
 * 4장 중 2장을 빼고, 선정권을 가진 쪽이 남은 2장 중 1장을 고른다. 자동(AI)인 쪽은 무작위로 정한다.
 * 시뮬레이터는 색이 이미 정해져 있다 (청색 = 아래, 적색 = 위).
 */
export function SetupDraft({
  scale,
  names,
  ai,
  rosterCards,
  onDone,
  onClose,
}: {
  scale: EngagementScale
  names: Record<Side, string>
  ai: Record<Side, boolean>
  /** 로스터에서 불러온 쪽이면 그 로스터의 임무·전장 카드 */
  rosterCards: Partial<Record<Side, { missions?: string[]; battlefields?: string[] }>>
  onDone: (missionId: string, battlefieldId: string) => void
  onClose: () => void
}) {
  const t = useT()
  const localize = useLocalize()
  const [step, setStep] = useState<Step>('cards')
  const [brought] = useState(() => {
    const of = (s: Side) => ({
      missions: bringCards('mission', rosterCards[s]?.missions),
      battlefields: bringCards('battlefield', rosterCards[s]?.battlefields),
    })
    return { A: of('A'), B: of('B') }
  })
  const [roll, setRoll] = useState<ReturnType<typeof rollOff> | null>(null)
  const [missionControl, setMissionControl] = useState<Side | null>(null)
  const [rows, setRows] = useState<DraftRows>(EMPTY_DRAFT_ROWS)
  const [detail, setDetail] = useState<ScenarioDetail | null>(null)

  const who = (o: Owner) => names[sideOf(o)]
  const nameOf = (kind: ScenarioKind) => (id: string) =>
    localize(kind === 'mission' ? (findMissionCard(id)?.name ?? { ko: id, en: id }) : (findBattlefieldCard(id)?.sides[scale].name ?? { ko: id, en: id }))
  const idsOf = (kind: ScenarioKind, s: Side) => (kind === 'mission' ? brought[s].missions.ids : brought[s].battlefields.ids)
  const controlOf = (kind: ScenarioKind): Side | null => (missionControl ? (kind === 'mission' ? missionControl : missionControl === 'A' ? 'B' : 'A') : null)

  // 자동(AI)인 쪽의 차례면 잠깐 뒤 무작위로 정한다
  useEffect(() => {
    if (step === 'rolloff' && roll && !missionControl && ai[roll.winner]) {
      const id = window.setTimeout(() => setMissionControl(Math.random() < 0.5 ? roll.winner : roll.winner === 'A' ? 'B' : 'A'), 600)
      return () => window.clearTimeout(id)
    }
    if (step !== 'mission' && step !== 'battlefield') return
    const kind = step
    const row = rows[kind]
    const control = controlOf(kind)
    if (!control || isRowDone(row)) return
    const actor: Side = isRemoving(row) ? (control === 'A' ? 'B' : 'A') : control
    if (!ai[actor]) return
    const keys = [...idsOf(kind, 'A').map((id) => keyOf('me', id)), ...idsOf(kind, 'B').map((id) => keyOf('op', id))]
    const id = window.setTimeout(() => setRows((r) => ({ ...r, [kind]: randomClick(r[kind], keys) })), 500)
    return () => window.clearTimeout(id)
  })

  const cardList = (kind: ScenarioKind, s: Side) => (
    <ul className="sim-draft-cards">
      {idsOf(kind, s).map((id) => (
        <li key={id} className="sim-draft-card">
          {kind === 'battlefield' && <ScenarioGlance kind={kind} id={id} scale={scale} />}
          <span className="scenario-draft-main">
            <button type="button" className="scenario-draft-name" onClick={() => setDetail({ kind, id })}>
              <ScenarioIcon kind={kind} id={id} scale={scale} />
              {nameOf(kind)(id)}
            </button>
            {kind === 'mission' && <ScenarioGlance kind={kind} id={id} scale={scale} />}
          </span>
        </li>
      ))}
    </ul>
  )

  const body = (() => {
    if (step === 'cards')
      return (
        <>
          <p className="sim-help">
            {t('카드 이름을 누르면 내용을 볼 수 있어요.', 'Tap a name to read the card.')}
          </p>
          <div className="sim-draft-sides">
            {(['B', 'A'] as Side[]).map((s) => (
              <section key={s} className={`sim-draft-side sim-draft-side-${s}`}>
                <b>{names[s]}</b>
                <small>
                  {t('임무', 'Missions')}
                  {brought[s].missions.random ? t(' · 무작위', ' · random') : t(' · 로스터', ' · roster')}
                </small>
                {cardList('mission', s)}
                <small>
                  {t('전장', 'Deployments')}
                  {brought[s].battlefields.random ? t(' · 무작위', ' · random') : t(' · 로스터', ' · roster')}
                </small>
                {cardList('battlefield', s)}
              </section>
            ))}
          </div>
          <button type="button" className="btn sim-primary" onClick={() => setStep('rolloff')}>
            {t('다음: 굴림 대결', 'Next: roll-off')}
          </button>
        </>
      )
    if (step === 'rolloff')
      return (
        <>
          <p className="sim-help">
            {t('이긴 쪽이 임무·전장 선정권 중 하나를 골라요.', 'The winner picks Mission or Deployment control.')}
          </p>
          <div className="sim-rolloff">
            {(['B', 'A'] as Side[]).map((s) => (
              <div key={s} className={`sim-rolloff-side ${roll?.winner === s ? 'is-winner' : ''}`}>
                <span className="sim-rolloff-dice">
                  {[0, 1].map((i) => (
                    <span key={i} className={`sim-die-big sim-die-${s}`}>
                      {roll ? <DieFace value={roll[s][i]} /> : <span>?</span>}
                    </span>
                  ))}
                </span>
                <b>
                  {names[s]}
                  {roll ? ` ${roll[s][0] + roll[s][1]}` : ''}
                </b>
              </div>
            ))}
          </div>
          {!roll ? (
            <button type="button" className="btn sim-primary" onClick={() => setRoll(rollOff(engineRng))}>
              {t('굴림 대결', 'Roll off')}
            </button>
          ) : missionControl ? (
            <>
              <p className="sim-help">
                <b>{t(`임무 선정권: ${names[missionControl]}`, `Mission control: ${names[missionControl]}`)}</b> ·{' '}
                <b>{t(`전장 선정권: ${names[missionControl === 'A' ? 'B' : 'A']}`, `Deployment control: ${names[missionControl === 'A' ? 'B' : 'A']}`)}</b>
              </p>
              <button type="button" className="btn sim-primary" onClick={() => setStep('mission')}>
                {t('다음: 임무 드래프트', 'Next: mission draft')}
              </button>
            </>
          ) : ai[roll.winner] ? (
            <p className="sim-help">{t(`${names[roll.winner]}(자동)이 선정권을 고르는 중…`, `${names[roll.winner]} (AI) is choosing…`)}</p>
          ) : (
            <div className="sim-row">
              <b>{t(`${names[roll.winner]}: 어느 선정권을 가질까요?`, `${names[roll.winner]}: which control?`)}</b>
              <button type="button" className="btn" onClick={() => setMissionControl(roll.winner)}>
                {t('임무 선정권', 'Mission control')}
              </button>
              <button type="button" className="btn" onClick={() => setMissionControl(roll.winner === 'A' ? 'B' : 'A')}>
                {t('전장 선정권', 'Deployment control')}
              </button>
            </div>
          )}
        </>
      )
    if (step === 'mission' || step === 'battlefield') {
      const kind = step
      const control = controlOf(kind)!
      const done = isRowDone(rows[kind])
      return (
        <>
          <ScenarioDraftRowStep
            kind={kind}
            control={ownerOf(control)}
            row={rows[kind]}
            onChange={(row) => setRows({ ...rows, [kind]: row })}
            myIds={idsOf(kind, 'A')}
            opIds={idsOf(kind, 'B')}
            scale={scale}
            who={who}
            nameOf={nameOf(kind)}
            onShowDetail={setDetail}
          />
          <button type="button" className="btn sim-primary" disabled={!done} onClick={() => setStep(kind === 'mission' ? 'battlefield' : 'done')}>
            {kind === 'mission' ? t('다음: 전장 드래프트', 'Next: deployment draft') : t('결과 보기', 'See result')}
          </button>
        </>
      )
    }
    const missionId = idOfKey(rows.mission.picked!)
    const battlefieldId = idOfKey(rows.battlefield.picked!)
    return (
      <>
        <div className="sim-draft-result">
          <span>{t('임무', 'Mission')}</span>
          <span className="scenario-draft-main">
            <button type="button" className="scenario-draft-name" onClick={() => setDetail({ kind: 'mission', id: missionId })}>
              <ScenarioIcon kind="mission" id={missionId} scale={scale} />
              {nameOf('mission')(missionId)}
            </button>
            <ScenarioGlance kind="mission" id={missionId} scale={scale} />
          </span>
          <span>{t('전장', 'Deployment')}</span>
          <span className="scenario-draft-main">
            <button type="button" className="scenario-draft-name" onClick={() => setDetail({ kind: 'battlefield', id: battlefieldId })}>
              <ScenarioIcon kind="battlefield" id={battlefieldId} scale={scale} />
              {nameOf('battlefield')(battlefieldId)}
            </button>
            {(() => {
              const card = findBattlefieldCard(battlefieldId)
              return card && <BattlefieldMap side={card.sides[scale]} />
            })()}
          </span>
        </div>
        <button type="button" className="btn sim-primary" onClick={() => onDone(missionId, battlefieldId)}>
          {t('이 임무·전장으로 정하기', 'Use this mission and deployment')}
        </button>
      </>
    )
  })()

  const steps: [Step, string, string][] = [
    ['cards', '가져온 카드', 'Cards'],
    ['rolloff', '굴림 대결', 'Roll-off'],
    ['mission', '임무', 'Mission'],
    ['battlefield', '전장', 'Deployment'],
    ['done', '결과', 'Result'],
  ]
  const at = steps.findIndex(([s]) => s === step)
  return (
    <>
      <Modal title={t('카드 드래프트 (9.2)', 'Card draft (9.2)')} onClose={onClose} className="modal-panel-narrow">
        <div className="sim-app sim-in-modal sim-panel-body sim-draft" style={{ '--sim-A': '#3b82f6', '--sim-B': '#ef4444' } as CSSProperties}>
          <ol className="sim-draft-steps">
            {steps.map(([s, ko, en], i) => (
              <li key={s} className={i === at ? 'is-on' : i < at ? 'is-done' : ''}>
                {t(ko, en)}
              </li>
            ))}
          </ol>
          {body}
        </div>
      </Modal>
      {detail && <ScenarioDetailModal detail={detail} scale={scale} onClose={() => setDetail(null)} />}
    </>
  )
}
