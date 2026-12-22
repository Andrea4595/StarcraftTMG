/**
 * 친구와 대전: 친구가 들어온 뒤 둘이 임무·전장을 드래프트로 정하는 화면 (기본 규칙서 9.2).
 * 1) 각자 임무 2장·전장 2장을 고른다 (로스터에 넣어 둔 카드가 처음부터 체크돼 있다)
 * 2) 굴림 대결(방 시드) 승자가 임무 또는 전장 선정권을 고른다
 * 3) 임무·전장마다 선정권이 없는 쪽이 4장 중 2장을 빼고, 선정권을 가진 쪽이 남은 2장 중 1장을 고른다
 * 모든 단계는 방 문서(draft)에 쓰고, 두 기기가 같은 문서를 보고 그린다. 끝나면 방장 기기가 판 설정을 바꾸고 게임을 연다.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { BATTLEFIELD_CARDS, MISSION_CARDS, SCALE_LABEL, findBattlefieldCard, findMissionCard, type EngagementScale } from '../data/scenario'
import type { Roster } from '../types'
import { Modal } from '../components/Modal'
import { raceNameLabel } from '../components/card/gameTerms'
import { RosterExportView } from '../roster/components/RosterExportView'
import { RACE_DATA } from './races'
import { NetRosterChooser } from './NetRosterChooser'
import { NetChat } from './NetChat'
import { NetExperimentalNote } from './NetExperimentalNote'
import { other, type Side } from '../engine'
import { useLocalize, useT } from '../LangContext'
import { DieFace } from '../components/DieFace'
import { ScenarioDetailModal, type ScenarioDetail, type ScenarioKind } from '../roster/components/ScenarioCardsSection'
import { ScenarioDraftRowStep } from '../roster/components/ScenarioDraftRowStep'
import { ScenarioIcon } from '../roster/components/scenarioIcons'
import { BattlefieldMap, ScenarioGlance } from '../roster/components/ScenarioViews'
import { type DraftRow, type Owner } from '../roster/scenarioDraft'
import '../roster/scenario.css'
import { finishDraft, setDraftBring, setDraftControl, setDraftOn, setDraftRow, setRoomRoster, setRoomScale, unpackRoster, type DraftBring, type RoomDoc } from './net'
import { saveRosterScenario } from './rosterImport'
import { actorOf, bringReady, controlOf, defaultBring, draftResult, draftRoll, draftStage, rowOf, type NetDraftStage } from './netDraft'

/** ScenarioDraftRowStep의 me/op = 청색(A)/적색(B) */
const sideOf = (o: Owner): Side => (o === 'me' ? 'A' : 'B')
const ownerOf = (s: Side): Owner => (s === 'A' ? 'me' : 'op')

