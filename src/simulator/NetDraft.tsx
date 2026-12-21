/**
 * 친구와 대전: 친구가 들어온 뒤 둘이 임무·전장을 드래프트로 정하는 화면 (기본 규칙서 9.2).
 * 1) 각자 임무 2장·전장 2장을 고른다 (로스터에 넣어 둔 카드가 처음부터 체크돼 있다)
 * 2) 굴림 대결(방 시드) 승자가 임무 또는 전장 선정권을 고른다
 * 3) 임무·전장마다 선정권이 없는 쪽이 4장 중 2장을 빼고, 선정권을 가진 쪽이 남은 2장 중 1장을 고른다
 * 모든 단계는 방 문서(draft)에 쓰고, 두 기기가 같은 문서를 보고 그린다. 끝나면 방장 기기가 판 설정을 바꾸고 게임을 연다.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { BATTLEFIELD_CARDS, MISSION_CARDS, findBattlefieldCard, findMissionCard } from '../data/scenario'
import { other, type Side } from '../engine'
import { useLocalize, useT } from '../LangContext'
import { DieFace } from '../components/DieFace'
import { ScenarioDetailModal, type ScenarioDetail, type ScenarioKind } from '../roster/components/ScenarioCardsSection'
import { ScenarioDraftRowStep } from '../roster/components/ScenarioDraftRowStep'
import { ScenarioIcon } from '../roster/components/scenarioIcons'
import { BattlefieldMap, ScenarioGlance } from '../roster/components/ScenarioViews'
import { type DraftRow, type Owner } from '../roster/scenarioDraft'
import '../roster/scenario.css'
import { finishDraft, setDraftBring, setDraftControl, setDraftRow, unpackRoster, type DraftBring, type RoomDoc } from './net'
import { actorOf, bringReady, controlOf, defaultBring, draftResult, draftRoll, draftStage, rowOf, type NetDraftStage } from './netDraft'

/** ScenarioDraftRowStep의 me/op = 청색(A)/적색(B) */
const sideOf = (o: Owner): Side => (o === 'me' ? 'A' : 'B')
const ownerOf = (s: Side): Owner => (s === 'A' ? 'me' : 'op')

export function NetDraft({ id, room, me, onLeave }: { id: string; room: RoomDoc; me: Side; onLeave: () => void }) {
  const t = useT()
  const localize = useLocalize()
  const d = room.draft ?? { on: true }
  const scale = room.setup.scale
  const stage = draftStage(d)
  const roll = useMemo(() => draftRoll(room.seed), [room.seed])
  const rosters = useMemo(() => ({ A: unpackRoster(room.rosterA), B: room.rosterB ? unpackRoster(room.rosterB) : null }), [room.rosterA, room.rosterB])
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
    const r = draftResult(d)
    if (!r || me !== 'A' || finishing.current) return
    finishing.current = true
    void finishDraft(id, { ...room.setup, missionId: r.missionId, presetId: `deploy:${r.battlefieldId}` }).catch((e) => {
      console.warn('finish draft failed', e)
      finishing.current = false
      setFailed(true)
    })
  })

  const body = (() => {
    if (stage === 'bring') return <BringStep key={me} room={room} me={me} d={d} busy={busy} write={write} who={who} nameOf={nameOf} onShowDetail={setDetail} defaults={defaultBring((me === 'A' ? rosters.A : rosters.B)?.missionCardIds, (me === 'A' ? rosters.A : rosters.B)?.battlefieldCardIds)} id={id} />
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
    const r = draftResult(d)!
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
    ['bring', '카드 고르기', 'Bring cards'],
    ['control', '굴림 대결', 'Roll-off'],
    ['mission', '임무', 'Mission'],
    ['battlefield', '전장', 'Deployment'],
    ['done', '결과', 'Result'],
  ]
  const at = steps.findIndex(([s]) => s === stage)
  return (
    <div className="sim-net sim-draft sim-net-draft" style={{ '--sim-A': '#3b82f6', '--sim-B': '#ef4444' } as CSSProperties}>
      <h2>{t('임무·전장 드래프트', 'Mission & deployment draft')}</h2>
      <ol className="sim-draft-steps">
        {steps.map(([s, ko, en], i) => (
          <li key={s} className={i === at ? 'is-on' : i < at ? 'is-done' : ''}>
            {t(ko, en)}
          </li>
        ))}
      </ol>
      {body}
      {failed && <p className="sim-bad">{t('보내지 못했어요. 다시 눌러 주세요.', "Couldn't send. Try again.")}</p>}
      <div className="sim-net-actions">
        <button type="button" className="btn" onClick={onLeave}>
          {t('그만두기', 'Cancel')}
        </button>
      </div>
      {detail && <ScenarioDetailModal detail={detail} scale={scale} onClose={() => setDetail(null)} />}
    </div>
  )
}

