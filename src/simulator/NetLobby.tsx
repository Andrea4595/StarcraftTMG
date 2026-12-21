/**
 * 친구와 대전 (멀티 플레이 2단계): 방을 만든 사람의 대기 화면, 링크로 들어온 사람의 로스터 고르기 화면.
 * 둘 다 앉으면 SimulatorApp이 같은 처음 상태로 게임을 연다.
 */
import { useMemo, useState, type CSSProperties } from 'react'
import { useLocalize, useT } from '../LangContext'
import { MISSION_CARDS, SCALE_LABEL } from '../data/scenario'
import type { Roster } from '../types'
import { RosterPickList } from '../roster/components/RosterListModal'
import { listedRosters } from '../roster/opponent'
import { RACE_THEME_COLORS } from '../roster/raceThemeColor'
import { Modal } from '../components/Modal'
import { RACE_DATA } from './races'
import { importRoster, rosterFromShareText, savedRosters } from './rosterImport'
import { BoardPreview, defaultSetup, type SetupState } from './SetupScreen'
import type { Side } from '../engine'
import { roomUrl, setDraftOn, unpackRoster, type RoomDoc } from './net'
import { NetDraft } from './NetDraft'

export type NetView =
  | { kind: 'loading' }
  | { kind: 'error'; code: 'notFound' | 'full' | 'auth' | 'other' }
  | { kind: 'host'; id: string; room: RoomDoc }
  | { kind: 'join'; id: string; room: RoomDoc }
  | { kind: 'draft'; id: string; room: RoomDoc; me: Side }

/** 방 설정 → 미리 보기용 SetupState (로스터는 종족만) */
function previewSetup(room: RoomDoc, guest?: Roster | null): SetupState {
  const a = unpackRoster(room.rosterA)
  return {
    ...defaultSetup(),
    ...room.setup,
    races: { A: a.raceId ?? 'terran', B: guest?.raceId ?? (room.rosterB ? unpackRoster(room.rosterB).raceId ?? 'zerg' : 'zerg') },
  }
}

function RoomCard({ room, guest }: { room: RoomDoc; guest?: Roster | null }) {
  const t = useT()
  const localize = useLocalize()
  const a = unpackRoster(room.rosterA)
  const mission = MISSION_CARDS.find((m) => m.id === room.setup.missionId)
  const race = (id: string | null) => t({ terran: '테란', zerg: '저그', protoss: '프로토스' }[id ?? ''] ?? id ?? '', RACE_DATA.find((r) => r.id === id)?.name ?? id ?? '')
  return (
    <div className="sim-net-card">
      {!room.draft?.on && <BoardPreview value={previewSetup(room, guest)} />}
      <div className="sim-net-card-text">
        <span>
          <span className="sim-side-dot sim-side-A" /> {t('청색', 'Blue')}: <b>{a.name}</b> ({race(a.raceId)})
        </span>
        <span>
          <span className="sim-side-dot sim-side-B" /> {t('적색', 'Red')}: {guest ? <b>{guest.name}</b> : t('친구', 'Friend')}
          {guest && ` (${race(guest.raceId)})`}
        </span>
        <span>
          {room.draft?.on ? t('임무·전장: 둘이 드래프트로 정해요', 'Mission & deployment: drafted together') : mission ? localize(mission.name) : ''} · {localize(SCALE_LABEL[room.setup.scale])}
        </span>
      </div>
    </div>
  )
}

