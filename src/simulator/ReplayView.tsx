/**
 * 리플레이 화면 (멀티 플레이 4단계): 지난 판을 처음부터 단계별로 다시 본다.
 * 처음·한 단계 뒤로·재생·한 단계 앞으로·끝, 막대로 아무 자리나, 라운드 단추로 그 라운드 처음으로.
 * 창은 늘 화면을 꽉 채우고, 넓은 화면에서는 판을 왼쪽 전체 높이로, 기록·조작은 오른쪽 칸에 둔다.
 * 판 옆(좁으면 아래)에는 그 단계의 기록 줄(공격 주사위·움직인 거리 포함)과 그때 나눈 채팅을 보여 준다.
 * 재생 속도는 0.5×·1×·2×·4× 중에서 고르고, 다음에 열 때도 그대로 쓴다.
 * 키보드: ← → 한 단계, 스페이스 재생/멈춤, Home·End 처음·끝, + − 속도.
 */
import { ChevronLeft, ChevronRight, Dices, Download, FileDown, Flag, Link2, Maximize2, Minimize2, Pause, Play, SkipBack, SkipForward, Trophy, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Modal } from '../components/Modal'
import { PhaseBadge } from '../components/card/PhaseBadge'
import type { Phase } from '../types'
import { useLang, useT } from '../LangContext'
import type { Side } from '../engine'
import { Board } from './Board'
import { diffActivation, snapshot } from './recent'
import { movedUnits, unitPts } from './camera'
import { frameDetails, type Replay, type ReplayChat } from './replay'

const PHASE: Record<string, [string, string]> = {
  rolloff: ['굴림 대결', 'Roll-off'],
  movement: ['이동', 'Movement'],
  assault: ['공세', 'Assault'],
  combat: ['전투', 'Combat'],
  control: ['득점·정리', 'Scoring'],
  vp: ['득점·정리', 'Scoring'],
  gameOver: ['게임 종료', 'Game over'],
}

/** 지도 위 단계 아이콘: 이동·공세·전투는 로스터 앱과 같은 페이즈 아이콘(PhaseBadge), 나머지는 공식 아이콘이 없어 lucide */
const CARD_PHASE: Record<string, Phase> = { movement: 'Movement', assault: 'Assault', combat: 'Combat' }
const PHASE_ICON: Record<string, LucideIcon> = {
  rolloff: Dices,
  control: Flag,
  vp: Flag,
  gameOver: Trophy,
}

const STEP_MS = 1400
const SPEEDS = [0.5, 1, 2, 4]
const SPEED_KEY = 'sim.replaySpeed'