type Write = (f: () => Promise<unknown>) => Promise<void>

/** 1단계: 내가 가져올 임무 2장·전장 2장 고르기 */
function BringStep({
  id,
  room,
  me,
  d,
  busy,
  write,
  who,
  nameOf,
  onShowDetail,
  defaults,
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
  defaults: DraftBring
}) {
  const t = useT()
  const scale = room.setup.scale
  const sent = d[me]
  const [bring, setBring] = useState<DraftBring>(() => sent ?? defaults)
  const theirs = d[other(me)]

  if (sent)
    return (
      <>
        <p>{t('내가 가져갈 카드를 정했어요.', 'Your cards are set.')}</p>
        <ul className="sim-draft-cards">
          {sent.m.map((cid) => (
            <li key={cid} className="sim-draft-card">
              <ScenarioIcon kind="mission" id={cid} scale={scale} /> {nameOf('mission')(cid)}
            </li>
          ))}
          {sent.b.map((cid) => (
            <li key={cid} className="sim-draft-card">
              <ScenarioIcon kind="battlefield" id={cid} scale={scale} /> {nameOf('battlefield')(cid)}
            </li>
          ))}
        </ul>
        <p className="sim-net-wait">
          <span className="sim-net-dot" /> {t(`${who(other(me))}이 카드를 고르는 중…`, `${who(other(me))} is picking cards…`)}
        </p>
        <div className="sim-net-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => void write(() => setDraftBring(id, me, null))}>
            {t('다시 고르기', 'Change')}
          </button>
        </div>
      </>
    )

  const toggle = (kind: 'm' | 'b', cid: string) =>
    setBring((x) => {
      const list = x[kind]
      if (list.includes(cid)) return { ...x, [kind]: list.filter((v) => v !== cid) }
      if (list.length >= 2) return x
      return { ...x, [kind]: [...list, cid] }
    })
  const section = (kind: ScenarioKind) => {
    const k = kind === 'mission' ? 'm' : 'b'
    const list = bring[k]
    const cards = kind === 'mission' ? MISSION_CARDS : BATTLEFIELD_CARDS
    return (
      <section className="sim-bring">
        <h3>
          {kind === 'mission' ? t('임무 카드', 'Mission cards') : t('전장 카드', 'Deployment cards')} <span className={list.length === 2 ? 'sim-bring-ok' : ''}>{list.length}/2</span>
        </h3>
        <ul className="sim-bring-list">
          {cards.map((c) => {
            const on = list.includes(c.id)
            return (
              <li key={c.id} className={`sim-bring-item ${on ? 'is-on' : ''}`}>
                <label>
                  <input type="checkbox" checked={on} disabled={!on && list.length >= 2} onChange={() => toggle(k, c.id)} />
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
  return (
    <>
      <p>
        {t('가져갈 임무 2장과 전장 2장을 고르세요. 로스터에 넣어 둔 카드가 체크돼 있어요.', 'Pick 2 missions and 2 deployments to bring. Cards saved in your roster are checked.')}
        {theirs && <b> {t('상대는 이미 골랐어요.', 'Your opponent is ready.')}</b>}
      </p>
      <div className="sim-bring-grid">
        {section('mission')}
        {section('battlefield')}
      </div>
      <div className="sim-net-actions">
        <button type="button" className="btn sim-primary" disabled={!bringReady(bring) || busy} onClick={() => void write(() => setDraftBring(id, me, bring))}>
          {t('이 카드로 정하기', 'Bring these')}
        </button>
      </div>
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
