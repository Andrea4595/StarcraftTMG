import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { hasStatus, hiddenRevealedText, isHidden, entryEdges, markerLive, carrierOf, BT_RADIUS, CONTROL_RANGE, affected, covers, ftOutline, MARKER_R, alive, markerColor, resolveMarkers, currentSupply, isDivide, quarterTally, facingOf, isRound, isCross, crossPath, polyDist, markersInReach, type Base, type EdgeSeg, type Game, type Model, type Side, type Token, type TemplateShape, type Unit, type Pt, type Hazard, type Terrain, FIRE_WALL, LONG_BASE, extent } from '../engine'
import { useLang, useLocalize, useT } from '../LangContext'
import { RecentTrail } from './recentAction'
import { crossCoverR, useBaseArt } from './baseArt'
import { moveRoute } from './knownRoutes'
import { TerrainArt, TerrainGround, useTerrainArtId } from './TerrainArt'
import { CreepLayer } from './CreepLayer'
import { PickZoneArea } from './PickZoneArea'
import type { PickZone } from '../engine/abilities'
import type { RecentAction } from './recent'
import { RulerBar, RulerLayer } from './BoardRuler'
import { pickEnd, sameEnd, type RulerEnd, type RulerGhost } from './boardRuler'
import { anyModalOpen } from '../components/Modal'
import { BoardHpBar, boardHpHeight, boardHpWidth } from './HpGauge'

/** 판 밖 예비 병력 칸의 높이(인치) */
const PAD = 0.5
/** 토큰 그림 */
const TOKEN_ICON: Record<string, string> = { fireWall: '🔥', creepTumor: '🟣', darkSwarm: '🌑', bileBomb: '💣', corrosiveBile: '🟢', ravagerBurrow: '🕳️', shade: '👤', psionicStorm: '⚡', forceField: '🔷', voidPrison: '🌀', shuttle: '🛸', scan: '📡', dropPoint: '🎯' }

export type BoardHighlight =
  | { kind: 'deploy'; side: Side; depth: number; segs?: EdgeSeg[]; label?: string }
  | { kind: 'move'; unit: Unit; radius: number }
  | { kind: 'range'; unit: Unit; range: number }
  /** 이 유닛들 베이스에서 pad만큼 넓힌 영역 (소환 자리 범위): 사거리처럼 한 덩어리로, 글자 하나 */
  | { kind: 'near'; units: Unit[]; pad: number; label: string }
  /** 놓을 수 있는 영역 (점막 확산 등, SummonPick.zone): 점막 위에 밝게. pad = 토큰 반지름 */
  | { kind: 'zone'; zone: PickZone; pad: number }
  | { kind: 'cohesion'; lead: Model; base: Base; dist: number; label: string }
  /** 점 자리들 (돌격 자리 고치기: 대표 모형 중심이 끝날 수 있는 곳). 설명은 결정 카드에 */
  | { kind: 'spots'; pts: { x: number; y: number }[]; r: number }
  /** 이 지형 하나를 강조 (잔해 부수기 버튼에 마우스를 올렸을 때) */
  | { kind: 'terrain'; id: string }
  | null

export interface BoardPreview {
  unit: Unit
  models: Model[]
  ok: boolean
  /** 막 거절된 자리 (빨간 유령) */
  bad?: Model
  /** 다시 놓으려고 집어 든 모형 (원래 자리에 흐리게) */
  lifted?: number
}

/** 이동 중인 고스트를 칠 수 있는 적 무기 하나: 그 적 유닛 베이스 가장자리에서 range″ 테두리 */
export interface BoardThreat {
  unit: Unit
  range: number
  /** 무기 이름 (표시용) */
  label: string
}

/** 놓을 수 없는 곳 (적 모형에서 pad″ 안) */
export interface BoardKeepOut {
  units: Unit[]
  pad: number
  label: string
}

/** 미리 보여 줄 위험 범위 하나 (화염 벽·경계 사격·파괴 드론). hit = 지금 고스트 자리가 걸린다 */
export interface BoardHazard {
  h: Hazard
  hit: boolean
  /** 움직이는 유닛 자리: 범위 이름을 그쪽 테두리 안에 적는다 (위쪽은 다른 이름과 겹치기 쉽다) */
  toward?: Pt
}

/**
 * 지도 포커스: 지금 보여 주는 장면(돌격·공격·상대 이동 등)이 일어나는 곳을 크게 비춘다.
 * pts(판 인치)를 모두 담는 칸으로 판을 확대하고, key가 바뀌면 새 칸으로 부드럽게 옮겨 간다.
 * 사람이 판을 확대·이동하거나 '전체 보기'를 누르면 그 포커스는 그만둔다.
 */
export interface BoardFocus {
  key: string | number
  pts: Pt[]
  /** 칸 둘레 여유(인치), 기본 3 */
  pad?: number
}

/** 마우스를 올린 자리에 미리 보이는 모형 (놓을 자리, 이동 경로·거리) */
export interface HoverGhost {
  unit: Unit
  m: Model
  ok: boolean
  /** 대표 모형이 지나갈 길 (처음은 지금 자리) */
  path?: Pt[]
  /** 모형 옆에 붙는 짧은 글 (거리 등) */
  label?: string
  /** 모형 대신 긴 토큰(화염 벽·역장 방벽) 모양: m 자리, rot 방향 */
  long?: { rot: number }
  /** 모형 대신 마커 모양 (유물 사냥에서 떨어진 마커 놓기): 마커 번호 */
  marker?: number
  /** 모형 대신 둥근 토큰 모양 (위치 변환으로 옮길 토큰) */
  token?: { kind: string; side: Side }
}

/** 긴 토큰이 가운데에서 위로 뻗는 거리 (방향에 따라) */
function longReach(rot: number): number {
  return extent({ x: 0, y: 0, rot }, LONG_BASE).ey
}

/** 긴 토큰(화염 벽·역장 방벽) 40×100mm 타원. pad만큼 키운 범위도 그린다 */
function LongToken({ t, pad = 0, ...rest }: { t: { x: number; y: number; rot?: number }; pad?: number } & React.SVGProps<SVGEllipseElement>) {
  return <ellipse cx={t.x} cy={t.y} rx={LONG_BASE.a + pad} ry={LONG_BASE.b + pad} transform={`rotate(${((t.rot ?? 0) * 180) / Math.PI} ${t.x} ${t.y})`} {...rest} />
}

/** 예비 병력 칸에서는 큰 베이스를 줄여 그린다 (칸이 넘치거나 이름을 가리지 않게) */
/** 라벨 글자 폭 어림 (글자 크기 0.8): 한글은 넓고 나머지는 좁다 */
function labelWidth(text: string): number {
  let w = 0
  for (const ch of text) w += /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af✓]/.test(ch) ? 0.8 : 0.46
  return w
}

/** 이름표 한 칸 (판 좌표): 가운데 x, 글자 바닥 y, 폭 */
interface LabelSpot {
  x: number
  y: number
}

/**
 * 유닛 이름표 자리 (UI/UX 평가 2026-12-18): 이름표끼리 겹치거나 판 밖으로 나가지 않게.
 * 기본 자리(청색은 모형 아래, 적색은 위)부터 반대쪽, 위아래로 한 줄씩 밀어 보며 다른 이름표·모형과 덜 겹치는 곳을 고른다.
 */
function placeUnitLabels(
  items: { uid: string; cx: number; top: number; bottom: number; below: boolean; width: number; /** 이름표 아래에 붙는 높이 (체력 게이지) */ sub?: number }[],
  models: { x: number; y: number; r: number }[],
  board: { w: number; h: number },
  /** 피해야 할 다른 글씨 (임무 마커 번호·점령 표시 등) */
  fixed: { x0: number; x1: number; y0: number; y1: number }[] = [],
): Map<string, LabelSpot> {
  const H = 0.95
  const placed: { x0: number; x1: number; y0: number; y1: number }[] = []
  const out = new Map<string, LabelSpot>()
  const box = (x: number, y: number, wd: number, sub = 0) => ({ x0: x - wd / 2, x1: x + wd / 2, y0: y - H + 0.15, y1: y + 0.15 + sub })
  const overlap = (a: { x0: number; x1: number; y0: number; y1: number }, b: { x0: number; x1: number; y0: number; y1: number }) =>
    Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
  // 위쪽(먼저 그려지는) 유닛부터
  for (const it of [...items].sort((a, b) => a.top - b.top)) {
    const half = it.width / 2
    const x = Math.min(Math.max(it.cx, half + 0.15), board.w - half - 0.15)
    const under = it.bottom + 0.75
    const over = it.top - 0.3 - (it.sub ?? 0)
    const first = it.below ? under : over
    const second = it.below ? over : under
    const cands: number[] = [first, second]
    for (let k = 1; k <= 3; k++) cands.push(first + (it.below ? k : -k) * H, second + (it.below ? -k : k) * H)
    let best: { y: number; score: number } | null = null
    cands.forEach((y0, i) => {
      const y = Math.min(Math.max(y0, H - 0.1), board.h - 0.2 - (it.sub ?? 0))
      const b = box(x, y, it.width, it.sub)
      let score = i * 0.05
      for (const p of placed) score += overlap(b, p) * 10
      for (const f of fixed) score += overlap(b, f) * 5
      for (const m of models) score += overlap(b, { x0: m.x - m.r, x1: m.x + m.r, y0: m.y - m.r, y1: m.y + m.r })
      if (!best || score < best.score) best = { y, score }
    })
    const y = best!.y
    placed.push(box(x, y, it.width, it.sub))
    out.set(it.uid, { x, y })
  }
  return out
}

/** 판 위에서 알아야 하는 상태 (정지 상태는 라운드마다 거의 모두 얻어 빼 둔다) */
type StatusBadge = { key: string; glyph: [string, string]; name: [string, string]; off?: boolean }
function statusBadges(game: Game, u: Unit): StatusBadge[] {
  const out: StatusBadge[] = []
  const has = (s: string) => hasStatus(u, s)
  if (has('BURROWED')) out.push({ key: 'burrow', glyph: ['잠', 'B'], name: ['잠복 (은신 포함, 크기 0, 마커 점령 불가)', 'BURROWED (HIDDEN, Size 0, no marker control)'] })
  if (has('HIDDEN') && !has('BURROWED')) out.push({ key: 'hidden', glyph: ['은', 'H'], name: ['은신 (4″ 밖에서는 노릴 수 없고 모든 공격에 회피)', 'HIDDEN (targetable only within 4″, Evades every attack)'] })
  // 은신이지만 탐지 중이면 빨간 빗금 + 무엇 때문에 풀렸는지 (사용자 2026-12-20)
  if (has('HIDDEN') && !isHidden(game, u)) {
    const { ko, en } = hiddenRevealedText(game, u)
    out.forEach((b) => {
      b.off = true
      b.name = [`${ko} (지금은 4″ 밖에서도 노릴 수 있어요)`, `${en} (targetable from any range now)`]
    })
  }
  if (has('SIEGE MODE')) out.push({ key: 'siege', glyph: ['공', 'S'], name: ['공성 모드 (이동·질주·이탈·돌격 불가)', 'SIEGE MODE (no Move/Run/Disengage/Charge)'] })
  if (has('INFESTATION')) out.push({ key: 'infest', glyph: ['감', 'I'], name: ['감염', 'INFESTATION'] })
  // 죽음의 표식: 아직 표식 강화를 쓰지 않은 적 유닛이 하나라도 있으면 표시 (사용자 2026-12-19)
  if (game.units.some((x) => x.side !== u.side && alive(x) && x.boosts?.some((b) => b.vs === u.uid && b.name.en === 'Mark for Death')))
    out.push({ key: 'mark', glyph: ['표', 'M'], name: ['죽음의 표식 (이 유닛을 노리는 적의 첫 무기: 치명타(1)·정밀(1), 라운드 끝까지)', 'Mark for Death (enemy first weapon vs this unit: CRITICAL HIT (1), PRECISION (1), until end of Round)'] })
  return out
}

/** 탐지돼 은신이 풀린 유닛: 모형에 마우스를 올리면 무엇 때문인지 (사용자 2026-12-20) */
function RevealedTitle({ game, u }: { game: Game; u: Unit }) {
  const t = useT()
  if (!hasStatus(u, 'HIDDEN') || isHidden(game, u)) return null
  const { ko, en } = hiddenRevealedText(game, u)
  return <title>{t(`${u.card.name.ko}: ${ko}`, `${u.card.name.en}: ${en}`)}</title>
}

/** 상태 아이콘: 이름 옆 작은 둥근 칸 하나에 한 글자 (마우스를 올리면 이름) */
function StatusIcons({ x, y, badges }: { x: number; y: number; badges: StatusBadge[] }) {
  const t = useT()
  return (
    <>
      {badges.map((b, i) => (
        <g key={b.key} className={`sim-status sim-status-${b.key} ${b.off ? 'is-off' : ''}`}>
          <title>{t(b.name[0], b.name[1])}</title>
          <rect x={x + i * 1.1} y={y - 0.78} width={1} height={1} rx={0.5} />
          <text x={x + i * 1.1 + 0.5} y={y - 0.04} textAnchor="middle">
            {t(b.glyph[0], b.glyph[1])}
          </text>
          {b.off && <line className="sim-status-slash" x1={x + i * 1.1 + 0.1} y1={y + 0.12} x2={x + i * 1.1 + 0.9} y2={y - 0.68} />}
        </g>
      ))}
    </>
  )
}

function trayBase(b: Base): Base {
  const k = Math.min(1, 0.55 / b.b, 0.8 / b.a)
  return k >= 1 ? b : { ...b, a: b.a * k, b: b.b * k, arm: b.arm === undefined ? undefined : b.arm * k }
}

/**
 * 예비 병력은 판 밖에 그리지 않는다 (사용자 2026-12-18). 모형 자리는 판 옆 보이지 않는 곳(적색 B는 왼쪽, 청색 A는 오른쪽)에 두어,
 * 전개할 때 그 옆에서 모형을 꺼내 놓듯 판 위로 움직여 들어오게 한다.
 */