export function ReplayView({
  replay,
  chat,
  sideName,
  flip,
  style,
  onDownload,
  onDownloadFile,
  onShare,
  full,
  autoPlay,
  onClose,
}: {
  /** null이면 아직 기록을 다시 돌리는 중 */
  replay: Replay | null
  chat: ReplayChat[]
  sideName: (s: Side) => string
  flip?: boolean
  /** 진영 색 (--sim-A·--sim-B) */
  style?: CSSProperties
  onDownload: () => void
  /** 재생용 파일(.json) 내려받기: 앱이 바뀌어도 그대로 재생되는 기록 (플레이 기록 보관함). 없으면 단추를 숨긴다 */
  onDownloadFile?: () => void
  /** 다시 보기 링크 만들기 (기록을 올리고 주소를 돌려준다). 없으면 공유 단추를 숨긴다 */
  onShare?: () => Promise<string>
  /** 받은 링크로 연 다시 보기 (단추 글자를 짧게) */
  full?: boolean
  /** 열리면 바로 재생 */
  autoPlay?: boolean
  onClose: () => void
}) {
  const t = useT()
  const { lang } = useLang()
  const frames = useMemo(() => replay?.frames ?? [], [replay])
  const last = Math.max(0, frames.length - 1)
  const [i, setI] = useState(0)
  const [playing, setPlaying] = useState(false)
  // 받은 링크로 열면 기록을 다 돌리는 대로 바로 재생
  const [autoStarted, setAutoStarted] = useState(false)
  if (autoPlay && !autoStarted && frames.length > 1) {
    setAutoStarted(true)
    setPlaying(true)
  }
  const [share, setShare] = useState<{ kind: 'busy' } | { kind: 'done'; url: string; copied: boolean } | { kind: 'error' } | null>(null)
  const doShare = async () => {
    if (!onShare || share?.kind === 'busy') return
    setShare({ kind: 'busy' })
    let url: string
    try {
      url = await onShare()
    } catch (e) {
      console.warn('replay share failed', e)
      setShare({ kind: 'error' })
      return
    }
    let copied = false
    try {
      await navigator.clipboard.writeText(url)
      copied = true
    } catch {
      /* 복사를 못 하면 주소 칸에서 직접 복사 */
    }
    setShare({ kind: 'done', url, copied })
  }
  const [isFs, setIsFs] = useState(() => !!document.fullscreenElement)
  useEffect(() => {
    const on = () => setIsFs(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])
  const canFs = !!document.documentElement.requestFullscreen
  const toggleFs = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void document.documentElement.requestFullscreen?.().catch(() => {})
  }
  const [speed, setSpeedState] = useState(() => {
    const v = Number(localStorage.getItem(SPEED_KEY))
    return SPEEDS.includes(v) ? v : 1
  })
  const setSpeed = (v: number) => {
    setSpeedState(v)
    localStorage.setItem(SPEED_KEY, String(v))
  }
  const at = Math.min(i, last)
  const f = frames[at]

  // 재생: 한 단계씩, 끝에 닿으면 멈춘다
  useEffect(() => {
    if (!playing) return
    if (at >= last) {
      setPlaying(false)
      return
    }
    const id = window.setTimeout(() => setI(at + 1), STEP_MS / speed)
    return () => window.clearTimeout(id)
  }, [playing, at, last, speed])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'range')) return
      if (e.key === 'ArrowRight') setI((x) => Math.min(last, x + 1))
      else if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1))
      else if (e.key === 'Home') setI(0)
      else if (e.key === 'End') setI(last)
      else if (e.key === ' ') setPlaying((p) => !p)
      else if (e.key === '+' || e.key === '=' || e.key === '-') {
        const k = SPEEDS.indexOf(speed) + (e.key === '-' ? -1 : 1)
        if (k >= 0 && k < SPEEDS.length) setSpeed(SPEEDS[k])
        e.preventDefault()
        return
      } else return
      e.preventDefault()
      if (e.key !== ' ') setPlaying(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [last, speed])

  // 라운드마다 첫 단계
  const roundStarts = useMemo(() => {
    const out: { round: number; i: number }[] = []
    frames.forEach((fr, k) => {
      if (k > 0 && !out.some((r) => r.round === fr.game.round) && fr.game.phase !== 'gameOver') out.push({ round: fr.game.round, i: k })
    })
    return out
  }, [frames])

  // 판의 직전 흔적: 앞 단계와 비교 (움직인 길·사라진 모형·공격)
  const recent = useMemo(() => {
    if (!f || at === 0) return null
    const s = snapshot(frames[at - 1].game)
    s.attacks = f.attacks.map((a) => ({ attacker: a.e.attacker, target: a.e.target, damage: a.e.damage, removed: a.e.removed, kind: a.e.kind }))
    return diffActivation(s, f.game)
  }, [f, at, frames])

  // 지도 포커스: 이 단계에서 움직인 모형과 공격한·맞은 유닛을 크게 비춘다
  const focus = useMemo(() => {
    if (!f || !recent || at === 0) return null
    const prev = frames[at - 1].game
    const pts = [
      ...movedUnits(prev, f.game).flatMap((m) => m.pts),
      ...unitPts(f.game, recent.attacks.flatMap((a) => [a.attacker, a.target])),
      ...[...recent.lost, ...(recent.left ?? [])].map((l) => ({ x: l.m.x, y: l.m.y })),
    ]
    return pts.length ? { key: at, pts } : null
  }, [f, at, frames, recent])

  const details = f && at > 0 ? frameDetails(frames[at - 1].game, f, lang !== 'en', false) : []
  const said = chat.filter((c) => {
    const k = frames.findIndex((fr) => fr.end >= c.n)
    return (k < 0 ? last : k) === at
  })
  const go = (k: number) => {
    setPlaying(false)
    setI(Math.max(0, Math.min(last, k)))
  }
  const g = f?.game

  return (
    <Modal
      title={t('다시 보기', 'Replay')}
      className="sim-replay-modal"
      onClose={onClose}
      headerActions={
        <>
          {onShare && (
            <button type="button" className="btn sim-replay-dl" onClick={() => void doShare()} disabled={!replay || share?.kind === 'busy'}>
              <Link2 size={16} aria-hidden /> <span className="sim-replay-btn-text">{t('링크 공유', 'Share link')}</span>
            </button>
          )}
          {onDownloadFile && (
            <button type="button" className="btn sim-replay-dl" onClick={onDownloadFile} disabled={!replay} aria-label={t('재생용 파일 내려받기', 'Download replay file')} title={t('다시 불러와 재생할 수 있는 파일', 'A file you can load and replay later')}>
              <FileDown size={16} aria-hidden /> <span className="sim-replay-btn-text">{t('재생용 파일', 'Replay file')}</span>
            </button>
          )}
          <button type="button" className="btn sim-replay-dl" onClick={onDownload} disabled={!replay} aria-label={t('텍스트로 내려받기', 'Download text')}>
            <Download size={16} aria-hidden /> <span className="sim-replay-btn-text">{full ? t('텍스트', 'Text') : t('텍스트로 내려받기', 'Download text')}</span>
          </button>
          {canFs && (
            <button type="button" className="btn sim-replay-dl" onClick={toggleFs} aria-label={isFs ? t('전체 화면 끝내기', 'Exit full screen') : t('전체 화면', 'Full screen')}>
              {isFs ? <Minimize2 size={16} aria-hidden /> : <Maximize2 size={16} aria-hidden />}
            </button>
          )}
        </>
      }
    >
      <div className="sim-app sim-in-modal sim-replay" style={style}>
        {share && (
          <div className="sim-replay-share" role="status">
            {share.kind === 'busy' && <span>{t('링크를 만드는 중…', 'Making the link…')}</span>}
            {share.kind === 'error' && <span>{t('링크를 만들지 못했어요. 잠시 뒤 다시 해 보세요.', 'Could not make the link. Try again in a moment.')}</span>}
            {share.kind === 'done' && (
              <>
                <span>
                  {share.copied
                    ? t('링크를 복사했어요. 받은 사람은 누르면 바로 이 다시 보기를 봐요.', 'Link copied. Anyone who opens it sees this replay right away.')
                    : t('이 링크를 복사해 보내세요. 받은 사람은 누르면 바로 이 다시 보기를 봐요.', 'Copy and send this link. Anyone who opens it sees this replay right away.')}
                </span>
                <input className="sim-replay-share-url" readOnly value={share.url} onFocus={(e) => e.currentTarget.select()} aria-label={t('다시 보기 링크', 'Replay link')} />
              </>
            )}
          </div>
        )}
        {!replay || !g ? (
          <p className="sim-help">{t('기록을 처음부터 다시 돌리는 중…', 'Replaying the record…')}</p>
        ) : (
          <>
            <div className="sim-replay-head">
              <span>
                <b>{g.phase === 'gameOver' ? t('게임 종료', 'Game over') : t(`${g.round}라운드`, `Round ${g.round}`)}</b>
                {g.phase !== 'gameOver' && ` · ${t(PHASE[g.phase]?.[0] ?? g.phase, PHASE[g.phase]?.[1] ?? g.phase)}`}
              </span>
              <span className="sim-replay-vp">
                <span className="sim-replay-a">{sideName('A')}</span> <b>{g.vp.A}</b> : <b>{g.vp.B}</b> <span className="sim-replay-b">{sideName('B')}</span>
              </span>
            </div>
            <div className="sim-replay-board">
              <Board game={g} flip={flip} selected={null} highlight={null} preview={null} targetable={[]} showControl recent={recent} focus={focus} />
              <RoundTrack round={g.round} rounds={g.config.mission.side.length} phase={g.phase} />
            </div>
            <div className="sim-replay-side">
                <div className="sim-replay-step" aria-live="polite">
                  {at === 0 ? (
                    <p className="sim-help">{t('게임 시작 전 판이에요. ▶ 또는 → 로 한 단계씩 넘겨 보세요.', 'The board before the game. Press ▶ or → to step through.')}</p>
                  ) : (
                    <ul className="sim-replay-lines">
                      {f.lines.map((l, k) => (
                        <li key={k}>
                          {l.side && <span className={`sim-side-dot sim-side-${l.side}`} />}
                          {lang === 'en' ? l.en : l.ko}
                        </li>
                      ))}
                      {details.map((d, k) => (
                        <li key={`d${k}`} className="sim-replay-detail">
                          {d}
                        </li>
                      ))}
                    </ul>
                  )}
                  {said.length > 0 && (
                    <ul className="sim-replay-chat">
                      {said.map((c, k) => (
                        <li key={k}>
                          <b className={c.side ? `sim-replay-${c.side.toLowerCase()}` : ''}>{c.side ? sideName(c.side) : '?'}</b> {c.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {replay.error && <p className="sim-help">{t('기록 일부를 다시 돌리지 못해 거기까지만 보여요.', 'Part of the record could not be replayed; showing up to there.')}</p>}
            </div>
            <div className="sim-replay-controls">
              <div className="sim-replay-buttons">
                <button type="button" className="btn" onClick={() => go(0)} disabled={at === 0} aria-label={t('처음', 'Start')}>
                  <SkipBack size={18} aria-hidden />
                </button>
                <button type="button" className="btn" onClick={() => go(at - 1)} disabled={at === 0} aria-label={t('한 단계 뒤로', 'Step back')}>
                  <ChevronLeft size={18} aria-hidden />
                </button>
                <button
                  type="button"
                  className="btn sim-primary"
                  onClick={() => {
                    if (!playing && at >= last) setI(0)
                    setPlaying(!playing)
                  }}
                  aria-label={playing ? t('멈춤', 'Pause') : t('재생', 'Play')}
                >
                  {playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
                </button>
                <button type="button" className="btn" onClick={() => go(at + 1)} disabled={at >= last} aria-label={t('한 단계 앞으로', 'Step forward')}>
                  <ChevronRight size={18} aria-hidden />
                </button>
                <button type="button" className="btn" onClick={() => go(last)} disabled={at >= last} aria-label={t('끝', 'End')}>
                  <SkipForward size={18} aria-hidden />
                </button>
                <span className="sim-replay-count">
                  {at} / {last}
                </span>
              </div>
              <div className="sim-replay-speed" role="group" aria-label={t('재생 속도', 'Playback speed')}>
                <span>{t('속도', 'Speed')}</span>
                {SPEEDS.map((v) => (
                  <button key={v} type="button" className={`btn ${speed === v ? 'is-on' : ''}`} aria-pressed={speed === v} onClick={() => setSpeed(v)}>
                    {v}×
                  </button>
                ))}
              </div>
              <input type="range" className="sim-replay-range" min={0} max={last} value={at} onChange={(e) => go(Number(e.target.value))} aria-label={t('단계', 'Step')} />
              {roundStarts.length > 1 && (
                <div className="sim-replay-rounds">
                  {roundStarts.map((r) => {
                    const on = g.round === r.round && g.phase !== 'gameOver'
                    return (
                      <button key={r.round} type="button" className={`btn ${on ? 'is-on' : ''}`} onClick={() => go(r.i)}>
                        {t(`${r.round}R`, `R${r.round}`)}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

/** 지도 위 라운드 막대 (지난 라운드·지금 라운드·남은 라운드)와 오른쪽 단계 아이콘 */
function RoundTrack({ round, rounds, phase }: { round: number; rounds: number; phase: string }) {
  const t = useT()
  const over = phase === 'gameOver'
  const Icon = PHASE_ICON[phase]
  const cardPhase = CARD_PHASE[phase]
  const name = over ? t('게임 종료', 'Game over') : t(PHASE[phase]?.[0] ?? phase, PHASE[phase]?.[1] ?? phase)
  return (
    <div className="sim-replay-track" aria-hidden>
      <div className="sim-replay-track-bar">
        {Array.from({ length: rounds }, (_, k) => {
          const r = k + 1
          const cls = r < round || (over && r === round) ? 'is-done' : r === round ? 'is-now' : 'is-next'
          return (
            <span key={r} className={`sim-replay-track-seg ${cls}`}>
              {t(`${r}R`, `R${r}`)}
            </span>
          )
        })}
      </div>
      {cardPhase ? (
        <span className="sim-replay-track-phase" title={name}>
          <PhaseBadge phase={cardPhase} />
        </span>
      ) : Icon && (
        <span className="sim-replay-track-phase" title={name}>
          <Icon size={16} aria-hidden />
        </span>
      )}
    </div>
  )
}
