/**
 * 직전 활성화 보이기: 누가 어디서 어디로 움직였고, 누구를 공격해 무엇이 사라졌는지.
 * 판에는 흔적(이전 자리 그림자, 이동 화살표, 공격선, 사라진 모형 ×, 예비로 돌아간 모형 점선)을, 패널에는 '방금' 카드를 그린다.
 */
import { type Pt, type Game, type Model, type Side, type Unit } from '../engine'
import type { AiSpeed, RecentAction } from './recent'
import { useT } from '../LangContext'
import { BaseShape } from './Board'
import { legBends } from './knownRoutes'

/** 이동 하나의 화살표 꺾은선 (다시 그릴 때마다 길 찾기를 하지 않게) */
const bends = new WeakMap<object, Pt[]>()

const centroid = (ms: Model[]) => ({ x: ms.reduce((n, m) => n + m.x, 0) / ms.length, y: ms.reduce((n, m) => n + m.y, 0) / ms.length })

/** 판 위 흔적 (유닛 아래 층에 그린다) */
export function RecentTrail({ game, recent }: { game: Game; recent: RecentAction }) {
  const t = useT()
  const unitOf = (uid: string) => game.units.find((u) => u.uid === uid)
  const posOf = (uid: string): Model[] => {
    const u = unitOf(uid)
    if (u && u.onField && u.models.length) return u.models
    return recent.moves.find((m) => m.uid === uid)?.from ?? [...recent.lost, ...(recent.left ?? [])].filter((l) => l.uid === uid).map((l) => l.m)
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
        // 대표 모형이 벽을 돌아갔으면 그 길을 따라 화살표를 꺾는다. 한 활성화에 여러 번 움직였으면 (번개 질주) 자리마다 이어서
        const mv = recent.moves.find((x) => x.uid === uid)!
        let pts = bends.get(mv)
        if (!pts) {
          const states = [from, ...(mv.via ?? []), to]
          pts = [centroid(from)]
          for (let k = 1; k < states.length; k++) {
            if (u.onField) pts.push(...legBends(game, u, states[k - 1], states[k]))
            pts.push(centroid(states[k]))
          }
          bends.set(mv, pts)
        }
        const a = pts[0]
        const b = pts[pts.length - 1]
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
      {[...new Set((recent.left ?? []).map((l) => l.uid))].map((uid) => {
        const u = unitOf(uid)
        const ms = recent.left!.filter((l) => l.uid === uid).map((l) => l.m)
        if (!u) return null
        const c = centroid(ms)
        const top = Math.min(...ms.map((m) => m.y)) - u.base.b * 0.5 - 0.35
        return (
          <g key={`left-${uid}`} className="sim-recent-left">
            {ms.map((m) => (
              <BaseShape key={m.id} m={m} base={u.base} className={`sim-recent-ghost sim-recent-ghost-${u.side}`} />
            ))}
            <text className={`sim-recent-left-label sim-recent-left-label-${u.side}`} x={c.x} y={top} textAnchor="middle">
              {t('↩ 예비로', '↩ Reserves')}
            </text>
          </g>
        )
      })}
    </g>
  )
}

/** 설정 메뉴의 AI 속도 고르기 ('한 행동씩'의 다음 버튼은 상단 줄에 따로) */
export function AiSpeedControl({ speed, onSpeed }: { speed: AiSpeed; onSpeed: (s: AiSpeed) => void }) {
  const t = useT()
  const speeds: [AiSpeed, string, string][] = [
    ['slow', '느리게', 'Slow'],
    ['normal', '보통', 'Normal'],
    ['fast', '빠르게', 'Fast'],
    ['step', '한 행동씩', 'Step'],
  ]
  return (
    <div className="sim-ai-speed">
      <label>
        <span>{t('AI 속도', 'AI speed')}</span>
        <select value={speed} onChange={(e) => onSpeed(e.target.value as AiSpeed)}>
          {speeds.map(([id, ko, en]) => (
            <option key={id} value={id}>
              {t(ko, en)}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