function trayModels(game: Game, side: Side): Map<string, Model[]> {
  const out = new Map<string, Model[]>()
  const { w, h } = game.config.board
  const x0 = side === 'B' ? -8 : w + 8
  for (const u of game.units) {
    if (u.side !== side || u.onField || !alive(u)) continue
    out.set(
      u.uid,
      u.models.map((m, i) => ({ id: m.id, x: x0 + (side === 'B' ? -1 : 1) * (i % 3) * 1.2, y: h / 2 + (Math.floor(i / 3) - 1) * 1.2, rot: facingOf(side) })),
    )
  }
  return out
}

/** 베이스 모양(원·회전한 타원·십자)을 pad만큼 키워 그린다 */
export function BaseShape({ m, base, pad = 0, ...rest }: { m: Model; base: Base; pad?: number } & React.SVGProps<SVGEllipseElement>) {
  const deg = ((m.rot ?? 0) * 180) / Math.PI
  if (isCross(base))
    return <path d={crossPath(base, pad)} transform={`translate(${m.x} ${m.y}) rotate(${deg})`} {...(rest as React.SVGProps<SVGPathElement>)} />
  return <ellipse cx={m.x} cy={m.y} rx={base.a + pad} ry={base.b + pad} transform={isRound(base) ? undefined : `rotate(${deg} ${m.x} ${m.y})`} {...rest} />
}

function ModelGlyph({ unit, m, ghost, ok, dim, lead, peek }: { unit: Unit; m: Model; ghost?: boolean; ok?: boolean; dim?: boolean; lead?: boolean; peek?: boolean }) {
  // 몸통 그림은 짧은 쪽 반지름에 맞춘다 (원형은 a = b, 십자는 막대 너비)
  const art = useBaseArt(unit)
  const cross = isCross(unit.base)
  const r = isCross(unit.base) ? 0.7 : unit.base.b
  const color = `var(--sim-${unit.side})`
  const f = m.rot ?? facingOf(unit.side)
  const fx = Math.cos(f)
  const fy = Math.sin(f)
  // 거절된 자리만 점선 유령으로. 새로 놓은 모형은 실제 모형처럼 그린다
  if (ghost && !ok)
    return (
      <BaseShape m={m} base={unit.base} fill="var(--sim-bad-bg)" stroke="var(--sim-bad)" strokeWidth={0.08} strokeDasharray="0.18 0.12" />
    )
  let body
  const id = unit.card.id
  if (/Marauder/.test(id)) {
    body = (
      <>
        <rect x={m.x - r * 0.55} y={m.y - r * 0.42} width={r * 1.1} height={r * 0.84} rx={r * 0.22} fill={color} />
        {[-0.3, 0.3].map((o) => (
          <line key={o} x1={m.x + o * r} y1={m.y} x2={m.x + o * r + fx * r * 0.92} y2={m.y + fy * r * 0.92} stroke="var(--sim-gun)" strokeWidth={0.1} />
        ))}
      </>
    )
  } else if (/Zergling|ling$/i.test(id)) {
    const p = (da: number, s: number) => `${m.x + Math.cos(f + da) * r * s},${m.y + Math.sin(f + da) * r * s}`
    body = <polygon points={`${p(0, 0.85)} ${p(2.4, 0.7)} ${p(-2.4, 0.7)}`} fill={color} />
  } else if (/Roach/.test(id)) {
    body = (
      <>
        <ellipse cx={m.x} cy={m.y} rx={r * 0.48} ry={r * 0.62} fill={color} />
        <circle cx={m.x + fx * r * 0.55} cy={m.y + fy * r * 0.55} r={r * 0.2} fill="var(--sim-gun)" />
      </>
    )
  } else if (/Hydralisk/.test(id)) {
    // 긴 몸통 + 앞쪽 머리
    const a = unit.base.a
    const deg = (f * 180) / Math.PI
    body = (
      <g transform={`rotate(${deg} ${m.x} ${m.y})`}>
        <ellipse cx={m.x - a * 0.12} cy={m.y} rx={a * 0.62} ry={r * 0.42} fill={color} />
        <circle cx={m.x + a * 0.6} cy={m.y} r={r * 0.36} fill={color} />
        <line x1={m.x + a * 0.45} y1={m.y - r * 0.5} x2={m.x + a * 0.82} y2={m.y - r * 0.62} stroke="var(--sim-gun)" strokeWidth={0.09} />
        <line x1={m.x + a * 0.45} y1={m.y + r * 0.5} x2={m.x + a * 0.82} y2={m.y + r * 0.62} stroke="var(--sim-gun)" strokeWidth={0.09} />
      </g>
    )
  } else {
    // 그 밖의 유닛: 몸통 + 바라보는 방향 표시
    body = (
      <>
        <circle cx={m.x} cy={m.y} r={r * 0.46} fill={color} />
        <line x1={m.x} y1={m.y} x2={m.x + fx * r * 0.95} y2={m.y + fy * r * 0.95} stroke="var(--sim-gun)" strokeWidth={Math.max(0.08, r * 0.12)} />
      </>
    )
  }
  // 전문가 무기를 든 모형 (9.1.7): 금색 베이스 테두리 + 마름모 표식으로 누가 전문가인지 늘 보이게
  const spec = Object.entries(unit.specialists ?? {}).filter(([, id]) => id === m.id).map(([w]) => w)
  const R = Math.max(unit.base.a, unit.base.b)
  const d = Math.max(0.28, r * 0.32)
  const bx = m.x + R * 0.72
  const by = m.y - R * 0.72
  return (
    <g opacity={dim ? 0.35 : 1} pointerEvents={ghost ? 'none' : undefined}>
      {ghost && <BaseShape m={m} base={unit.base} pad={0.16} fill="none" stroke="var(--sim-ok)" strokeWidth={lead ? 0.14 : 0.07} />}
      <BaseShape m={m} base={unit.base} fill="var(--sim-base)" stroke={spec.length ? 'var(--sim-specialist)' : color} strokeWidth={spec.length ? 0.16 : 0.09} />
      {art && cross ? (
        // 십자(X자) 베이스: 놓는 자리를 고르는 유령은 X자 그대로, 판 위 모형은 X자를 덮는 원 사진 (마우스를 올리면 숨김)
        ghost ? (
          body
        ) : (
          <g className={`sim-cross-art ${peek ? 'is-peek' : ''}`} pointerEvents="none">
            <circle cx={m.x} cy={m.y} r={crossCoverR(unit.base)} fill="var(--sim-base)" />
            {art(m)}
            <circle cx={m.x} cy={m.y} r={crossCoverR(unit.base)} fill="none" stroke={spec.length ? 'var(--sim-specialist)' : color} strokeWidth={spec.length ? 0.16 : 0.12} />
          </g>
        )
      ) : art ? (
        <>
          {art(m)}
          {/* 사진 위에 진영 색 테두리를 다시 그어 누구 모형인지 보이게 */}
          <BaseShape m={m} base={unit.base} fill="none" stroke={spec.length ? 'var(--sim-specialist)' : color} strokeWidth={spec.length ? 0.16 : 0.12} pointerEvents="none" />
        </>
      ) : (
        body
      )}
      {spec.length > 0 && (
        <g className="sim-specialist-mark">
          <title>{spec.join(', ')}</title>
          <polygon points={`${bx},${by - d} ${bx + d},${by} ${bx},${by + d} ${bx - d},${by}`} fill="var(--sim-specialist)" stroke="var(--sim-base)" strokeWidth={0.05} />
        </g>
      )}
    </g>
  )
}

