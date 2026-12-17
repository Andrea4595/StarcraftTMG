/**
 * 직전 활성화 보이기: 누가 어디서 어디로 움직였고, 누구를 공격해 무엇이 사라졌는지.
 * 판에는 흔적(이전 자리 그림자, 이동 화살표, 공격선, 사라진 모형 ×)을, 패널에는 '방금' 카드를 그린다.
 */
import { routeToward, type Pt, type Game, type Model, type Side, type Unit } from '../engine'
import type { AiSpeed, RecentAction } from './recent'
import { useLang, useT } from '../LangContext'
import { BaseShape } from './Board'

/** 이동 하나의 우회 꺾임점 (다시 그릴 때마다 길 찾기를 하지 않게) */
const bends = new WeakMap<object, Pt[]>()

const centroid = (ms: Model[]) => ({ x: ms.reduce((n, m) => n + m.x, 0) / ms.length, y: ms.reduce((n, m) => n + m.y, 0) / ms.length })

/** 판 위 흔적 (유닛 아래 층에 그린다) */
export function RecentTrail({ game, recent }: { game: Game; recent: RecentAction }) {
  const unitOf = (uid: string) => game.units.find((u) => u.uid === uid)
  const posOf = (uid: string): Model[] => {
    const u = unitOf(uid)
    if (u && u.onField && u.models.length) return u.models
    return recent.moves.find((m) => m.uid === uid)?.from ?? recent.lost.filter((l) => l.uid === uid).map((l) => l.m)
  }
  return (
    <g className="sim-recent" pointerEvents="none">
      <defs>
        {(['A', 'B'] as Side[]).map((s) => (
          <marker key={s} id={`sim-arrow-${s}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={`var(--sim-${s})`} />
          </marker>
        ))}
        <marker id="sim-arrow-hit" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--sim-bad)" />
        </marker>
      </defs>
      {recent.moves.map(({ uid, from, to }) => {
        const u = unitOf(uid) as Unit | undefined
        if (!u || !from.length) return null
        const a = centroid(from)
        const b = centroid(to)
        // 대표 모형이 벽을 돌아갔으면 그 길을 따라 화살표를 꺾는다
        const lead = to[0]
        const start = from.find((m) => m.id === lead?.id)
        const mv = recent.moves.find((x) => x.uid === uid)!
        let bend = bends.get(mv)
        if (!bend) {
          bend = lead && start && u.onField ? routeToward(game, u, start, lead).slice(1, -1) : []
          bends.set(mv, bend)
        }
        const pts = [a, ...bend, b]
        return (
          <g key={`mv-${uid}`}>
            {from.map((m) => (
              <BaseShape key={m.id} m={m} base={u.base} className={`sim-recent-ghost sim-recent-ghost-${u.side}`} />
            ))}
            {Math.hypot(b.x - a.x, b.y - a.y) > 0.6 && (
              <polyline className={`sim-recent-path sim-recent-path-${u.side}`} points={pts.map((p) => `${p.x},${p.y}`).join(' ')} markerEnd={`url(#sim-arrow-${u.side})`} />
            )}
          </g>
        )
      })}
      {recent.attacks.map((at, i) => {
        const fa = posOf(at.attacker)
        const fb = posOf(at.target)
        if (!fa.length || !fb.length) return null
        const a = centroid(fa)
        const b = centroid(fb)
        const mx = (a.x + b.x) / 2
        const my = (a.y + b.y) / 2
        return (
          <g key={`at-${i}`}>
            <line className={`sim-recent-shot ${at.kind === 'ranged' ? 'sim-recent-shot-ranged' : ''}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} markerEnd="url(#sim-arrow-hit)" />
            <text className="sim-recent-dmg" x={mx} y={my - 0.3} textAnchor="middle">
              {at.removed > 0 ? `−${at.damage} · ${at.removed}✕` : `−${at.damage}`}
            </text>
          </g>
        )
      })}
      {recent.lost.map(({ uid, m }) => {
        const u = unitOf(uid)
        const r = u ? u.base.b * 0.7 : 0.4
        return (
          <g key={`lost-${uid}-${m.id}`} className="sim-recent-lost">
            <line x1={m.x - r} y1={m.y - r} x2={m.x + r} y2={m.y + r} />
            <line x1={m.x - r} y1={m.y + r} x2={m.x + r} y2={m.y - r} />
          </g>
        )
      })}
    </g>
  )
}

/** 패널 맨 위 '방금' 카드 + AI 속도 */
export function RecentCard({
  recent,
  sideName,
  speed,
  onSpeed,
  showSpeed,
  waiting,
  onNext,
}: {
  recent: RecentAction | null
  sideName: (s: Side) => string
  speed: AiSpeed
  onSpeed: (s: AiSpeed) => void
  showSpeed: boolean
  waiting: boolean
  onNext: () => void
}) {
  const t = useT()
  const { lang } = useLang()
  if (!recent && !showSpeed) return null
  const speeds: [AiSpeed, string, string][] = [
    ['slow', '느리게', 'Slow'],
    ['normal', '보통', 'Normal'],
    ['fast', '빠르게', 'Fast'],
    ['step', '한 행동씩', 'Step'],
  ]
  return (
    <div className={`sim-recent-card ${recent?.side ? `sim-recent-card-${recent.side}` : ''}`}>
      {recent && (
        <>
          <div className="sim-recent-head">
            {t('방금', 'Just now')}
            {recent.side && <b> · {sideName(recent.side)}</b>}
          </div>
          {recent.lines.slice(-5).map((l, i) => (
            <div key={i} className={`sim-recent-line ${l.side ? `sim-log-${l.side}` : ''}`}>
              {lang === 'en' ? l.en : l.ko}
            </div>
          ))}
        </>
      )}
      {showSpeed && (
        <div className="sim-recent-speed">
          <span>{t('AI 속도', 'AI speed')}</span>
          {speeds.map(([id, ko, en]) => (
            <button key={id} type="button" className={`sim-chip ${speed === id ? 'sim-chip-on' : ''}`} onClick={() => onSpeed(id)}>
              {t(ko, en)}
            </button>
          ))}
          {speed === 'step' && (
            <button type="button" className="btn sim-recent-next" disabled={!waiting} onClick={onNext}>
              {t('다음 AI 행동', 'Next AI action')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