export function NetLobby({ view, onLeave, onJoin, onSignIn }: { view: NetView; onLeave: () => void; onJoin: (r: Roster) => Promise<void>; onSignIn: () => void }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const saved = useMemo(() => listedRosters(savedRosters()), [])
  const [picked, setPicked] = useState<Roster | null>(() => saved[0] ?? null)
  const [picking, setPicking] = useState(false)
  const [linkText, setLinkText] = useState('')
  const [linkError, setLinkError] = useState(false)
  const [joining, setJoining] = useState(false)

  if (view.kind === 'loading')
    return (
      <div className="sim-net">
        <p className="sim-net-wait">
          <span className="sim-net-dot" /> {t('방을 여는 중…', 'Opening the room…')}
        </p>
      </div>
    )

  if (view.kind === 'error')
    return (
      <div className="sim-net">
        <h2>{t('친구와 대전', 'Play a friend')}</h2>
        <p>
          {view.code === 'notFound'
            ? t('방을 찾지 못했어요. 링크를 다시 확인해 주세요.', 'Room not found. Check the link.')
            : view.code === 'full'
              ? t('이미 두 사람이 들어간 방이에요.', 'This room already has two players.')
              : view.code === 'auth'
                ? t('지금은 로그인 없이 들어갈 수 없어요. 구글로 로그인한 뒤 다시 열어 주세요.', "Can't join without signing in right now. Sign in with Google and open it again.")
                : t('연결하지 못했어요. 잠시 뒤 다시 열어 주세요.', 'Could not connect. Try again shortly.')}
        </p>
        <div className="sim-net-actions">
          {view.code === 'auth' && (
            <button type="button" className="btn sim-primary" onClick={onSignIn}>
              {t('구글로 로그인', 'Sign in with Google')}
            </button>
          )}
          <button type="button" className="btn" onClick={onLeave}>
            {t('처음 화면으로', 'Back')}
          </button>
        </div>
      </div>
    )

  if (view.kind === 'draft') return <NetDraft id={view.id} room={view.room} me={view.me} onLeave={onLeave} />

  if (view.kind === 'host') {
    const url = roomUrl(view.id)
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(url)
        setCopied(true)
      } catch {
        setCopied(false)
      }
    }
    const share = typeof navigator.share === 'function' ? () => void navigator.share({ title: t('StarcraftTMG 대전 신청', 'StarcraftTMG match'), url }).catch(() => {}) : null
    return (
      <div className="sim-net">
        <h2>{t('친구와 대전', 'Play a friend')}</h2>
        <p>
          {view.room.draft?.on
            ? t('이 링크를 친구에게 보내 주세요. 친구가 로스터를 고르면 둘이 임무·전장을 드래프트해요.', 'Send this link to your friend. Once they pick a roster, you draft the mission and deployment together.')
            : t('이 링크를 친구에게 보내 주세요. 친구가 열어 로스터를 고르면 바로 시작해요.', 'Send this link to your friend. The game starts as soon as they pick a roster.')}
        </p>
        <div className="sim-net-link">
          <input type="url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={t('대전 링크', 'Match link')} />
          <button type="button" className="btn sim-primary" onClick={() => void copy()}>
            {copied ? t('복사됨', 'Copied') : t('복사', 'Copy')}
          </button>
          {share && (
            <button type="button" className="btn" onClick={share}>
              {t('공유', 'Share')}
            </button>
          )}
        </div>
        <RoomCard room={view.room} />
        <label className="sim-net-toggle">
          <input type="checkbox" checked={!!view.room.draft?.on} onChange={(e) => void setDraftOn(view.id, e.target.checked).catch((err) => console.warn('draft toggle failed', err))} />
          {t('임무·전장은 친구와 드래프트로 정하기 (9.2)', 'Draft the mission & deployment with your friend (9.2)')}
        </label>
        <p className="sim-net-wait">
          <span className="sim-net-dot" /> {t('친구를 기다리는 중…', 'Waiting for your friend…')}
        </p>
        <div className="sim-net-actions">
          <button type="button" className="btn" onClick={onLeave}>
            {t('그만두기', 'Cancel')}
          </button>
        </div>
      </div>
    )
  }

  // 링크로 들어온 사람: 로스터를 고르고 참가
  const loadLink = async () => {
    const r = await rosterFromShareText(linkText)
    if (!r || !importRoster(r, 'B')) return setLinkError(true)
    setPicked(r)
    setLinkText('')
    setLinkError(false)
  }
  const join = async () => {
    if (!picked) return
    setJoining(true)
    try {
      await onJoin(picked)
    } finally {
      setJoining(false)
    }
  }
  return (
    <div className="sim-net">
      <h2>{t('대전 신청이 왔어요', "You're invited to a match")}</h2>
      <RoomCard room={view.room} guest={picked} />
      <p>{t('적색(위)으로 들어가요. 내 로스터를 고르세요.', "You'll play Red (top). Pick your roster.")}</p>
      <div className="sim-roster-row">
        <button
          type="button"
          className="roster-current-btn sim-roster-pick"
          style={picked?.raceId ? ({ '--roster-tab-color': RACE_THEME_COLORS[picked.raceId] } as CSSProperties) : undefined}
          onClick={() => setPicking(true)}
          aria-haspopup="dialog"
          disabled={!saved.length}
        >
          <span className="roster-current-dot" aria-hidden="true" />
          <span className="roster-current-name">{picked?.name ?? t('로스터 고르기', 'Pick a roster')}</span>
          <span className="roster-current-count">{saved.length}</span>
          <span className="roster-current-caret" aria-hidden="true">▾</span>
        </button>
      </div>
      <div className="sim-net-link">
        <input
          type="url"
          value={linkText}
          placeholder={t('또는 로스터 공유 링크 붙여 넣기', 'Or paste a roster share link')}
          onChange={(e) => {
            setLinkText(e.target.value)
            setLinkError(false)
          }}
        />
        <button type="button" className="btn" disabled={!linkText.trim()} onClick={() => void loadLink()}>
          {t('불러오기', 'Load')}
        </button>
      </div>
      {linkError && <p className="sim-bad">{t('링크를 읽지 못했어요.', 'Could not read that link.')}</p>}
      <div className="sim-net-actions">
        <button type="button" className="btn sim-primary" disabled={!picked || joining} onClick={() => void join()}>
          {joining ? t('들어가는 중…', 'Joining…') : t('참가하기', 'Join')}
        </button>
        <button type="button" className="btn" onClick={onLeave}>
          {t('그만두기', 'Cancel')}
        </button>
      </div>
      {picking && (
        <Modal title={t('내 로스터', 'My roster')} onClose={() => setPicking(false)} className="modal-panel-narrow">
          <RosterPickList
            races={RACE_DATA}
            rosters={saved}
            activeId={picked?.id}
            onSelect={(id) => {
              setPicked(saved.find((x) => x.id === id) ?? null)
              setPicking(false)
            }}
          />
        </Modal>
      )}
    </div>
  )
}