/** 길(route)을 따라 지금 자리(x, y)까지 미끄러지게 한다. fade면 처음에 투명했다가 나타난다 (판 밖·베이스에서 나오는 모형) */
function slideAlong(el: Element, route: Pt[], x: number, y: number, opts: { fade?: boolean; delay?: number } = {}) {
  if (!route.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const last = route[route.length - 1]
  const pts = Math.hypot(last.x - x, last.y - y) < 0.01 ? route : [...route, { x, y }]
  const lens = pts.slice(1).map((b, k) => Math.hypot(b.x - pts[k].x, b.y - pts[k].y))
  const total = lens.reduce((n, l) => n + l, 0)
  if (total < 0.01 && !opts.fade) return
  let acc = 0
  const frames: Keyframe[] = pts.map((p, k) => {
    if (k > 0) acc += lens[k - 1]
    return { transform: `translate(${p.x - x}px, ${p.y - y}px)`, offset: total ? acc / total : k / Math.max(1, pts.length - 1) }
  })
  if (pts.length === 1) frames.push({ transform: 'translate(0px, 0px)', offset: 1 })
  if (opts.fade) {
    frames[0] = { ...frames[0], opacity: 0 }
    frames[frames.length - 1] = { ...frames[frames.length - 1], opacity: 1 }
  }
  el.animate(frames, { id: SLIDE_ID, duration: slideMs(total, !!opts.fade), easing: 'ease-in-out', delay: opts.delay ?? 0, fill: 'backwards' })
}

const SLIDE_ID = 'sim-slide'

/** slideAlong이 길이 total인 길을 가는 시간 (ms) */
const slideMs = (total: number, fade: boolean) => Math.min(1400, (fade ? 380 : 250) + total * 60)

/**
 * 지나가며 없앤 지형 (수풀, 거대 유닛이 민 크기 0·1 지형). 규칙에서는 명령 즉시 없어지지만,
 * 판에서는 움직이는 대표 모형이 거기 닿을 때 부서져 사라지게 잠깐 더 그린다
 */
function TerrainGone({ game, flip, theme, artId, entering }: { game: Game; flip?: boolean; theme: string; artId: string; entering?: (u: Unit, m: Model) => Pt[] | null }) {
  const prev = useRef<Game | null>(null)
  const [gone, setGone] = useState<{ t: Terrain; delay: number; key: string }[]>([])
  const terrain = game.config.terrain
  useLayoutEffect(() => {
    const before = prev.current
    prev.current = game
    if (!before || before.config.terrain === terrain) return
    const now = new Set((terrain ?? []).map((t) => t.id))
    const lost = (before.config.terrain ?? []).filter((t) => !now.has(t.id))
    if (!lost.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // 이번에 움직인 대표 모형들이 간 길 (화면에 미끄러지는 길과 같은 길)
    const routes: { pts: Pt[]; fade: boolean }[] = []
    for (const u of game.units) {
      const o = before.units.find((x) => x.uid === u.uid)
      const a = o?.models[0]
      const b = u.models[0]
      if (!o || !u.onField || !b) continue
      if (!o.onField) {
        const r = entering?.(u, b)
        if (r && r.length > 1) routes.push({ pts: r, fade: true })
      } else if (a && Math.hypot(a.x - b.x, a.y - b.y) > 0.01) routes.push({ pts: moveRoute(game, u, a, b), fade: false })
    }
    const add = lost.map((t) => {
      let best = { d: Infinity, delay: 0 }
      for (const r of routes) {
        const lens = r.pts.slice(1).map((p, k) => Math.hypot(p.x - r.pts[k].x, p.y - r.pts[k].y))
        const total = lens.reduce((n, l) => n + l, 0)
        if (total < 0.01) continue
        let acc = 0
        r.pts.slice(1).forEach((p, k) => {
          const q = r.pts[k]
          for (let i = 0; i <= 12; i++) {
            const f = i / 12
            const d = polyDist({ x: q.x + (p.x - q.x) * f, y: q.y + (p.y - q.y) * f }, t.poly)
            if (d < best.d) best = { d, delay: slideMs(total, r.fade) * ((acc + lens[k] * f) / total) }
          }
          acc += lens[k]
        })
      }
      return { t, delay: Math.round(best.delay), key: `${t.id}-${Date.now()}` }
    })
    setGone((g) => [...g, ...add])
    const keys = new Set(add.map((x) => x.key))
    const wait = Math.max(...add.map((x) => x.delay)) + 700
    window.setTimeout(() => setGone((g) => g.filter((x) => !keys.has(x.key))), wait)
  }, [terrain])
  if (!gone.length) return null
  return (
    <g pointerEvents="none">
      {gone.map((x) => (
        <g key={x.key} className="sim-ter-gone" style={{ animationDelay: `${x.delay}ms` }}>
          <TerrainArt terrain={[x.t]} id={`${artId}-gone-${x.key}`} flip={flip} theme={theme} />
        </g>
      ))}
    </g>
  )
}

/**
 * 판 위 모형이 다 미끄러져 멈출 때까지 기다린다. AI의 다음 판단은 계산이 무거워 화면을 잠깐 멈추게 하니,
 * 움직이는 도중(놓이기 직전)이 아니라 멈춘 뒤에 하도록 쓴다
 */
export function boardSettled(): Promise<void> {
  // 마지막 자리가 화면에 그려질 때까지 한 프레임 더. 탭이 숨겨져 프레임이 안 오면 오래 기다리지 않는다
  const painted = () => new Promise<void>((r) => {
    const t = window.setTimeout(r, 100)
    requestAnimationFrame(() => setTimeout(() => (window.clearTimeout(t), r()), 0))
  })
  return Promise.race([settle().then(painted), new Promise<void>((r) => window.setTimeout(r, 3000))])
}

function settle(): Promise<void> {
  const sliding = document.getAnimations().filter((a) => a.id === SLIDE_ID && a.playState !== 'finished' && a.playState !== 'idle')
  if (!sliding.length) return Promise.resolve()
  return Promise.all(sliding.map((a) => a.finished.catch(() => undefined))).then(settle)
}

/** 판에 들어오는 모형을 줄지어 내보낼 때 모형 사이 간격 (ms) */
const ENTER_GAP = 110

/**
 * 모형 자리가 바뀌면 순간이동하지 않고 앞 자리에서 새 자리로 미끄러져 가게 한다.
 * 이동·질주·돌격·대열 정비·이탈 모두 같은 방식. 예비 병력 칸에서 판으로 올라오면(전개) enter가 준 길로
 * 진입 지점에서 나온다 (빈 길이면 그 자리에 그대로: 고스트로 이미 보여 준 전개)
 */
function Moving({ x, y, path, enter, delay, children }: { x: number; y: number; path?: (from: Pt, to: Pt) => Pt[]; enter?: (from: Pt) => Pt[] | null; delay?: number; children: React.ReactNode }) {
  const ref = useRef<SVGGElement>(null)
  const prev = useRef({ x, y })
  useLayoutEffect(() => {
    const from = prev.current
    prev.current = { x, y }
    const d = Math.hypot(from.x - x, from.y - y)
    if (d < 0.01 || !ref.current) return
    const into = enter?.(from)
    if (into) return slideAlong(ref.current, into, x, y, { fade: true, delay })
    // 벽에 막힌 이동은 돌아간 길을 따라 그린다
    slideAlong(ref.current, path?.(from, { x, y }) ?? [from, { x, y }], x, y)
  }, [x, y, path])
  return <g ref={ref}>{children}</g>
}

/** 놓아 보는 고스트: 처음 나타날 때 enter 길로 들어오고, 자리를 바꾸면 거기서 미끄러진다 */
function Arriving({ x, y, enter, delay, children }: { x: number; y: number; enter?: Pt[] | null; delay?: number; children: React.ReactNode }) {
  const ref = useRef<SVGGElement>(null)
  const prev = useRef<Pt | null>(null)
  useLayoutEffect(() => {
    const from = prev.current
    prev.current = { x, y }
    if (!ref.current) return
    if (!from) {
      if (enter) slideAlong(ref.current, enter, x, y, { fade: true, delay })
      return
    }
    if (Math.hypot(from.x - x, from.y - y) >= 0.01) slideAlong(ref.current, [from, { x, y }], x, y)
  }, [x, y])
  return <g ref={ref}>{children}</g>
}

/**
 * 판과 판 밖의 예비 병력 칸. 모형 하나하나를 카드의 베이스 크기대로 그린다.
 * A의 진입 경계는 아래, B는 위. 판을 누르면 그 자리(인치)를, 유닛을 누르면 그 유닛을 알려 준다.
 */
/** 비추는 유닛 아래 이름표. cls 'side'면 그 유닛 쪽 색 테두리 */
export interface SpotTag {
  uid: string
  text: string
  cls: 'side' | 'sim-spot-tag-def' | 'sim-spot-tag-help'
}

/**
 * 사거리 테두리 묶음: 유닛 모형마다 그린 원의 바깥 테두리만 (겹친 안쪽 선은 지운다) + 유닛 아래 이름·거리 한 줄씩.
 * 적 위협(빨강)과 마우스를 올린 유닛의 모든 사거리(그 쪽 색)가 같이 쓴다
 */
function RangeRings({ list, id, w, h, side }: { list: BoardThreat[]; id: string; w: number; h: number; side?: Side }) {
  const cls = side ? 'sim-urange' : 'sim-threat'
  return (
    <g className={cls} pointerEvents="none" style={side ? ({ '--ring': `var(--sim-${side})` } as CSSProperties) : undefined}>
      <clipPath id={`${id}-clip`}>
        <rect x={0} y={0} width={w} height={h} />
      </clipPath>
      {list.map(({ unit, range }, i) => (
        <g key={`${unit.uid}-${i}`} clipPath={`url(#${id}-clip)`}>
          <mask id={`${id}-m${i}`}>
            <rect x={-PAD - range} y={-PAD - range} width={w + (PAD + range) * 2} height={h + (PAD + range) * 2} fill="white" />
            {unit.models.map((m) => (
              <BaseShape key={m.id} m={m} base={unit.base} pad={range} fill="black" />
            ))}
          </mask>
          <g mask={`url(#${id}-m${i})`}>
            {unit.models.map((m) => (
              <BaseShape key={m.id} className={`${cls}-ring`} m={m} base={unit.base} pad={range} />
            ))}
          </g>
        </g>
      ))}
      {/* 유닛 아래에 이름과 거리 (하나마다 한 줄) */}
      {list.map(({ unit, range, label }, i) => {
        const m = unit.models[0]
        const row = list.slice(0, i).filter((x) => x.unit.uid === unit.uid).length
        // 유닛 사거리는 테두리마다 그 테두리 맨 위에 (반지름이 달라 겹치지 않고, 유닛 이름도 가리지 않는다)
        const top = unit.models.reduce((a, b) => (b.y < a.y ? b : a), m)
        const y = side ? Math.max(0.8, top.y - Math.max(unit.base.a, unit.base.b) - range - 0.2) : m.y + Math.max(unit.base.a, unit.base.b) + 0.85 + row * 0.8
        return (
          <text key={`l${unit.uid}-${i}`} className={`${cls}-label`} x={side ? top.x : m.x} y={y} textAnchor="middle">
            {label} {range}″
          </text>
        )
      })}
    </g>
  )
}

export function Board({
  game,
  selected,
  highlight,
  preview,
  tipGhost,
  targetable,
  showControl,
  lead,
  loose,
  targeting,
  unseen,
  idle,
  templates,
  attackLine,
  spotlight,
  onTapBoard,
  onHoverBoard,
  hover,
  unitTips,
  infoTips,
  infoTipUids,
  onTip,
  tipsFirstTap,
  onTapUnit,
  recent,
  supplyView,
  threats,
  unitRanges,
  inspected,
  onHoverUnit,
  hazards,
  keepOut,
  blast,
  hazardWarn,
  rotateDrag,
  dragMove,
  confirmTaps,
  snapTaps,
  flip,
  chargeTags,
  focus,
  entering,
  previewEntry,
}: {
  /** 예비 병력 칸에서 판으로 막 올라온 유닛의 모형이 들어오는 길 (null: 모름, 빈 배열: 고스트로 이미 보여 줘서 그 자리에 그대로) */
  entering?: (u: Unit, m: Model) => Pt[] | null
  /** 전개 고스트가 처음 나타날 때 들어오는 길 (lead = 대표 모형 고스트) */
  previewEntry?: ((m: Model, lead: Model) => Pt[] | null) | null
  /** 지도 포커스 (null이면 원래 보기로 돌아간다) */
  focus?: BoardFocus | null
  /** 돌격 대상 고르는 중: 대상마다 필요 거리와 필요 눈 (고른 유닛 → 대상 점선 + 가운데 표) */
  chargeTags?: { from: string; tags: { uid: string; text: string; tone: 'good' | 'mid' | 'hard' | 'far'; route?: { x: number; y: number }[]; endRot?: number }[] } | null
  /** 판을 180° 돌려 본다 (친구와 대전에서 적색 쪽: 자기 진입 경계가 아래). 글씨는 바로 선다 */
  flip?: boolean
  /** 터치: 자리를 놓는 중이면 첫 탭은 미리보기, 같은 자리 두 번째 탭에 놓는다 */
  confirmTaps?: boolean
  /** 터치: 모형을 살짝 빗나가게 눌러도 가장 가까운 모형을 누른 것으로 본다 */
  snapTaps?: boolean
  /**
   * 타원형 베이스: 누른 채 끌어 방향 돌리기. 누른 자리에 놓을 모형이 끄는 쪽을 보고,
   * 손을 떼도 놓지 않는다: 먼저 돌리고, 그다음 누르는 자리에 그 방향으로 놓는다 (커뮤니티 제보 2026-12-24). 끄는 동안 onTurn(방향, 라디안)
   */
  rotateDrag?: { onTurn: (rot: number) => void } | null
  /**
   * 모형을 눌러 끌어 옮기기 (커뮤니티 요청 2026-12-24). grab: 누른 자리(여유 tol인치)에 끌 수 있는 모형이 있으면 그 열쇠.
   * 조금(8px) 움직이면 start, 끄는 동안 move, 손을 떼면 drop (그 자리에 바로 놓는다), 두 번째 손가락·취소는 cancel.
   * 모형 위에서 시작한 끌기만 이것이고, 빈 자리에서 끌면 전처럼 돌리기(rotateDrag)·판 옮기기
   */
  dragMove?: { grab: (p: Pt, tol: number) => number | null; start: (key: number) => void; move: (p: Pt) => void; drop: (p: Pt) => void; cancel: () => void } | null
  /** 적 사거리 (이동 중 위협 범위) */
  threats?: BoardThreat[] | null
  /** 마우스를 올린(터치는 정보를 연) 유닛의 모든 사거리·범위: 그 쪽 색 테두리와 이름 (사용자 2026-12-22) */
  unitRanges?: BoardThreat[] | null
  /** 정보를 보고 있는 유닛 (고른 유닛과 따로): 점선 테두리 */
  inspected?: string | null
  /** 마우스가 유닛 위에 올라가거나 벗어날 때 (터치는 부르지 않는다) */
  onHoverUnit?: (uid: string | null) => void
  /** 위험 범위 (이동·배치·돌격 고르는 중) */
  hazards?: BoardHazard[] | null
  /** 놓을 수 없는 곳: 적 모형 베이스에서 pad″ 안 (차원 관문·잠복 기습의 적 10″, 수정탑·표지 설치 등). 베이스가 이 안에 조금이라도 들면 못 놓는다 */
  keepOut?: BoardKeepOut | null
  /** 사보타주 드론·화염 벽을 놓기 전: 놓일 자리의 범위와 지금 폭발에 걸리는 유닛 */
  blast?: { h: Hazard; caught: Unit[] } | null
  /** 고스트가 위험 범위에 걸렸을 때 고스트 위에 띄울 경고 */
  hazardWarn?: { x: number; y: number; r: number; text: string } | null
  /** 직전 활성화의 흔적 */
  /** 튜토리얼 점령 장: 유닛 이름 옆 현재 인구수, 마커 위에 3″ 안 양쪽 인구수 합 */
  supplyView?: boolean
  recent?: RecentAction | null
  /** 지금 공격의 템플릿 (8.7.6) */
  templates?: TemplateShape[]
  /** 지금 처리 중인 공격: 누가 누구를 (공격 유닛·대상 유닛 둘레와 화살표) */
  /** support: 반응으로 아군을 돕는 선 (받는 쪽 둘레도 쓴 쪽 색) */
  attackLine?: { from: string; to: string; support?: boolean } | null
  /** 상대(AI·친구)가 공격을 시작하거나 반응·카드를 쓸 때 잠깐: 그 유닛들만 밝히고 나머지는 어둡게, 유닛 아래에 이름표 (둘레·화살표는 attackLine) */
  spotlight?: { tags: SpotTag[] } | null
  game: Game
  selected: string | null
  highlight: BoardHighlight
  preview: BoardPreview | null
  /** 추천한 소환·설치·배치 능력이 놓을 것 (유닛 모형·토큰 유령, 맨 앞 것 위에 label) */
  tipGhost?: { units: { unit: Unit; models: Model[] }[]; tokens: Token[]; label: string } | null
  targetable: string[]
  showControl?: boolean
  onTapBoard?: (x: number, y: number) => void
  /** 마우스가 판 위에서 움직일 때 (null이면 판 밖으로 나감) */
  onHoverBoard?: (p: { x: number; y: number } | null) => void
  hover?: HoverGhost | null
  /** 유닛 uid → 짧은 안내 (사격·돌격 대상이 못 되는 이유). 마우스를 올리거나 누르면 그 자리에 뜬다 */
  unitTips?: Record<string, string> | null
  /** 노릴 수 있는 대상 아래 꼬리표 (이 대상이라 피해·회피·방어가 달라짐). 이 유닛들의 unitTips는 경고가 아닌 안내 */
  infoTips?: { uid: string; /** 앞에 작은 회색 글씨 */ label?: string; text: string }[] | null
  /** 경고가 아닌 안내 줄(노란 테두리)인 unitTips (노릴 수 있는 대상의 예상 피해) */
  infoTipUids?: string[]
  /** 주면 떠 있는 안내 대신 이 콜백으로 넘긴다 (판 아래 띠에 보여 판을 가리지 않게, 사용자 2026-12-23) */
  onTip?: (tip: { uid: string; text: string; info: boolean; next: boolean } | null) => void
  /** 터치: 안내가 있는 유닛을 처음 누르면 안내만 띄우고, 띄운 채로 한 번 더 누르면 원래대로 (상세 정보) */
  tipsFirstTap?: boolean
  /** 이동 때 고른 대표 모형 (원래 자리에 표시) */
  lead?: { uid: string; id: number } | null
  /** 대상을 고르는 중이면 true: 대상이 될 수 있는 유닛과 고른 유닛만 밝게 두고 나머지는 어둡게 */
  targeting?: boolean
  /** 사격 대상을 고를 때 지형에 가려 보이지 않는 모형 (유닛 uid → 모형 id): 어둡게 */
  unseen?: Record<string, number[]>
  /** 사격하는 유닛에서 사거리·시야가 안 나와 쏘지 못하는 모형 (어둡게) */
  idle?: Record<string, number[]>
  /** 다시 놓일 모형 (지금 자리는 무시해도 되는 모형): 어둡게 그린다 */
  loose?: { uid: string; ids: number[] } | null
  /** 누른 모형과 그 자리(인치)도 함께 알려 준다 */
  onTapUnit?: (uid: string, modelId?: number, x?: number, y?: number, touch?: boolean) => void
}) {
  const t = useT()
  const localize = useLocalize()
  const artId = useTerrainArtId()
  const theme = game.config.terrainTheme === ('marSara' as string) ? 'koprulu' : (game.config.terrainTheme ?? 'lostTemple')
  // 지형 이름표 (마우스를 올렸을 때만 보인다). 언어가 바뀔 때만 새로 만들어 TerrainArt가 다시 그리지 않게
  const { lang } = useLang()
  const terrainLabel = useCallback(
    (tr: Terrain) => {
      const t = (ko: string, en: string) => (lang === 'en' ? en : ko)
      return tr.look === 'rubble'
        ? t('잔해 · 부쉬처럼 시야만 가림', 'Rubble · blocks sight like a bush')
        : tr.look === 'debris'
          ? t('잔해 더미 · 크기 1', 'Debris · Size 1')
          : tr.look === 'trees'
            ? t('나무 숲 · 크기 2', 'Trees · Size 2')
          : tr.look === 'cracked'
            ? t('금 간 벽 · 부쉬처럼 시야만 가림, 지나가면 부서짐', 'Cracked wall · blocks sight like a bush, breaks when crossed')
            : tr.kind === 'grass'
              ? t('부쉬 · 시야만 가림', 'Bush · blocks sight')
              : tr.top
                ? t(`고지대 · 크기 ${tr.size}`, `High ground · Size ${tr.size}`)
                : t(`크기 ${tr.size}`, `Size ${tr.size}`)
    },
    [lang],
  )
  const svgRef = useRef<SVGSVGElement>(null)
  /** 판 좌표(인치)로 그리는 층. 뒤집으면 이 층만 돌린다 */
  const rootRef = useRef<SVGGElement>(null)
  const { w, h } = game.config.board
  /* 사거리(무기) · 소환 자리 범위: 모형마다 넓힌 베이스를 합친 한 덩어리 */
  const area = (() => {
    if (highlight?.kind === 'range') return { near: false, pad: highlight.range, shapes: highlight.unit.models.map((m) => ({ m, base: highlight.unit.base })), label: '', top: null }
    if (highlight?.kind !== 'near') return null
    const shapes = highlight.units.flatMap((u) => u.models.map((m) => ({ m, base: u.base })))
    const s0 = shapes.reduce((a, b) => (b.m.y - Math.max(b.base.a, b.base.b) < a.m.y - Math.max(a.base.a, a.base.b) ? b : a), shapes[0])
    const top = s0 ? { x: s0.m.x, y: s0.m.y - Math.max(s0.base.a, s0.base.b) - highlight.pad } : null
    return { near: true, pad: highlight.pad, shapes, label: highlight.label, top }
  })()
  const trays = { A: trayModels(game, 'A'), B: trayModels(game, 'B') }
  // 전개 고스트: 이번에 새로 나타난 모형끼리 줄지어 들어오게 (먼저 놓은 고스트는 그대로)
  const ghostSeen = useRef<{ uid: string; ids: Set<number> }>({ uid: '', ids: new Set() })
  const ghostFresh = preview ? preview.models.filter((m) => !(ghostSeen.current.uid === preview.unit.uid && ghostSeen.current.ids.has(m.id))).map((m) => m.id) : []
  useEffect(() => {
    ghostSeen.current = { uid: preview?.unit.uid ?? '', ids: new Set(preview?.models.map((m) => m.id) ?? []) }
  })
  const ghostDelay = (id: number) => Math.max(0, ghostFresh.indexOf(id)) * ENTER_GAP
  const full = { x: -PAD, y: -PAD, w: w + PAD * 2, h: h + PAD * 2 }
  // 폰: 두 손가락으로 판 확대·이동 (z = 배율, c = 보이는 가운데)
  const [zoom, setZoom] = useState<{ z: number; cx: number; cy: number } | null>(null)
  const clampView = (z: number, cx: number, cy: number) => {
    const vw = full.w / z
    const vh = full.h / z
    const x = Math.min(Math.max(cx - vw / 2, full.x), full.x + full.w - vw)
    const y = Math.min(Math.max(cy - vh / 2, full.y), full.y + full.h - vh)
    return { x, y, w: vw, h: vh }
  }
  // 지도 포커스: 사람이 손대면 그 포커스(key)는 그만둔다
  const [dropped, setDropped] = useState<string | number | null>(null)
  const focusOn = focus && focus.pts.length && focus.key !== dropped ? focus : null
  const focusView = focusOn ? fitFocus(focusOn) : null
  function fitFocus(f: BoardFocus) {
    const pad = f.pad ?? 3
    let x0 = Math.min(...f.pts.map((p) => p.x)) - pad
    let x1 = Math.max(...f.pts.map((p) => p.x)) + pad
    let y0 = Math.min(...f.pts.map((p) => p.y)) - pad
    let y1 = Math.max(...f.pts.map((p) => p.y)) + pad
    if (flip) [x0, x1, y0, y1] = [w - x1, w - x0, h - y1, h - y0]
    // 너무 크게 키우지 않는다: 화면에서 1인치가 40px 남짓까지 (폰은 더, 큰 화면은 덜 확대)
    const px = svgRef.current?.getBoundingClientRect().width || 800
    const maxZ = Math.min(3.2, Math.max(1, (40 * full.w) / px))
    const z = Math.min(maxZ, full.w / Math.max(1, x1 - x0), full.h / Math.max(1, y1 - y0))
    if (z < 1.15) return null
    return clampView(z, (x0 + x1) / 2, (y0 + y1) / 2)
  }
  const target = focusView ?? (zoom ? clampView(zoom.z, zoom.cx, zoom.cy) : full)
  // 보이는 칸은 목표 칸으로 미끄러져 간다 (손가락으로 움직일 때는 바로)
  const [view, setView] = useState(target)
  const snapView = useRef(false)
  const shownRef = useRef(view)
  shownRef.current = view
  useEffect(() => {
    const from = shownRef.current
    const same = Math.abs(from.x - target.x) + Math.abs(from.y - target.y) + Math.abs(from.w - target.w) + Math.abs(from.h - target.h) < 0.01
    if (same) return
    if (snapView.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      snapView.current = false
      setView(target)
      return
    }
    const t0 = performance.now()
    const dur = 550
    let raf = 0
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur)
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
      setView({ x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, w: from.w + (target.w - from.w) * e, h: from.h + (target.h - from.h) * e })
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target.x, target.y, target.w, target.h])
  /** 사람이 판을 확대·이동: 포커스를 그만두고 지금 보이는 칸에서 이어 간다 */
  const userZoom = (z: { z: number; cx: number; cy: number } | null, snap = true) => {
    snapView.current = snap
    if (focusRef.current) setDropped(focusRef.current.key)
    setZoom(z)
  }
  const focusRef = useRef(focusOn)
  focusRef.current = focusOn
  /** 모형을 끌어 옮기는 중 (pointerdown이 touchstart보다 먼저 와서, 판 옮기기는 이것을 보고 비킨다) */
  const moveDrag = useRef<{ id: number; key: number; sx: number; sy: number; on: boolean } | null>(null)
  // 한 손가락 끌기는 돌리기에 쓴다 (판 옮기기는 두 손가락으로)
  const rotateDragRef = useRef(rotateDrag)
  rotateDragRef.current = rotateDrag
  const viewRef = useRef(view)
  viewRef.current = view
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    let pinch: { d: number; z: number; bx: number; by: number } | null = null
    let pan: { sx: number; sy: number; cx: number; cy: number; moved: boolean } | null = null
    const frac = (x: number, y: number) => {
      const r = el.getBoundingClientRect()
      return { fx: (x - r.left) / r.width, fy: (y - r.top) / r.height }
    }
    const start = (e: TouchEvent) => {
      const v = viewRef.current
      if (e.touches.length === 2) {
        const [a, b] = [e.touches[0], e.touches[1]]
        const { fx, fy } = frac((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2)
        pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: full.w / v.w, bx: v.x + fx * v.w, by: v.y + fy * v.h }
        pan = null
      } else if (e.touches.length === 1 && v.w < full.w && !rotateDragRef.current && !moveDrag.current) {
        pan = { sx: e.touches[0].clientX, sy: e.touches[0].clientY, cx: v.x + v.w / 2, cy: v.y + v.h / 2, moved: false }
      }
    }
    const move = (e: TouchEvent) => {
      // 모형을 끄는 동안 화면이 스크롤되지 않게 (스크롤이 시작되면 브라우저가 끌기를 취소한다)
      if (moveDrag.current && e.touches.length === 1) {
        e.preventDefault()
        return
      }
      if (pinch && e.touches.length === 2) {
        e.preventDefault()
        const [a, b] = [e.touches[0], e.touches[1]]
        const z = Math.min(4, Math.max(1, (pinch.z * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) / pinch.d))
        if (z < 1.05) return userZoom(null)
        const { fx, fy } = frac((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2)
        const vw = full.w / z
        const vh = full.h / z
        userZoom({ z, cx: pinch.bx - fx * vw + vw / 2, cy: pinch.by - fy * vh + vh / 2 })
      } else if (pan && e.touches.length === 1) {
        const dx = e.touches[0].clientX - pan.sx
        const dy = e.touches[0].clientY - pan.sy
        if (!pan.moved && Math.hypot(dx, dy) < 8) return
        pan.moved = true
        e.preventDefault()
        const r = el.getBoundingClientRect()
        const v = viewRef.current
        const z = full.w / v.w
        const c = clampView(z, pan.cx - (dx / r.width) * v.w, pan.cy - (dy / r.height) * v.h)
        userZoom({ z, cx: c.x + c.w / 2, cy: c.y + c.h / 2 })
      }
    }
    const end = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null
      if (e.touches.length === 0) pan = null
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end, { passive: true })
    el.addEventListener('touchcancel', end, { passive: true })
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
  }, [full.w, full.h, full.x, full.y])
  // 터치로 누른 것인지 (두 번 탭 확정·넓은 판정은 터치에만)
  const touchRef = useRef(false)
  /** 마우스가 올라간(터치는 누르고 있는) 십자 베이스 모형 'uid:id': 그 모형은 원 사진을 숨겨 X자만 보인다 */
  const [peek, setPeek] = useState<string | null>(null)
  const peekAt = (e: React.PointerEvent) => {
    const p = toBoard(e)
    let hit: string | null = null
    if (p)
      for (const u of game.units) {
        if (!u.onField || !alive(u) || !isCross(u.base)) continue
        const R = crossCoverR(u.base)
        const m = u.models.find((m) => Math.hypot(m.x - p.x, m.y - p.y) <= R)
        if (m) hit = `${u.uid}:${m.id}`
      }
    if (hit !== peek) setPeek(hit)
  }
  const firstTap = useRef<{ x: number; y: number } | null>(null)
  const [tapMark, setTapMark] = useState<{ x: number; y: number } | null>(null)
  /** 떠 있는 유닛 안내 (화면 좌표) */
  const [tipAt, setTipAt] = useState<{ uid: string; x: number; y: number } | null>(null)
  const tipKey = unitTips ? Object.keys(unitTips).join() : ''
  useEffect(() => setTipAt(null), [tipKey])
  const tipText = tipAt && unitTips?.[tipAt.uid]
  const tipInfo = !!tipAt && (!!infoTipUids?.includes(tipAt.uid) || !!infoTips?.some((x) => x.uid === tipAt.uid))
  const tipNext = !!tipAt && !!tipsFirstTap && touchRef.current && targetable.includes(tipAt.uid)
  useEffect(() => {
    onTip?.(tipAt && tipText ? { uid: tipAt.uid, text: tipText, info: tipInfo, next: tipNext } : null)
  }, [onTip, tipAt, tipText, tipInfo, tipNext])
  /** 판 좌표 p에 있는 안내 대상 유닛 (모형 베이스 안, 여유 tol인치) */
  const tipUnitAt = (p: { x: number; y: number }, tol: number): string | null => {
    if (!unitTips) return null
    let best: { uid: string; d: number } | null = null
    for (const u of game.units) {
      if (!unitTips[u.uid] || !u.onField || !alive(u)) continue
      for (const m of u.models) {
        const d = Math.hypot(m.x - p.x, m.y - p.y) - u.r
        if (d <= tol && (!best || d < best.d)) best = { uid: u.uid, d }
      }
    }
    return best?.uid ?? null
  }
  useEffect(() => {
    firstTap.current = null
    setTapMark(null)
  }, [confirmTaps, game])
  /** 화면 px를 판 인치로 */
  const pxToIn = (px: number) => {
    const ctm = svgRef.current?.getScreenCTM()
    return ctm ? px / Math.hypot(ctm.a, ctm.b) : px / 10
  }
  const tapBoard = (p: { x: number; y: number }) => {
    if (!onTapBoard) return
    if (touchRef.current && confirmTaps) {
      const f = firstTap.current
      if (!f || Math.hypot(f.x - p.x, f.y - p.y) > pxToIn(28)) {
        firstTap.current = p
        setTapMark(p)
        onHoverBoard?.(p)
        return
      }
      firstTap.current = null
      setTapMark(null)
      onTapBoard(f.x, f.y)
      return
    }
    onTapBoard(p.x, p.y)
  }

  const toBoard = (e: MouseEvent) => {
    const svg = svgRef.current
    // 뒤집힌 판이면 돌린 층의 좌표로 (판 인치)
    const ctm = (rootRef.current ?? svg)?.getScreenCTM()
    if (!svg || !ctm) return null
    const pt = svg.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    const p = pt.matrixTransform(ctm.inverse())
    return { x: p.x, y: p.y }
  }

  /** 거리 재기 (규칙서 4.1): 켜 두면 판을 누르는 것은 게임에 가지 않고 잴 끝을 고른다 */
  const [ruler, setRuler] = useState(false)
  const [rulerA, setRulerA] = useState<RulerEnd | null>(null)
  const [rulerB, setRulerB] = useState<RulerEnd | null>(null)
  /** 마우스: 첫 끝을 고른 뒤 가리키는 곳 */
  const [rulerHover, setRulerHover] = useState<RulerEnd | null>(null)
  /** 두 끝을 다 고르면 잰 줄은 남기고 판 누르기는 게임으로 (옮기는 동안에도 거리가 보인다, 사용자 2026-12-27) */
  const rulerPinned = !ruler && !!rulerA && !!rulerB
  const toggleRuler = () => {
    setRuler(!ruler && !rulerPinned)
    setRulerA(null)
    setRulerB(null)
    setRulerHover(null)
    setTipAt(null)
    onHoverBoard?.(null)
  }
  useEffect(() => {
    if (!ruler) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !anyModalOpen()) setRuler(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [ruler])
  const rulerTol = () => pxToIn(touchRef.current ? 14 : 3)
  const rulerTap = (e: React.MouseEvent) => {
    e.stopPropagation()
    const p = toBoard(e)
    if (!p) return
    const end = pickEnd(game, p, rulerTol())
    if (rulerA && !rulerB) {
      // 같은 것을 다시 누르면 첫 끝을 지운다
      if (sameEnd(end, rulerA)) setRulerA(null)
      else {
        setRulerB(end)
        setRuler(false)
      }
    } else {
      setRulerA(end)
      setRulerB(null)
    }
    setRulerHover(null)
  }

  /** 누른 채 끌어 돌리기: 누른 곳(판 인치)·화면 px, 끄는 중이면 지금 끝 */
  const drag = useRef<{ id: number; at: Pt; sx: number; sy: number; on: boolean } | null>(null)
  const [dragLine, setDragLine] = useState<{ a: Pt; b: Pt } | null>(null)
  /** 끌기가 끝난 직후의 click은 무시한다 (끌기는 돌리기만 한다) */
  const skipClick = useRef(false)
  const skipMoveClick = useRef(false)
  const endDrag = () => {
    drag.current = null
    setDragLine(null)
  }
  const turnable = !!rotateDrag
  const endMoveDrag = () => {
    const d = moveDrag.current
    moveDrag.current = null
    if (d?.on) dragMoveRef.current?.cancel()
  }
  const dragMoveRef = useRef(dragMove)
  dragMoveRef.current = dragMove
  const movable = !!dragMove
  useEffect(() => {
    if (!movable) moveDrag.current = null
  }, [movable])
  useEffect(() => {
    if (!turnable) endDrag()
  }, [turnable])

  const unitModels = (u: Unit): Model[] => (u.onField ? u.models : (trays[u.side].get(u.uid) ?? []))
  const grid = []
  for (let i = 2; i < w; i += 2) grid.push(<line key={`v${i}`} x1={i} y1={0} x2={i} y2={h} />)
  for (let i = 2; i < h; i += 2) grid.push(<line key={`h${i}`} x1={0} y1={i} x2={w} y2={i} />)
  const dimActivated = game.phase === 'movement' || game.phase === 'assault' || game.phase === 'combat'
  const name = (s: Side) => game.config.players[s].name
  // 득점 1단계(점령 판정): 점령하는 쪽이 바뀌는 마커와, 그 마커를 경합하는 유닛의 현재 인구수
  const flips = game.phase === 'control' ? resolveMarkers(game).filter((r) => r.after && r.after !== r.before) : []
  const flipTo = new Map(flips.map((r) => [r.n, r.after as Side]))
  const flipSupply = new Map(flips.flatMap((r) => r.contest.map((c) => [c.unit.uid, c.supply] as const)))
  const labelText = (u: Unit) => `${localize(u.card.name)} ${u.models.length}${supplyView ? t(` · 인구수 ${currentSupply(u)}`, ` · supply ${currentSupply(u)}`) : ''}${dimActivated && u.activated ? ' ✓' : ''}`
  // 이동·전개 미리 보기(또는 추천 유령)가 점령 범위(3″)에 드는 마커와, 지금은 들어 있지만 그 자리로 가면 벗어나는 마커 (사용자 2026-12-22)
  // 잰 모형이 옮겨 갈 자리: 놓은 유령 + 마우스를 올린 자리(모형일 때만, 나중이라 앞선다)
  const rulerGhosts: RulerGhost[] = rulerA && rulerB ? [...(preview?.models.length ? [{ unit: preview.unit, models: preview.models }] : []), ...(hover && hover.marker === undefined && !hover.long && !hover.token ? [{ unit: hover.unit, models: [hover.m] }] : [])] : []
  const reachIn = new Set<number>()
  const reachOut = new Set<number>()
  const reachGhosts = preview?.models.length ? [{ unit: preview.unit, models: preview.models }] : hover && hover.unit.uid === selected ? [{ unit: hover.unit, models: [hover.m] }] : (tipGhost?.units ?? [])
  for (const gh of reachGhosts) {
    const inNow = markersInReach(game, gh.unit, gh.models)
    for (const n of inNow) reachIn.add(n)
    if (gh.unit.onField) for (const n of markersInReach(game, gh.unit, gh.unit.models)) if (!inNow.includes(n)) reachOut.add(n)
  }
  const tallies = supplyView ? new Map(resolveMarkers(game).map((r) => [r.n, r.totals])) : null
  // 분할 정복: 4분면 선과 4분면별 인구수 (득점 1단계에서는 판정 뒤 점령으로)
  const quarters = isDivide(game) ? quarterTally(game, game.phase === 'control' ? { ...game.markerControl, ...Object.fromEntries(flipTo) } : game.markerControl) : null
  const quarterText = (i: number) => {
    const q = quarters![i]
    return `${q.total.A} : ${q.total.B}${q.lead ? t(` ${name(q.lead)} 우세`, ` ${name(q.lead)} leads`) : ''}`
  }
  const quarterSpot = (i: number) => ({ x: i % 2 ? w / 2 + 0.8 : w / 2 - 0.8, y: i < 2 ? 1 : h - 0.45, anchor: (i % 2 ? 'start' : 'end') as 'start' | 'end' })
  const labelSpots = placeUnitLabels(
    game.units
      .filter((u) => alive(u) && u.onField && u.models.length)
      .map((u) => ({
        uid: u.uid,
        cx: u.models.reduce((s, m) => s + m.x, 0) / u.models.length,
        top: Math.min(...u.models.map((m) => m.y)) - u.r,
        bottom: Math.max(...u.models.map((m) => m.y)) + u.r,
        below: u.side === 'A',
        width: Math.max(labelWidth(labelText(u)) + 0.4 + statusBadges(game, u).length * 1.1, boardHpWidth(u)),
        sub: boardHpHeight(u),
      })),
    [
      ...game.units.filter((u) => alive(u) && u.onField).flatMap((u) => u.models.map((m) => ({ x: m.x, y: m.y, r: u.r }))),
      ...(game.tokens ?? []).map((tk) => ({ x: tk.x, y: tk.y, r: 0.6 })),
    ],
    { w, h },
    [
      ...(quarters ? [0, 1, 2, 3].map((i) => {
        const p = quarterSpot(i)
        const lw = labelWidth(quarterText(i))
        return { x0: i % 2 ? p.x : p.x - lw, x1: i % 2 ? p.x + lw : p.x, y0: p.y - 0.9, y1: p.y + 0.3 }
      }) : []),
      ...game.config.markers.flatMap((mk) => [
      { x0: mk.x - MARKER_R, x1: mk.x + MARKER_R, y0: mk.y - MARKER_R - 1, y1: mk.y + MARKER_R + 1 },
      // 점령 표시 글씨 (점령 범위 아래쪽 안)
      { x0: mk.x - 2.2, x1: mk.x + 2.2, y0: mk.y + MARKER_R + CONTROL_RANGE - 1.1, y1: mk.y + MARKER_R + CONTROL_RANGE },
      ]),
    ],
  )

  return (
    <>
    <svg
      ref={svgRef}
      className={`sim-board ${flip ? 'is-flipped' : ''} ${ruler ? 'is-measuring' : ''} ${templates?.length && targetable.length ? 'is-aiming' : ''} ${rotateDrag ? 'is-turnable' : ''} ${dragMove ? 'is-draggable' : ''} sim-theme-${game.config.terrainTheme === ('marSara' as string) ? 'koprulu' : (game.config.terrainTheme ?? 'lostTemple')}`}
      viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      onPointerDownCapture={(e) => {
        if (!ruler) return
        touchRef.current = e.pointerType === 'touch'
        skipClick.current = false
        e.stopPropagation()
      }}
      onClickCapture={(e) => {
        if (ruler) return rulerTap(e)
        // 모형을 끌어 놓은 직후의 click은 유닛·판 어디에도 보내지 않는다 (놓기는 drop이 했다)
        if (skipMoveClick.current) {
          skipMoveClick.current = false
          e.stopPropagation()
        }
      }}
      onPointerMoveCapture={(e) => {
        if (!ruler) return
        e.stopPropagation()
        if (e.pointerType === 'touch' || !rulerA || rulerB) return
        const p = toBoard(e)
        const end = p ? pickEnd(game, p, rulerTol()) : null
        if (!end || !rulerHover || !sameEnd(end, rulerHover)) setRulerHover(end)
      }}
      onPointerDown={(e) => {
        touchRef.current = e.pointerType === 'touch'
        skipClick.current = false
        if (e.pointerType === 'touch') peekAt(e)
        skipMoveClick.current = false
        // 두 번째 손가락이면 (확대) 끌어 옮기기를 그만둔다
        if (moveDrag.current) return endMoveDrag()
        if (dragMove && e.isPrimary && e.button === 0) {
          const p = toBoard(e)
          const key = p ? dragMove.grab(p, pxToIn(e.pointerType === 'touch' ? 14 : 2)) : null
          if (key !== null) {
            moveDrag.current = { id: e.pointerId, key, sx: e.clientX, sy: e.clientY, on: false }
            return
          }
        }
        // 두 번째 손가락이면 (확대) 돌리기를 그만둔다
        if (drag.current) return endDrag()
        if (!rotateDrag || !e.isPrimary || e.button !== 0) return
        const p = toBoard(e)
        if (p) drag.current = { id: e.pointerId, at: p, sx: e.clientX, sy: e.clientY, on: false }
      }}
      onPointerUp={(e) => {
        if (e.pointerType === 'touch' && peek) setPeek(null)
        const md = moveDrag.current
        if (md && md.id === e.pointerId) {
          moveDrag.current = null
          if (!md.on) return
          skipMoveClick.current = true
          firstTap.current = null
          setTapMark(null)
          const p = toBoard(e)
          if (p) dragMove?.drop(p)
          else dragMove?.cancel()
          return
        }
        const d = drag.current
        if (!d || d.id !== e.pointerId) return
        endDrag()
        if (!d.on || !rotateDrag) return
        skipClick.current = true
        // 돌리기만 하고 놓지는 않는다. 터치는 누른 자리에 미리 보기를 남겨 한 번 더 누르면 거기 놓이고, 다른 곳을 누르면 그 방향 그대로 옮겨 본다
        if (e.pointerType === 'touch' && confirmTaps) {
          firstTap.current = d.at
          setTapMark(d.at)
          onHoverBoard?.(d.at)
        } else {
          firstTap.current = null
          setTapMark(null)
          if (e.pointerType !== 'touch') onHoverBoard?.(toBoard(e))
        }
      }}
      onPointerCancel={() => {
        endMoveDrag()
        endDrag()
        setPeek(null)
      }}
      onClick={(e) => {
        if (skipClick.current) {
          skipClick.current = false
          return
        }
        const p = toBoard(e)
        if (!p) return
        if (unitTips) {
          const tu = tipUnitAt(p, touchRef.current ? pxToIn(14) : 0)
          setTipAt(tu ? { uid: tu, x: e.clientX, y: e.clientY } : null)
          if (tu && tipsFirstTap && touchRef.current && tipAt?.uid !== tu) return
        }
        // 넓은 판정: 손가락 끝(약 14px) 안에 모형이 있으면 그 모형을 누른 것으로
        if (touchRef.current && snapTaps && onTapUnit) {
          const tol = pxToIn(14)
          let best: { u: Unit; m: Model; d: number } | null = null
          for (const u of game.units) {
            if (!u.onField || !alive(u)) continue
            for (const m of u.models) {
              const d = Math.hypot(m.x - p.x, m.y - p.y) - u.r
              if (d <= tol && (!best || d < best.d)) best = { u, m, d }
            }
          }
          if (best) return onTapUnit(best.u.uid, best.m.id, p.x, p.y, true)
        }
        tapBoard(p)
      }}
      // 손가락으로 끄는 것은 가리키기가 아니다 (터치는 두 번 탭으로 미리 보고 확정)
      onPointerMove={(e) => {
        peekAt(e)
        const md = moveDrag.current
        if (md && md.id === e.pointerId) {
          if (!md.on && Math.hypot(e.clientX - md.sx, e.clientY - md.sy) < 8) return
          const p = toBoard(e)
          if (!p) return
          if (!md.on) {
            md.on = true
            e.currentTarget.setPointerCapture(e.pointerId)
            setTipAt(null)
            dragMove?.start(md.key)
          }
          dragMove?.move(p)
          return
        }
        const d = drag.current
        if (d && d.id === e.pointerId && rotateDrag) {
          // 조금(10px) 움직여야 끌기로 본다 (그냥 누르기와 구분)
          if (!d.on && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 10) return
          const p = toBoard(e)
          if (!p) return
          if (!d.on) {
            d.on = true
            e.currentTarget.setPointerCapture(e.pointerId)
            onHoverBoard?.(d.at)
          }
          setDragLine({ a: d.at, b: p })
          rotateDrag.onTurn(Math.atan2(p.y - d.at.y, p.x - d.at.x))
          return
        }
        if (unitTips && e.pointerType !== 'touch') {
          const p = toBoard(e)
          const tu = p ? tipUnitAt(p, 0) : null
          setTipAt(tu ? { uid: tu, x: e.clientX, y: e.clientY } : null)
        }
        if (onHoverBoard && e.pointerType !== 'touch' && !(touchRef.current && confirmTaps)) onHoverBoard(toBoard(e))
      }}
      onPointerLeave={(e) => {
        if (rulerHover) setRulerHover(null)
        if (peek) setPeek(null)
        if (e.pointerType === 'touch') return
        setTipAt(null)
        onHoverBoard?.(null)
      }}
      role="img"
      aria-label={t('전장', 'Battlefield')}
    >
      <g ref={rootRef} className="sim-board-root" transform={flip ? `rotate(180 ${w / 2} ${h / 2})` : undefined}>
      <rect className="sim-field" x={0} y={0} width={w} height={h} />
      <TerrainGround w={w} h={h} id={artId} />
      {/* 도로 (코프룰루 폐허): 지형이 없는 넓은 길 */}
      {(game.config.roads ?? []).map((r, i) => (
        <polygon key={`road${i}`} className="sim-road" points={r.map((p) => `${p.x},${p.y}`).join(' ')} />
      ))}
      <g className="sim-grid">{grid}</g>
      <CreepLayer game={game} part="ground" />

      {highlight?.kind === 'deploy' && (
        <g>
          {(highlight.segs ?? entryEdges(game, highlight.side)).map((sg, i) => {
            const x0 = Math.min(sg.a.x, sg.b.x)
            const y0 = Math.min(sg.a.y, sg.b.y)
            const horiz = sg.n.y !== 0
            const rx = horiz ? x0 : sg.n.x > 0 ? 0 : w - highlight.depth
            const ry = horiz ? (sg.n.y > 0 ? 0 : h - highlight.depth) : y0
            return (
              <g key={i}>
                <rect className="sim-hl-area" x={rx} y={ry} width={horiz ? Math.abs(sg.b.x - sg.a.x) : highlight.depth} height={horiz ? highlight.depth : Math.abs(sg.b.y - sg.a.y)} />
                {i === 0 && (
                  <text className="sim-hl-text" x={rx + 0.3} y={ry + (horiz && sg.n.y < 0 ? -0.25 : (horiz ? highlight.depth : 0) + 0.7)}>
                    {highlight.label ?? t(`진입 경계에서 ${highlight.depth}″`, `${highlight.depth}″ from the entry edge`)}
                  </text>
                )}
              </g>
            )
          })}
        </g>
      )}
      {/* 놓을 수 없는 곳 (적 X″ 안): 전개 띠·소환 범위 위에 빨갛게 덮어, 밝은 곳 중 실제로 놓을 수 있는 곳만 남게 보인다 */}
      {keepOut && keepOut.units.length > 0 && (
        <g className="sim-keepout" pointerEvents="none" clipPath="url(#sim-keepout-clip)">
          <clipPath id="sim-keepout-clip">
            <rect x={0} y={0} width={w} height={h} />
          </clipPath>
          <g className="sim-keepout-fill">
            {keepOut.units.flatMap((u) => u.models.map((m) => <BaseShape key={`${u.uid}:${m.id}`} m={m} base={u.base} pad={keepOut.pad} />))}
          </g>
          <mask id="sim-keepout-m">
            <rect x={-PAD - keepOut.pad} y={-PAD - keepOut.pad} width={w + (PAD + keepOut.pad) * 2} height={h + (PAD + keepOut.pad) * 2} fill="white" />
            {keepOut.units.flatMap((u) => u.models.map((m) => <BaseShape key={`${u.uid}:${m.id}`} m={m} base={u.base} pad={keepOut.pad} fill="black" />))}
          </mask>
          <g mask="url(#sim-keepout-m)">
            {keepOut.units.flatMap((u) => u.models.map((m) => <BaseShape key={`${u.uid}:${m.id}`} className="sim-keepout-ring" m={m} base={u.base} pad={keepOut.pad} />))}
          </g>
          {(() => {
            // 이름은 금지 구역 덩어리마다 하나씩, 그 덩어리 맨 아래 가장자리 안쪽에 (유닛 이름·위쪽 글자와 겹치지 않게)
            const seen: { x: number; y: number }[] = []
            return keepOut.units.map((u) => {
              const bot = u.models.reduce((a, b) => (b.y > a.y ? b : a), u.models[0])
              if (!bot) return null
              const y = Math.min(h - 0.4, bot.y + Math.max(u.base.a, u.base.b) + keepOut.pad - 0.45)
              if (seen.some((q) => Math.hypot(q.x - bot.x, q.y - y) < keepOut.pad)) return null
              seen.push({ x: bot.x, y })
              return (
                <text key={u.uid} className="sim-keepout-label" x={Math.min(w - 3, Math.max(3, bot.x))} y={y} textAnchor="middle">
                  {keepOut.label}
                </text>
              )
            })
          })()}
        </g>
      )}
      {hazards && hazards.length > 0 && (
        <g className="sim-hazard" pointerEvents="none">
          {hazards.map(({ h, hit, toward }) => {
            const cls = `sim-hazard-zone${hit ? ' is-hit' : ''}`
            let shape: ReactNode = null
            let lx = 0
            let ly = 0
            if (h.token) {
              // 화염 벽: 토큰 타원을 사방 1″ 키운 타원
              const t = h.token
              const W = FIRE_WALL.l + h.range * 2
              const H = FIRE_WALL.w + h.range * 2
              shape = <LongToken className={cls} t={t} pad={h.range} />
              lx = Math.min(w - 2, Math.max(2, t.x))
              ly = t.y - Math.max(W, H) / 2 - 0.25
            } else if (h.source) {
              const u = h.source
              shape = (
                <g>
                  {u.models.map((m) => (
                    <BaseShape key={m.id} className={cls} m={m} base={u.base} pad={h.range} />
                  ))}
                </g>
              )
              const m = u.models[0]
              const d = toward ? Math.hypot(toward.x - m.x, toward.y - m.y) : 0
              const [ux, uy] = toward && d > 1e-6 ? [(toward.x - m.x) / d, (toward.y - m.y) / d] : [0, -1]
              const rr = Math.max(u.base.a, u.base.b) + h.range - 0.55
              lx = Math.min(w - 2, Math.max(2, m.x + ux * rr))
              ly = Math.min(game.config.board.h - 0.4, m.y + uy * rr + 0.2)
            }
            // 고스트 위 경고와 겹치는 이름은 뺀다 (걸린 범위는 경고가 같은 말을 한다)
            const crowded = !!hazardWarn && (hit || Math.hypot(lx - hazardWarn.x, ly - (hazardWarn.y - hazardWarn.r - 0.45)) < 2.2)
            return (
              <g key={h.key}>
                {shape}
                {!crowded && <text className={`sim-hazard-label${hit ? ' is-hit' : ''}`} x={lx} y={Math.max(0.7, ly)} textAnchor="middle">
                  {`${hit ? '⚠ ' : ''}${localize(h.name)} ${h.range}″`}
                </text>}
              </g>
            )
          })}
        </g>
      )}
      {blast && (
        <g className="sim-blast" pointerEvents="none">
          {blast.h.token ? (
            <LongToken className="sim-hazard-zone sim-blast-zone" t={blast.h.token} pad={blast.h.range} />
          ) : (
            blast.h.source?.models.map((m) => <BaseShape key={m.id} className="sim-hazard-zone sim-blast-zone" m={m} base={blast.h.source!.base} pad={blast.h.range} />)
          )}
          {blast.caught.map((u) => u.models.map((m) => <BaseShape key={`${u.uid}:${m.id}`} className="sim-blast-caught" m={m} base={u.base} pad={0.32} />))}
        </g>
      )}
      {threats && threats.length > 0 && <RangeRings list={threats} id="sim-threat" w={w} h={h} />}
      {unitRanges && unitRanges.length > 0 && <RangeRings list={unitRanges} id="sim-uranges" w={w} h={h} side={unitRanges[0].unit.side} />}
      {highlight?.kind === 'move' && (
        // 베이스 모양 그대로 키운 테두리 (타원형 베이스면 타원): 가장자리에서 radius − 베이스 긴 반지름만큼
        <BaseShape className="sim-hl-area sim-hl-ring" m={highlight.unit.models[0]} base={highlight.unit.base} pad={highlight.radius - Math.max(highlight.unit.base.a, highlight.unit.base.b)} />
      )}
      {highlight?.kind === 'spots' && highlight.pts.length > 0 && (
        <g pointerEvents="none">
          {highlight.pts.map((p, i) => (
            <circle key={i} className="sim-spot" cx={p.x} cy={p.y} r={highlight.r} />
          ))}
        </g>
      )}
      {highlight?.kind === 'cohesion' && (
        <g pointerEvents="none">
          {/* 대표 모형 베이스 가장자리에서 3″ (타원형이면 근사) */}
          <BaseShape className="sim-hl-area sim-hl-ring sim-coh-ring" m={highlight.lead} base={highlight.base} pad={highlight.dist} />
          <text className="sim-hl-text" x={highlight.lead.x} y={highlight.lead.y - Math.max(highlight.base.a, highlight.base.b) - highlight.dist - 0.2} textAnchor="middle">
            {highlight.label}
          </text>
        </g>
      )}
      {/* 사거리: 모형마다 그린 원을 합친 한 덩어리 (옅은 면 + 바깥 테두리만), 판 밖은 자른다 (UI/UX 평가 2026-12-18) */}
      {area && (
        <g className={`sim-range ${area.near ? 'sim-near' : ''}`} pointerEvents="none" clipPath="url(#sim-range-clip)">
          <clipPath id="sim-range-clip">
            <rect x={0} y={0} width={w} height={h} />
          </clipPath>
          <g className="sim-range-fill">
            {area.shapes.map((s, i) => (
              <BaseShape key={i} m={s.m} base={s.base} pad={area.pad} />
            ))}
          </g>
          <mask id="sim-range-m">
            <rect x={-PAD - area.pad} y={-PAD - area.pad} width={w + (PAD + area.pad) * 2} height={h + (PAD + area.pad) * 2} fill="white" />
            {area.shapes.map((s, i) => (
              <BaseShape key={i} m={s.m} base={s.base} pad={area.pad} fill="black" />
            ))}
          </mask>
          <g mask="url(#sim-range-m)">
            {area.shapes.map((s, i) => (
              <BaseShape key={i} className="sim-range-ring" m={s.m} base={s.base} pad={area.pad} />
            ))}
          </g>
          {area.label && area.top && (
            <text className="sim-hl-text" x={area.top.x} y={Math.max(0.8, area.top.y - 0.2)} textAnchor="middle">
              {area.label}
            </text>
          )}
        </g>
      )}

      <TerrainArt terrain={game.config.terrain ?? []} id={artId} flip={flip} label={terrainLabel} theme={theme} />
      <TerrainGone game={game} flip={flip} theme={theme} artId={artId} entering={entering} />
      <CreepLayer game={game} part="high" />
      {highlight?.kind === 'zone' && <PickZoneArea zone={highlight.zone} pad={highlight.pad} w={w} h={h} />}
      {highlight?.kind === 'terrain' &&
        (game.config.terrain ?? [])
          .filter((tr) => tr.id === highlight.id)
          .map((tr) => <polygon key="hl-terrain" className="sim-hl-terrain" points={tr.poly.map((p) => `${p.x},${p.y}`).join(' ')} />)}
      {/* 영향권 (전개 카드) */}
      {(game.config.zones ?? []).map((z, i) => (
        <polygon key={`z${i}`} className={`sim-zone sim-zone-${z.side}`} points={z.poly.map(([x, y]) => `${x},${y}`).join(' ')} />
      ))}
      {(['A', 'B'] as Side[]).flatMap((sd) =>
        entryEdges(game, sd).map((sg, i) => <line key={`${sd}${i}`} className={`sim-edge sim-edge-${sd}`} x1={sg.a.x} y1={sg.a.y} x2={sg.b.x} y2={sg.b.y} />),
      )}
      {!game.config.zones && (
        <>
          <text className="sim-edge-label sim-edge-label-B" x={w - 0.3} y={0.7} textAnchor="end">
            {t(`${name('B')} 진입 경계`, `${name('B')} entry edge`)}
          </text>
          <text className="sim-edge-label sim-edge-label-A" x={w - 0.3} y={h - 0.3} textAnchor="end">
            {t(`${name('A')} 진입 경계`, `${name('A')} entry edge`)}
          </text>
        </>
      )}

      {quarters && (
        <g className="sim-quarter-tally">
          {(game.phase === 'control' || game.phase === 'vp') &&
            quarters.map((q) => q.lead && <rect key={`qf${q.i}`} x={q.rect.x0} y={q.rect.y0} width={q.rect.x1 - q.rect.x0} height={q.rect.y1 - q.rect.y0} fill={`var(--sim-${q.lead})`} fillOpacity={0.07} />)}
          <line className="sim-quarter-line" x1={w / 2} y1={0} x2={w / 2} y2={h} />
          <line className="sim-quarter-line" x1={0} y1={h / 2} x2={w} y2={h / 2} />
          {quarters.map((q) => {
            const p = quarterSpot(q.i)
            return (
              <text key={`qt${q.i}`} className="sim-unit-label" x={p.x} y={p.y} textAnchor={p.anchor}>
                <tspan className="sim-unit-label-A">{q.total.A}</tspan>
                <tspan>{' : '}</tspan>
                <tspan className="sim-unit-label-B">{q.total.B}</tspan>
                {q.lead && <tspan className={`sim-unit-label-${q.lead}`}>{t(` ${name(q.lead)} 우세`, ` ${name(q.lead)} leads`)}</tspan>}
              </text>
            )
          })}
        </g>
      )}
      {game.config.markers.map((mk) => {
        const to = flipTo.get(mk.n)
        const ctrl = to ?? game.markerControl[mk.n]
        const color = ctrl ? `var(--sim-${ctrl})` : '#ca8a04'
        const live = markerLive(game, mk.n)
        const sab = game.mission?.sabotage?.[mk.n]
        const carrier = carrierOf(game, mk.n)
        return (
          <g key={mk.n} className={live ? undefined : 'sim-marker-off'}>
            <circle
              cx={mk.x}
              cy={mk.y}
              r={MARKER_R + CONTROL_RANGE}
              fill={showControl && ctrl ? `var(--sim-${ctrl}-bg)` : 'none'}
              stroke={color}
              strokeWidth={0.07}
              strokeDasharray={ctrl ? undefined : '0.3 0.2'}
            />
            {/* 이번 판정에서 점령하는 쪽이 바뀌는 마커: 새 주인 색으로 두껍게 깜빡인다 */}
            {to && <circle className={`sim-marker-flip sim-marker-flip-${to}`} cx={mk.x} cy={mk.y} r={MARKER_R + CONTROL_RANGE} />}
            {/* 이동 미리 보기: 이 자리면 점령 범위 안 (초록 굵은 고리) / 지금 범위에서 벗어남 (회색 점선) */}
            {reachIn.has(mk.n) && <circle className="sim-marker-reach" cx={mk.x} cy={mk.y} r={MARKER_R + CONTROL_RANGE} />}
            {reachOut.has(mk.n) && <circle className="sim-marker-leave" cx={mk.x} cy={mk.y} r={MARKER_R + CONTROL_RANGE} />}
            {/* 마커 친화도 (9.2.1): 1·3 적색, 2·4 청색, 5 중립 */}
            <circle className={`sim-marker sim-marker-${markerColor(mk.n)}`} cx={mk.x} cy={mk.y} r={MARKER_R} strokeWidth={0.1} />
            <text className={`sim-marker-label sim-marker-label-${markerColor(mk.n)}`} x={mk.x} y={mk.y + 0.2} textAnchor="middle">
              {mk.n}
            </text>
            {sab !== undefined && (
              <text className="sim-unit-label sim-marker-note" x={mk.x} y={mk.y - MARKER_R - 0.25} textAnchor="middle">
                {t(`파괴 공작 ${sab}`, `Sabotage ${sab}`)}
              </text>
            )}
            {!live && (
              <text className="sim-unit-label sim-marker-note" x={mk.x} y={mk.y + MARKER_R + 0.7} textAnchor="middle">
                {carrier ? `${localize(carrier.card.name)} ${t("운반 중", "carrying")}` : t('비활성', 'Inactive')}
              </text>
            )}
            {/* 튜토리얼: 3″ 안 양쪽 인구수 합 (점령 판정 8.9.1) */}
            {tallies?.get(mk.n) && (
              <text className="sim-unit-label sim-marker-tally" x={mk.x + MARKER_R + CONTROL_RANGE + 0.3} y={mk.y + 0.3} textAnchor="start">
                <tspan className="sim-unit-label-A">{`${name('A')} ${tallies.get(mk.n)!.A}`}</tspan>
                <tspan>{' : '}</tspan>
                <tspan className="sim-unit-label-B">{`${name('B')} ${tallies.get(mk.n)!.B}`}</tspan>
              </text>
            )}
            {ctrl && (
              <text className={`sim-unit-label sim-control-label sim-unit-label-${ctrl}`} x={mk.x} y={mk.y + MARKER_R + CONTROL_RANGE - 0.25} textAnchor="middle">
                {to ? t(`${name(ctrl)} 새로 점령`, `${name(ctrl)} takes control`) : t(`${name(ctrl)} 점령`, `${name(ctrl)} controls`)}
              </text>
            )}
          </g>
        )
      })}

      {recent && <RecentTrail game={game} recent={recent} />}

      {game.units.map((u0) => {
        if (!alive(u0)) return null
        // 예비 병력은 줄인 베이스로 그린다
        const u = u0.onField ? u0 : { ...u0, base: trayBase(u0.base), r: Math.max(trayBase(u0.base).a, trayBase(u0.base).b) }
        const models = unitModels(u0)
        if (!models.length) return null
        const isSel = selected === u.uid
        const canTarget = targetable.includes(u.uid)
        const cx = models.reduce((s, m) => s + m.x, 0) / models.length
        const below = u.side === 'A'
        const ly = below ? Math.max(...models.map((m) => m.y)) + u.r + 0.75 : Math.min(...models.map((m) => m.y)) - u.r - 0.3
        // 이미 새 자리에 놓은 모형만 흐리게: 남은 모형은 원래 자리(또는 예비 병력 칸)에 그대로 보인다
        const moved = (m: Model) => (preview?.unit.uid === u.uid && preview.models.some((p) => p.id === m.id)) || (hover?.unit.uid === u.uid && hover.m.id === m.id)
        return (
          <g
            key={u.uid}
            // 예비 병력은 판 밖에 숨겨 두고, 전개되면 거기서 미끄러져 들어온다 (판이 넓게 그려져도 보이지 않게)
            opacity={u0.onField ? undefined : 0}
            pointerEvents={u0.onField ? undefined : 'none'}
            className={`sim-unit ${isSel ? 'is-selected' : ''} ${canTarget ? 'is-targetable' : ''}`}
            onPointerEnter={onHoverUnit && u0.onField ? (e) => e.pointerType === 'mouse' && onHoverUnit(u.uid) : undefined}
            onPointerLeave={onHoverUnit && u0.onField ? (e) => e.pointerType === 'mouse' && onHoverUnit(null) : undefined}
            onClick={(e) => {
              if (!onTapUnit || skipClick.current) return
              // 터치로 자리를 놓는 중이면 모형 위를 눌러도 판을 누른 것처럼 (두 번 탭 확정)
              if (touchRef.current && confirmTaps) return
              e.stopPropagation()
              if (unitTips) setTipAt(unitTips[u.uid] ? { uid: u.uid, x: e.clientX, y: e.clientY } : null)
              if (tipsFirstTap && touchRef.current && unitTips?.[u.uid] && tipAt?.uid !== u.uid) return
              const p = toBoard(e)
              const hit = p && u.onField ? u.models.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? b : a)) : undefined
              onTapUnit(u.uid, hit?.id, p?.x, p?.y, touchRef.current)
            }}
          >
            <RevealedTitle game={game} u={u} />
            {(isSel || canTarget) && models.filter((m) => !unseen?.[u.uid]?.includes(m.id) && !idle?.[u.uid]?.includes(m.id)).map((m) => <BaseShape key={`s${m.id}`} className={isSel ? 'sim-sel-ring' : 'sim-target-ring'} m={m} base={u.base} pad={0.22} />)}
            {!isSel && !canTarget && inspected === u.uid && u0.onField && models.map((m) => <BaseShape key={`i${m.id}`} className="sim-inspect-ring" m={m} base={u.base} pad={0.22} />)}
            {models.map((m, mi) => (
              <Moving
                key={m.id}
                x={m.x}
                y={m.y}
                path={u.onField ? (a, b) => (a.x < 0 || a.x > w ? [a, b] : moveRoute(game, u, a, b)) : undefined}
                // 예비 병력 칸(판 밖)에서 올라오면 진입 지점에서 나온다. 길을 모르면 제자리에서 나타난다
                enter={u.onField ? (a) => (a.x < 0 || a.x > w ? (entering?.(u0, m) ?? [{ x: m.x, y: m.y }]) : null) : undefined}
                delay={mi * ENTER_GAP}
              >
                {/* 고스트로 옮겨 보는 모형은 손에 들고 있는 셈이라 원래 자리에서 사라진다 */}
                <g opacity={moved(m) ? 0 : undefined}>
                  <ModelGlyph unit={u} m={m} peek={peek === `${u.uid}:${m.id}`} dim={idle?.[u.uid]?.includes(m.id) ? true : targeting ? (!canTarget && !isSel) || !!unseen?.[u.uid]?.includes(m.id) : (dimActivated && u.activated) || (loose?.uid === u.uid && loose.ids.includes(m.id))} />
                </g>
              </Moving>
            ))}
            {lead?.uid === u.uid &&
              models
                .filter((m) => m.id === lead.id)
                .map((m) => <BaseShape key={`l${m.id}`} className="sim-lead-ring" m={m} base={u.base} pad={0.35} />)}
            {u.onField ? (
              <>
                {(() => {
                  const text = labelText(u)
                  const extra = statusBadges(game, u).length * 1.1
                  const spot = labelSpots.get(u.uid) ?? { x: cx, y: ly }
                  // 피해 주사위·상태 아이콘까지 한 덩어리로 가운데 맞춤
                  const tx = spot.x - extra / 2
                  const right = tx + labelWidth(text) / 2 + 0.2
                  return (
                    <>
                      <text className={`sim-unit-label sim-unit-label-${u.side}`} x={tx} y={spot.y} textAnchor="middle">
                        {text}
                      </text>
                      {/* 입은 피해: 이름 아래에 첫 모형의 체력 칸 게이지 (사용자 2026-12-27, 예전 빨간 피해 주사위 대신) */}
                      <BoardHpBar unit={u} cx={tx} y={spot.y} />
                      <StatusIcons x={right} y={spot.y} badges={statusBadges(game, u)} />
                      {flipSupply.has(u.uid) && (() => {
                        // 점령이 바뀌는 마커를 경합하는 유닛: 머리 위(이름표가 위에 있으면 그 위)에 현재 인구수
                        const top = Math.min(...models.map((m) => m.y)) - u.r
                        const y = Math.min(top - 0.35, spot.y < top ? spot.y - 0.95 : Infinity)
                        // 로스터와 같은 파란 네모를 인구수만큼 (0이면 ✕)
                        const n = flipSupply.get(u.uid) ?? 0
                        const sq = 0.55
                        const gap = 0.18
                        const pw = n ? n * sq + (n - 1) * gap : sq
                        const x0 = cx - pw / 2
                        return (
                          <g className="sim-supply-tag" pointerEvents="none">
                            <title>{t(`현재 인구수 ${n}`, `Current supply ${n}`)}</title>
                            <rect className="sim-supply-tag-bg" x={x0 - 0.15} y={y - sq - 0.15} width={pw + 0.3} height={sq + 0.3} rx={0.2} />
                            {n ? (
                              Array.from({ length: n }, (_, i) => <rect key={i} className="sim-supply-tag-sq" x={x0 + i * (sq + gap)} y={y - sq} width={sq} height={sq} rx={0.1} />)
                            ) : (
                              <text className="sim-supply-none" x={cx} y={y - 0.08} textAnchor="middle">✕</text>
                            )}
                          </g>
                        )
                      })()}
                    </>
                  )
                })()}
              </>
            ) : (
              <text className={`sim-unit-label sim-unit-label-${u.side}`} x={models[models.length - 1].x + u.r + 0.3} y={models[0].y + 0.25}>
                {localize(u.card.name)} {u.models.length}
              </text>
            )}
          </g>
        )
      })}

      {(game.tokens ?? []).map((tk, i) => (
        <g key={`tk${i}`} className={`sim-token sim-token-${tk.side} sim-token-${tk.kind}`}>
          {tk.kind === 'darkSwarm' && <circle className="sim-token-area" cx={tk.x} cy={tk.y} r={4 + 0.6} />}
          {tk.kind === 'scan' && <circle className="sim-token-area" cx={tk.x} cy={tk.y} r={6} />}
          {tk.kind === 'psionicStorm' && <circle className="sim-token-area" cx={tk.x} cy={tk.y} r={2.5} />}
          {tk.kind === 'voidPrison' && <circle className="sim-token-area" cx={tk.x} cy={tk.y} r={2 + 0.6} />}
          {tk.kind === 'corrosiveBile' && <circle className="sim-token-area" cx={tk.x} cy={tk.y} r={(tk.aoe ?? 1) + 0.6} />}
          {tk.kind === 'fireWall' || (tk.kind === 'forceField' && tk.wall) ? (
            // 화염 벽·역장 방벽: 40×100mm 타원
            <LongToken className="sim-token-long" t={tk} />
          ) : (
            <circle cx={tk.x} cy={tk.y} r={0.6} />
          )}
          <text x={tk.x} y={tk.y + 0.25} textAnchor="middle">
            {TOKEN_ICON[tk.kind]}
          </text>
        </g>
      ))}
      {templates?.map((tp, i) =>
        tp.kind === 'BT' ? (
          <circle key={`tp${i}`} className="sim-template" cx={tp.x} cy={tp.y} r={BT_RADIUS} />
        ) : (
          <polygon
            key={`tp${i}`}
            className="sim-template"
            points={(() => {
              const d = tp.dir ?? 0
              const c = Math.cos(d)
              const sn = Math.sin(d)
              return ftOutline()
                .map((p) => [tp.x + p.x * c - p.y * sn, tp.y + p.x * sn + p.y * c].join(','))                .join(' ')
            })()}
          />
        ),
      )}
      {/* 템플릿에 덮인 모형: 대상 유닛은 굵은 고리(주사위 수에 듦), 다른 유닛은 점선 고리(전이로 따로) */}
      {templates?.length
        ? game.units
            .filter((u) => u.onField && alive(u))
            .flatMap((u) =>
              u.models
                .filter((m) => templates.some((tp) => covers(tp, u, m) && affected(game, tp, u, m)))
                .map((m) => (
                  <BaseShape key={`tc${u.uid}-${m.id}`} className={`sim-template-hit${u.uid === attackLine?.to ? '' : ' spill'}`} m={m} base={u.base} pad={0.15} />
                )),
            )
        : null}
      {/* 상대 공격 직전: 공격자·방어자 둘레만 남기고 판을 어둡게 (화살표·둘레·이름표는 이 위에) */}
      {spotlight &&
        (() => {
          const us = spotlight.tags.map((tg) => game.units.find((u) => u.uid === tg.uid)).filter((u): u is Unit => !!u && u.models.length > 0)
          if (!us.length) return null
          return (
            <g pointerEvents="none">
              <defs>
                <mask id="sim-spot-mask">
                  <rect x={-w} y={-h} width={w * 3} height={h * 3} fill="white" />
                  {us.flatMap((u) => u.models.map((m) => <circle key={`${u.uid}-${m.id}`} cx={m.x} cy={m.y} r={u.r + 1.1} fill="black" />))}
                </mask>
              </defs>
              <rect className="sim-spot-dim" x={-w} y={-h} width={w * 3} height={h * 3} mask="url(#sim-spot-mask)" />
            </g>
          )
        })()}
      {attackLine &&
        (() => {
          const a = game.units.find((u) => u.uid === attackLine.from)
          const b = game.units.find((u) => u.uid === attackLine.to)
          if (!a || !b || !a.models.length || !b.models.length) return null
          // 가장 가까운 두 모형 사이
          let best = { m: a.models[0], n: b.models[0], d: Infinity }
          for (const m of a.models) for (const n of b.models) {
            const d = Math.hypot(m.x - n.x, m.y - n.y)
            if (d < best.d) best = { m, n, d }
          }
          const L = best.d || 1
          const ux = (best.n.x - best.m.x) / L
          const uy = (best.n.y - best.m.y) / L
          const sx = best.m.x + ux * a.r
          const sy = best.m.y + uy * a.r
          const ex = best.n.x - ux * (b.r + 0.15)
          const ey = best.n.y - uy * (b.r + 0.15)
          const head = 0.7
          return (
            <g className={`sim-attack-line sim-attack-${a.side}${attackLine.support ? ' is-support' : ''}`} pointerEvents="none">
              {a.models.map((m) => <circle key={`a${m.id}`} className="sim-attack-from" cx={m.x} cy={m.y} r={a.r + 0.25} />)}
              {b.models.map((m) => <circle key={`b${m.id}`} className="sim-attack-to" cx={m.x} cy={m.y} r={b.r + 0.25} />)}
              {L > a.r + b.r + 0.4 && (
                <>
                  <line x1={sx} y1={sy} x2={ex} y2={ey} />
                  <polygon points={`${ex},${ey} ${ex - ux * head - uy * head * 0.55},${ey - uy * head + ux * head * 0.55} ${ex - ux * head + uy * head * 0.55},${ey - uy * head - ux * head * 0.55}`} />
                </>
              )}
            </g>
          )
        })()}
      {chargeTags &&
        (() => {
          const a = game.units.find((u) => u.uid === chargeTags.from)
          if (!a || !a.models.length) return null
          return chargeTags.tags.map((tg) => {
            const b = game.units.find((u) => u.uid === tg.uid)
            if (!b || !b.models.length) return null
            // 대표 모형이 실제로 가는 길 (지형·모형을 돌아가는 우회로). 없으면 가장 가까운 두 모형 사이 직선
            let pts = tg.route && tg.route.length > 1 ? tg.route : null
            if (!pts) {
              let best = { m: a.models[0], n: b.models[0], d: Infinity }
              for (const m of a.models) for (const n of b.models) {
                const d = Math.hypot(m.x - n.x, m.y - n.y)
                if (d < best.d) best = { m, n, d }
              }
              pts = [best.m, best.n]
            }
            const end = pts[pts.length - 1]
            // 길이 기준으로 길 위 한 점 (표 자리)
            const segs = pts.slice(1).map((q, i) => Math.hypot(q.x - pts![i].x, q.y - pts![i].y))
            const total = segs.reduce((s2, d) => s2 + d, 0)
            const along = (f: number) => {
              let left = total * f
              for (let i = 0; i < segs.length; i++) {
                if (left <= segs[i] || i === segs.length - 1) {
                  const k = segs[i] ? Math.min(1, left / segs[i]) : 0
                  return { x: pts![i].x + (pts![i + 1].x - pts![i].x) * k, y: pts![i].y + (pts![i + 1].y - pts![i].y) * k }
                }
                left -= segs[i]
              }
              return end
            }
            const wd = labelWidth(tg.text) * 0.9 + 0.5
            const ht = 1.05
            const mid = along(0.6)
            const cx = Math.min(Math.max(mid.x, wd / 2 + 0.1), w - wd / 2 - 0.1)
            const cy = Math.min(Math.max(mid.y, ht / 2 + 0.1), h - ht / 2 - 0.1)
            return (
              <g key={`ct${tg.uid}`} className={`sim-charge-tag is-${tg.tone}`} pointerEvents="none">
                <polyline points={pts.map((q) => `${q.x},${q.y}`).join(' ')} />
                {/* 끝 자리: 대표 모형이 닿는 곳 */}
                {tg.route && tg.route.length > 1 && <BaseShape className="sim-charge-end" m={{ ...a.models[0], x: end.x, y: end.y, rot: tg.endRot ?? a.models[0].rot }} base={a.base} />}
                <rect x={cx - wd / 2} y={cy - ht / 2} width={wd} height={ht} rx={0.3} />
                <text x={cx} y={cy + 0.27} textAnchor="middle">
                  {tg.text}
                </text>
              </g>
            )
          })
        })()}
      {preview &&
        preview.models.map((m, i) => (
          <Arriving key={`p${preview.unit.uid}${m.id}`} x={m.x} y={m.y} enter={previewEntry?.(m, preview.models[0])} delay={ghostDelay(m.id)}>
            <g opacity={preview.lifted === m.id ? 0.3 : undefined}>
              <ModelGlyph unit={preview.unit} m={m} ghost ok={preview.ok} lead={i === 0} />
            </g>
          </Arriving>
        ))}
      {tipGhost && (
        <g className="sim-tip-ghost" pointerEvents="none">
          {tipGhost.tokens.map((tk, i) => (
            <g key={`tgk${i}`} className={`sim-token sim-token-${tk.side} sim-token-${tk.kind} sim-tip-ghost-token`}>
              {tk.kind === 'fireWall' || (tk.kind === 'forceField' && tk.wall) ? <LongToken className="sim-token-long" t={tk} /> : <circle cx={tk.x} cy={tk.y} r={0.6} />}
              <text x={tk.x} y={tk.y + 0.25} textAnchor="middle">
                {TOKEN_ICON[tk.kind]}
              </text>
            </g>
          ))}
          {tipGhost.units.map(({ unit, models }) => models.map((m, i) => <ModelGlyph key={`tgu${unit.uid}${m.id}`} unit={unit} m={m} ghost ok lead={i === 0} />))}
          {(() => {
            const first = tipGhost.units[0]
            const at = first ? { x: first.models[0].x, y: first.models[0].y - first.unit.r } : tipGhost.tokens[0] ? { x: tipGhost.tokens[0].x, y: tipGhost.tokens[0].y - (tipGhost.tokens[0].kind === 'fireWall' || tipGhost.tokens[0].wall ? longReach(tipGhost.tokens[0].rot ?? 0) : 0.6) } : null
            return at ? (
              <text className="sim-hover-label sim-tip-ghost-label" x={at.x} y={at.y - 0.35} textAnchor="middle">
                {tipGhost.label}
              </text>
            ) : null
          })()}
        </g>
      )}
      {hover && (
        <g className={`sim-hover ${hover.ok ? 'is-ok' : 'is-bad'}`} pointerEvents="none">
          {hover.path && hover.path.length > 1 && <polyline className="sim-hover-path" points={hover.path.map((p) => `${p.x},${p.y}`).join(' ')} />}
          {hover.marker !== undefined ? (
            <>
              <circle className="sim-hover-marker-zone" cx={hover.m.x} cy={hover.m.y} r={MARKER_R + CONTROL_RANGE} />
              <circle className={`sim-marker sim-marker-${markerColor(hover.marker)} sim-hover-marker`} cx={hover.m.x} cy={hover.m.y} r={MARKER_R} strokeWidth={0.1} />
              <text className={`sim-marker-label sim-marker-label-${markerColor(hover.marker)}`} x={hover.m.x} y={hover.m.y + 0.2} textAnchor="middle">
                {hover.marker}
              </text>
            </>
          ) : hover.long ? (
            <LongToken className="sim-hover-long" t={{ x: hover.m.x, y: hover.m.y, rot: hover.long.rot }} />
          ) : hover.token ? (
            <g className={`sim-token sim-token-${hover.token.side} sim-token-${hover.token.kind} sim-tip-ghost-token`}>
              <circle cx={hover.m.x} cy={hover.m.y} r={hover.unit.r} />
              <text x={hover.m.x} y={hover.m.y + 0.25} textAnchor="middle">
                {TOKEN_ICON[hover.token.kind]}
              </text>
            </g>
          ) : (
            <ModelGlyph unit={hover.unit} m={hover.m} ghost ok={hover.ok} />
          )}
          {hover.label && (
            <text className="sim-hover-label" x={hover.m.x} y={hover.m.y - (hover.marker !== undefined ? MARKER_R + CONTROL_RANGE : hover.long ? longReach(hover.long.rot) : hover.unit.r) - 0.35} textAnchor="middle">
              {hover.label}
            </text>
          )}
        </g>
      )}
      {hazardWarn && (
        <text className="sim-hazard-warn" x={Math.min(w - 4, Math.max(4, hazardWarn.x))} y={Math.max(0.8, hazardWarn.y - hazardWarn.r - 0.45)} textAnchor="middle" pointerEvents="none">
          {hazardWarn.text}
        </text>
      )}
      {preview?.bad && <ModelGlyph key="bad" unit={preview.unit} m={preview.bad} ghost ok={false} />}
      {/* 누른 채 끄는 중: 놓을 자리에서 끄는 쪽으로 (모형이 볼 방향) */}
      {dragLine && (
        <g className="sim-turn-line" pointerEvents="none">
          <line x1={dragLine.a.x} y1={dragLine.a.y} x2={dragLine.b.x} y2={dragLine.b.y} />
          <circle cx={dragLine.b.x} cy={dragLine.b.y} r={0.3} />
        </g>
      )}
      </g>
      {tapMark && (() => {
        // 화면 쪽 좌표 (뒤집힌 판이면 돌린 자리)로 그려 글씨가 늘 탭한 자리 위에 바로 선다
        const sx = flip ? w - tapMark.x : tapMark.x
        const sy = flip ? h - tapMark.y : tapMark.y
        return (
          <g className="sim-tap-mark" pointerEvents="none">
            <circle cx={sx} cy={sy} r={pxToIn(14)} />
            <text x={Math.min(Math.max(sx, view.x + pxToIn(75)), view.x + view.w - pxToIn(75))} y={sy - pxToIn(20)} fontSize={pxToIn(12)} textAnchor="middle">
              {t('한 번 더 누르면 놓여요', 'Tap again to place')}
            </text>
          </g>
        )
      })()}
      {spotlight &&
        (() => {
          const us = spotlight.tags.map((tg) => ({ tg, u: game.units.find((u) => u.uid === tg.uid) })).filter((x): x is { tg: SpotTag; u: Unit } => !!x.u && x.u.models.length > 0)
          if (!us.length) return null
          // 화면 쪽 좌표 (뒤집힌 판이면 돌린 자리): 글씨가 늘 바로 선다
          const sp = (m: Pt) => (flip ? { x: w - m.x, y: h - m.y } : { x: m.x, y: m.y })
          const fs = pxToIn(13)
          const tag = (u: Unit, text: string, cls: string) => {
            const pts = u.models.map(sp)
            // 이름표(보통 위)를 가리지 않게 아래에 단다
            const low = pts.reduce((p, q) => (q.y > p.y ? q : p))
            const cx = pts.reduce((n, q) => n + q.x, 0) / pts.length
            const wd = labelWidth(text) * (fs / 0.8) + fs
            const ht = fs * 1.5
            const x = Math.min(Math.max(cx, view.x + wd / 2 + fs * 0.3), view.x + view.w - wd / 2 - fs * 0.3)
            const y = Math.min(low.y + u.r + fs * 0.5, view.y + view.h - ht - fs * 0.3)
            return (
              <g key={u.uid} className={`sim-spot-tag ${cls}`}>
                <rect x={x - wd / 2} y={y} width={wd} height={ht} rx={ht / 2} />
                <text x={x} y={y + ht / 2 + fs * 0.36} fontSize={fs} textAnchor="middle">
                  {text}
                </text>
              </g>
            )
          }
          return (
            <g className="sim-spotlight" pointerEvents="none">
              {us.map(({ tg, u }) => tag(u, tg.text, tg.cls === 'side' ? `sim-spot-tag-${u.side}` : tg.cls))}
            </g>
          )
        })()}
      {infoTips && !spotlight &&
        (() => {
          const sp = (m: Pt) => (flip ? { x: w - m.x, y: h - m.y } : { x: m.x, y: m.y })
          const fs = pxToIn(11.5)
          const ls = fs * 0.82
          return (
            <g className="sim-info-tags" pointerEvents="none">
              {/* 대상 고르기 중에는 가리킨(누른) 대상 하나에만 (사용자 2026-12-24: 모든 대상에 붙으면 지저분) */}
              {infoTips.filter((tg) => !infoTipUids || tg.uid === tipAt?.uid).map((tg) => {
                const u = game.units.find((x) => x.uid === tg.uid)
                if (!u || !u.models.length) return null
                const pts = u.models.map(sp)
                // 이름표(보통 위)를 가리지 않게 아래에 단다
                const low = pts.reduce((p, q) => (q.y > p.y ? q : p))
                const cx = pts.reduce((n, q) => n + q.x, 0) / pts.length
                const wd = labelWidth(tg.text) * (fs / 0.8) + (tg.label ? labelWidth(tg.label) * (ls / 0.8) + ls * 0.4 : 0) + fs
                const ht = fs * 1.5
                const x = Math.min(Math.max(cx, view.x + wd / 2 + fs * 0.3), view.x + view.w - wd / 2 - fs * 0.3)
                const y = Math.min(low.y + u.r + fs * 0.4, view.y + view.h - ht - fs * 0.3)
                return (
                  <g key={u.uid} className="sim-spot-tag sim-info-tag">
                    <rect x={x - wd / 2} y={y} width={wd} height={ht} rx={ht / 2} />
                    <text x={x} y={y + ht / 2 + fs * 0.36} fontSize={fs} textAnchor="middle">
                      {tg.label && <tspan className="sim-info-tag-label" fontSize={ls}>{tg.label} </tspan>}
                      {tg.text}
                    </text>
                  </g>
                )
              })}
            </g>
          )
        })()}
      {(ruler || rulerPinned) && <RulerLayer game={game} a={rulerA} b={rulerB ?? rulerHover} ghosts={rulerGhosts} flip={flip} fs={pxToIn(13)} view={view} />}
    </svg>
    {!onTip && tipAt && unitTips?.[tipAt.uid] &&
      createPortal(
        <div
          className={`sim-unit-tip ${tipAt.y < 90 ? 'is-below' : ''} ${infoTipUids?.includes(tipAt.uid) || infoTips?.some((x) => x.uid === tipAt.uid) ? 'is-info' : ''}`}
          role="tooltip"
          style={{ left: Math.min(Math.max(tipAt.x, 130), window.innerWidth - 130), top: tipAt.y }}
        >
          {unitTips[tipAt.uid]}
          {tipsFirstTap && touchRef.current && targetable.includes(tipAt.uid) && <div className="sim-unit-tip-next">{t('한 번 더 누르면 확정해요', 'Tap again to confirm')}</div>}
        </div>,
        document.body,
      )}
    {(zoom || focusView) && (
      <button type="button" className="sim-zoom-reset" onClick={() => userZoom(null, false)} aria-label={t('판 전체 보기', 'Show whole board')}>
        {t('전체 보기', 'Fit')} ×{(full.w / target.w).toFixed(1)}
      </button>
    )}
    <RulerBar game={game} on={ruler} a={rulerA} b={rulerB ?? rulerHover} ghosts={rulerGhosts} onToggle={toggleRuler} />
    </>
  )
}