export function NetDraft({ id, room, me, uid, onLeave, top }: { id: string; room: RoomDoc; me: Side; uid: string; onLeave: () => void; top?: ReactNode }) {
  const t = useT()
  const localize = useLocalize()
  const d = room.draft ?? { on: true }
  const scale = room.setup.scale
  const stage = draftStage(d)
  const roll = useMemo(() => draftRoll(room.seed), [room.seed])
  const [detail, setDetail] = useState<ScenarioDetail | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const colorName = (s: Side) => (s === 'A' ? t('청색', 'Blue') : t('적색', 'Red'))
  const who = (s: Side) => (s === me ? t(`${colorName(s)} (나)`, `${colorName(s)} (you)`) : t(`${colorName(s)} (상대)`, `${colorName(s)} (opponent)`))
  const nameOf = (kind: ScenarioKind) => (cid: string) =>
    localize(kind === 'mission' ? (findMissionCard(cid)?.name ?? { ko: cid, en: cid }) : (findBattlefieldCard(cid)?.sides[scale].name ?? { ko: cid, en: cid }))

  const write = async (f: () => Promise<unknown>) => {
    setBusy(true)
    setFailed(false)
    try {
      await f()
    } catch (e) {
      console.warn('draft write failed', e)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  // 끝나면 방장 기기가 판 설정(임무·전장)을 바꾸고 게임을 연다
  const finishing = useRef(false)
  useEffect(() => {
    if (stage !== 'done' || me !== 'A' || finishing.current) return
    finishing.current = true
    const r = draftResult(d)
    const setup = r ? { ...room.setup, missionId: r.missionId, presetId: `deploy:${r.battlefieldId}` } : room.setup
    void finishDraft(id, setup).catch((e) => {
      console.warn('finish draft failed', e)
      finishing.current = false
      setFailed(true)
    })
  })

  const body = (() => {
    if (stage === 'bring') return <PrepStep room={room} me={me} d={d} busy={busy} write={write} who={who} nameOf={nameOf} onShowDetail={setDetail} id={id} />
    if (stage === 'control') {
      const winner = roll.winner
      return (
        <>
          <BroughtCards d={d} who={who} nameOf={nameOf} scale={scale} onShowDetail={setDetail} />
          <p className="sim-help">{t('굴림 대결에서 이긴 쪽이 임무·전장 선정권 중 하나를 골라요.', 'The roll-off winner picks Mission or Deployment control.')}</p>
          <div className="sim-rolloff">
            {(['B', 'A'] as Side[]).map((s) => (
              <div key={s} className={`sim-rolloff-side ${winner === s ? 'is-winner' : ''}`}>
                <span className="sim-rolloff-dice">
                  {[0, 1].map((i) => (
                    <span key={i} className={`sim-die-big sim-die-${s}`}>
                      <DieFace value={roll[s][i]} />
                    </span>
                  ))}
                </span>
                <b>
                  {who(s)} {roll[s][0] + roll[s][1]}
                </b>
              </div>
            ))}
          </div>
          {winner === me ? (
            <div className="sim-row">
              <b>{t('어느 선정권을 가질까요?', 'Which control do you take?')}</b>
              <button type="button" className="btn" disabled={busy} onClick={() => void write(() => setDraftControl(id, me))}>
                {t('임무 선정권', 'Mission control')}
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => void write(() => setDraftControl(id, other(me)))}>
                {t('전장 선정권', 'Deployment control')}
              </button>
            </div>
          ) : (
            <p className="sim-net-wait">
              <span className="sim-net-dot" /> {t('상대가 선정권을 고르는 중…', 'Opponent is choosing control…')}
            </p>
          )}
        </>
      )
    }
    if (stage === 'mission' || stage === 'battlefield') return <RowStep key={stage} kind={stage} id={id} d={d} me={me} scale={scale} who={who} nameOf={nameOf(stage)} onShowDetail={setDetail} write={write} busy={busy} />
    const r = draftResult(d)
    if (!r)
      return (
        <p className="sim-net-wait">
          <span className="sim-net-dot" /> {t('게임을 여는 중…', 'Opening the game…')}
        </p>
      )
    return (
      <>
        <div className="sim-draft-result">
          <span>{t('임무', 'Mission')}</span>
          <span className="scenario-draft-main">
            <button type="button" className="scenario-draft-name" onClick={() => setDetail({ kind: 'mission', id: r.missionId })}>
              <ScenarioIcon kind="mission" id={r.missionId} scale={scale} />
              {nameOf('mission')(r.missionId)}
            </button>
            <ScenarioGlance kind="mission" id={r.missionId} scale={scale} />
          </span>
          <span>{t('전장', 'Deployment')}</span>
          <span className="scenario-draft-main">
            <button type="button" className="scenario-draft-name" onClick={() => setDetail({ kind: 'battlefield', id: r.battlefieldId })}>
              <ScenarioIcon kind="battlefield" id={r.battlefieldId} scale={scale} />
              {nameOf('battlefield')(r.battlefieldId)}
            </button>
            {(() => {
              const card = findBattlefieldCard(r.battlefieldId)
              return card && <BattlefieldMap side={card.sides[scale]} />
            })()}
          </span>
        </div>
        <p className="sim-net-wait">
          <span className="sim-net-dot" /> {t('게임을 여는 중…', 'Opening the game…')}
        </p>
      </>
    )
  })()

  const steps: [NetDraftStage, string, string][] = [
    ['bring', '준비', 'Setup'],
    ['control', '굴림 대결', 'Roll-off'],
    ['mission', '임무', 'Mission'],
    ['battlefield', '전장', 'Deployment'],
    ['done', '결과', 'Result'],
  ]
  const at = steps.findIndex(([s]) => s === stage)
  return (
    <div className="sim-net sim-draft sim-net-draft" style={{ '--sim-A': '#3b82f6', '--sim-B': '#ef4444' } as CSSProperties}>
      <h2>{stage === 'bring' ? t('멀티 대전 준비', 'Multiplayer setup') : t('임무·전장 드래프트', 'Mission & deployment draft')}</h2>
      {stage === 'bring' && <NetExperimentalNote />}
      {top}
      {d.on && <ol className="sim-draft-steps">
        {steps.map(([s, ko, en], i) => (
          <li key={s} className={i === at ? 'is-on' : i < at ? 'is-done' : ''}>
            {t(ko, en)}
          </li>
        ))}
      </ol>}
      {body}
      {failed && <p className="sim-bad">{t('보내지 못했어요. 다시 눌러 주세요.', "Couldn't send. Try again.")}</p>}
      <div className="sim-net-actions">
        <button type="button" className="btn" onClick={onLeave}>
          {t('그만두기', 'Cancel')}
        </button>
      </div>
      {detail && <ScenarioDetailModal detail={detail} scale={scale} onClose={() => setDetail(null)} />}
      <NetChat room={id} uid={uid} me={me} players={room.players} moveCount={() => 0} sideName={colorName} style={{ '--sim-A': '#3b82f6', '--sim-B': '#ef4444' } as CSSProperties} />
    </div>
  )
}

type Write = (f: () => Promise<unknown>) => Promise<void>

/**
 * 준비 화면: 내 로스터, 상대 로스터 보기, 전장 규모·드래프트 여부(방장), 가져갈 임무 2장·전장 2장, 준비 완료.
 * 둘 다 준비 완료하면 굴림 대결로 넘어가고, 그 뒤로는 로스터를 바꿀 수 없다.
 */
function PrepStep({
  id,
  room,
  me,
  d,
  busy,
  write,
  who,
  nameOf,
  onShowDetail,
}: {
  id: string
  room: RoomDoc
  me: Side
  d: NonNullable<RoomDoc['draft']>
  busy: boolean
  write: Write
  who: (s: Side) => string
  nameOf: (k: ScenarioKind) => (id: string) => string
  onShowDetail: (x: ScenarioDetail) => void
}) {
  const t = useT()
  const localize = useLocalize()
  const scale = room.setup.scale
  const mine = unpackRoster(me === 'A' ? room.rosterA : room.rosterB!)
  const theirsRaw = me === 'A' ? room.rosterB : room.rosterA
  const theirs = theirsRaw ? unpackRoster(theirsRaw) : null
  const ready = d[me]
  const oppReady = !!d[other(me)]
  const host = me === 'A'
  const [bring, setBring] = useState<DraftBring>(() => ready ?? defaultBring(mine.missionCardIds, mine.battlefieldCardIds))
  // 로스터를 바꾸면 그 로스터에 넣어 둔 카드로 다시 체크
  const rosterKey = mine.id
  const [seenRoster, setSeenRoster] = useState(rosterKey)
  if (seenRoster !== rosterKey) {
    setSeenRoster(rosterKey)
    setBring(defaultBring(mine.missionCardIds, mine.battlefieldCardIds))
  }
  const [viewing, setViewing] = useState<Roster | null>(null)
  const raceName = (r: Roster) => {
    const race = RACE_DATA.find((x) => x.id === r.raceId)
    return race ? t(raceNameLabel(race.name, 'ko'), race.name) : ''
  }
  const mission = MISSION_CARDS.find((m) => m.id === room.setup.missionId)
  const deploy = room.setup.presetId.startsWith('deploy:') ? findBattlefieldCard(room.setup.presetId.slice('deploy:'.length)) : null

  const toggle = (kind: 'm' | 'b', cid: string) =>
    setBring((x) => {
      const list = x[kind]
      if (list.includes(cid)) return { ...x, [kind]: list.filter((v) => v !== cid) }
      if (list.length >= 2) return x
      return { ...x, [kind]: [...list, cid] }
    })
  const section = (kind: ScenarioKind) => {
    const k = kind === 'mission' ? 'm' : 'b'
    const list = (ready ?? bring)[k]
    const cards = kind === 'mission' ? MISSION_CARDS : BATTLEFIELD_CARDS
    return (
      <section className="sim-bring">
        <h3>
          {kind === 'mission' ? t('임무 카드', 'Mission cards') : t('전장 카드', 'Deployment cards')} <span className={list.length === 2 ? 'sim-bring-ok' : ''}>{list.length}/2</span>
        </h3>
        <ul className="sim-bring-list">
          {cards
            .filter((c) => !ready || list.includes(c.id))
            .map((c) => {
              const on = list.includes(c.id)
              return (
                <li key={c.id} className={`sim-bring-item ${on ? 'is-on' : ''}`}>
                  <label>
                    <input type="checkbox" checked={on} disabled={!!ready || (!on && list.length >= 2)} onChange={() => toggle(k, c.id)} />
                    <ScenarioIcon kind={kind} id={c.id} scale={scale} />
                    <span>{nameOf(kind)(c.id)}</span>
                  </label>
                  <button type="button" className="btn sim-bring-info" onClick={() => onShowDetail({ kind, id: c.id })} aria-label={t('카드 보기', 'View card')}>
                    {t('보기', 'View')}
                  </button>
                </li>
              )
            })}
        </ul>
      </section>
    )
  }
  const canReady = !d.on || bringReady(bring)
  return (
    <>
      <section className="sim-prep-box">
        <h3>{t('내 로스터', 'My roster')} <span className="sim-prep-who">{who(me)}</span></h3>
        <NetRosterChooser side={me} picked={mine} disabled={!!ready || busy} onPick={(r) => void write(() => setRoomRoster(id, me, r))} />
        {ready && <p className="sim-help">{t('준비 완료를 취소하면 로스터를 바꿀 수 있어요.', 'Cancel ready to change your roster.')}</p>}
      </section>
      <section className="sim-prep-box">
        <h3>{t('상대 로스터', "Opponent's roster")} <span className="sim-prep-who">{who(other(me))}</span></h3>
        {theirs ? (
          <div className="sim-prep-opp">
            <span>
              <b>{theirs.name}</b> ({raceName(theirs)})
            </span>
            <span className={`sim-prep-ready ${oppReady ? 'is-on' : ''}`}>{oppReady ? t('준비 완료', 'Ready') : t('준비 중', 'Not ready')}</span>
            <button type="button" className="btn" onClick={() => setViewing(theirs)}>
              {t('로스터 보기', 'View roster')}
            </button>
          </div>
        ) : (
          <p className="sim-net-wait">
            <span className="sim-net-dot" /> {t('친구를 기다리는 중…', 'Waiting for your friend…')}
          </p>
        )}
      </section>
      <section className="sim-prep-box">
        <h3>{t('게임 설정', 'Game settings')}</h3>
        {host ? (
          <>
            <div className="sim-seg sim-scale-seg" role="group" aria-label={t('전장 규모', 'Engagement scale')}>
              {(['skirmish', 'standard'] as EngagementScale[]).map((sc) => (
                <button key={sc} type="button" className={`btn ${scale === sc ? 'is-on' : ''}`} aria-pressed={scale === sc} disabled={busy} onClick={() => scale !== sc && void write(() => setRoomScale(id, sc))}>
                  {localize(SCALE_LABEL[sc])}
                </button>
              ))}
            </div>
            <label className="sim-net-toggle">
              <input type="checkbox" checked={!!d.on} disabled={busy} onChange={(e) => void write(() => setDraftOn(id, e.target.checked))} />
              {t('임무·전장은 드래프트로 정하기 (9.2)', 'Draft the mission & deployment (9.2)')}
            </label>
            <p className="sim-help">{t('규모나 드래프트를 바꾸면 둘 다 준비 완료가 풀려요.', 'Changing these clears both players’ ready.')}</p>
          </>
        ) : (
          <p>
            {t('전장 규모', 'Scale')}: <b>{localize(SCALE_LABEL[scale])}</b> · {d.on ? t('임무·전장은 드래프트로 정해요', 'Mission & deployment by draft') : t('방장이 정한 임무·전장', "Host's mission & deployment")}
          </p>
        )}
        {!d.on && (
          <p className="sim-help">
            {mission ? localize(mission.name) : ''}
            {deploy ? ` · ${localize(deploy.sides[scale].name)}` : ''}
          </p>
        )}
      </section>
      {d.on && (
        <>
          <p>{ready ? t('가져갈 카드', 'Your cards') : t('가져갈 임무 2장과 전장 2장을 고르세요. 로스터에 넣어 둔 카드가 체크돼 있어요.', 'Pick 2 missions and 2 deployments to bring. Cards saved in your roster are checked.')}</p>
          <div className="sim-bring-grid">
            {section('mission')}
            {section('battlefield')}
          </div>
        </>
      )}
      <div className="sim-net-actions">
        {ready ? (
          <button type="button" className="btn" disabled={busy} onClick={() => void write(() => setDraftBring(id, me, null))}>
            {t('준비 취소', 'Cancel ready')}
          </button>
        ) : (
          <button type="button" className="btn sim-primary" disabled={!canReady || busy} onClick={() => {
              // 고른 카드는 이 기기의 같은 로스터에도 적어 둔다 (다음에 꺼내면 자동으로 체크)
              if (d.on) saveRosterScenario(mine.id, bring.m, bring.b)
              void write(() => setDraftBring(id, me, d.on ? bring : { m: [], b: [] }))
            }}>
            {t('준비 완료', 'Ready')}
          </button>
        )}
        {ready && theirs && !oppReady && (
          <span className="sim-net-wait">
            <span className="sim-net-dot" /> {t('상대를 기다리는 중…', 'Waiting for opponent…')}
          </span>
        )}
      </div>
      {viewing && (
        <Modal title={viewing.name} onClose={() => setViewing(null)} className="modal-panel-narrow">
          {(() => {
            const race = RACE_DATA.find((x) => x.id === viewing.raceId)
            return race ? (
              <div className="sim-opp-roster">
                <RosterExportView race={race} roster={viewing} mode="simple" />
              </div>
            ) : null
          })()}
        </Modal>
      )}
    </>
  )
}

/** 둘이 가져온 카드 (굴림 대결 단계에서 보여 준다) */
function BroughtCards({
  d,
  who,
  nameOf,
  scale,
  onShowDetail,
}: {
  d: NonNullable<RoomDoc['draft']>
  who: (s: Side) => string
  nameOf: (k: ScenarioKind) => (id: string) => string
  scale: RoomDoc['setup']['scale']
  onShowDetail: (x: ScenarioDetail) => void
}) {
  const t = useT()
  const list = (kind: ScenarioKind, ids: string[]) => (
    <ul className="sim-draft-cards">
      {ids.map((cid) => (
        <li key={cid} className="sim-draft-card">
          <button type="button" className="scenario-draft-name" onClick={() => onShowDetail({ kind, id: cid })}>
            <ScenarioIcon kind={kind} id={cid} scale={scale} />
            {nameOf(kind)(cid)}
          </button>
        </li>
      ))}
    </ul>
  )
  return (
    <div className="sim-draft-sides">
      {(['B', 'A'] as Side[]).map((s) => (
        <section key={s} className={`sim-draft-side sim-draft-side-${s}`}>
          <b>{who(s)}</b>
          <small>{t('임무', 'Missions')}</small>
          {list('mission', d[s]?.m ?? [])}
          <small>{t('전장', 'Deployments')}</small>
          {list('battlefield', d[s]?.b ?? [])}
        </section>
      ))}
    </div>
  )
}

/** 임무·전장 한 줄: 빼는 쪽은 2장을 다 빼면 보내고, 고르는 쪽은 고르면 보낸다 */
function RowStep({
  kind,
  id,
  d,
  me,
  scale,
  who,
  nameOf,
  onShowDetail,
  write,
  busy,
}: {
  kind: 'mission' | 'battlefield'
  id: string
  d: NonNullable<RoomDoc['draft']>
  me: Side
  scale: RoomDoc['setup']['scale']
  who: (s: Side) => string
  nameOf: (id: string) => string
  onShowDetail: (x: ScenarioDetail) => void
  write: Write
  busy: boolean
}) {
  const t = useT()
  const remote = rowOf(d, kind)
  const actor = actorOf(d, kind)!
  const control = controlOf(d, kind)!
  // 빼는 사람의 첫 장은 이 기기에서만 (둘째 장까지 빼면 함께 보낸다)
  const [local, setLocal] = useState<DraftRow | null>(null)
  const row = local ?? remote
  const mine = actor === me
  const onChange = (next: DraftRow) => {
    if (!mine || busy) return
    const removingNow = remote.removed.length < 2
    if (removingNow && next.removed.length < 2) return setLocal(next)
    setLocal(null)
    void write(() => setDraftRow(id, kind, next))
  }
  return (
    <>
      <ScenarioDraftRowStep
        kind={kind}
        control={ownerOf(control)}
        row={row}
        onChange={onChange}
        myIds={d.A?.[kind === 'mission' ? 'm' : 'b'] ?? []}
        opIds={d.B?.[kind === 'mission' ? 'm' : 'b'] ?? []}
        scale={scale}
        who={(o) => who(sideOf(o))}
        nameOf={nameOf}
        onShowDetail={onShowDetail}
        locked={!mine || busy}
        noRedo
      />
      {!mine && (
        <p className="sim-net-wait">
          <span className="sim-net-dot" /> {t('상대가 고르는 중…', 'Opponent is choosing…')}
        </p>
      )}
    </>
  )
}
