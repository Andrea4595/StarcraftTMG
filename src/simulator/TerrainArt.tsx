import { memo, useId, type ReactNode } from 'react'
import { accessSpan, crackLines, edgeDist, pointInPoly, type Pt, type Terrain } from '../engine'

/*
 * 지형 그림 (사용자 2026-12-20 "지도가 밋밋하다"): 규칙에 쓰는 발자국(poly)은 그대로 두고 겉모양만 꾸민다.
 * - 그림자: 높이(크기)만큼 오른쪽 아래로 드리운다. 판을 뒤집어 보면(flip) 화면 기준으로 같은 쪽에 드리우게 방향도 뒤집는다
 * - 모서리 명암: 빛이 왼쪽 위에서 온다고 보고 그쪽 모서리는 밝게, 반대쪽은 어둡게
 * - 재질: 건물 금속 지붕, 벽 콘크리트, 바리케이드 경고 줄무늬, 바위 각진 면, 잔해 자갈
 * - 위에서 본 모양 (사용자 2026-12-20): 크기 2 상자 = 컨테이너, 크기 1 상자 = 나무 상자 더미 / 둥근 연료 탱크,
 *   폐허 = 지붕 없는 건물(바닥·무너진 벽·돌무더기), 부쉬 = X자 발자국을 덮는 덤불
 * - 바닥 질감: 테마마다 땅 무늬 (TerrainGround)
 * 꾸밈은 모두 pointer-events 없음. 몸통 polygon과 크기 1 점선 테두리(앱 관례)는 그대로다.
 */

const pts = (ps: Pt[]) => ps.map((p) => `${p.x},${p.y}`).join(' ')
const d = (ps: Pt[]) => `M${ps.map((p) => `${p.x},${p.y}`).join('L')}Z`

const area2 = (ps: Pt[]) =>
  ps.reduce((s, p, i) => {
    const q = ps[(i + 1) % ps.length]
    return s + p.x * q.y - q.x * p.y
  }, 0)
const centroid = (ps: Pt[]): Pt => ({
  x: ps.reduce((n, p) => n + p.x, 0) / ps.length,
  y: ps.reduce((n, p) => n + p.y, 0) / ps.length,
})

/** 보이는 높이 (인치, 그림자 길이에만 쓴다) */
function heightOf(t: Terrain): number {
  if (t.look === 'debris' || t.look === 'rubble') return 0.25
  if (t.look === 'cracked') return 0.6
  if (t.look === 'trees') return 1.0
  switch (t.kind) {
    case 'building':
      return t.top ? 0.6 + 0.2 * t.size : 0.9
    case 'wall':
      return 0.7
    case 'ruin':
      return 0.6
    case 'rock':
      return t.size >= 3 ? 1.2 : t.size >= 2 ? 0.75 : 0.3
    case 'crates':
      return t.size >= 2 ? 0.6 : 0.35
    case 'barricade':
      return 0.3
    case 'grass':
      return 0.18
    default:
      return 0.4
  }
}

/** 재질 무늬 id 꼬리 (TerrainDefs의 pattern) */
function materialOf(t: Terrain, temple = false): string | null {
  if (t.look === 'cracked' || t.look === 'debris' || t.look === 'sector') return 'concrete'
  if (t.look === 'grate' || t.look === 'fans' || t.look === 'pylon' || t.look === 'obelisk' || t.look === 'crater') return null
  if (t.look === 'rubble' || t.look === 'trees') return null
  switch (t.kind) {
    case 'building':
      // 신전 고지대: 사암 벽돌 (공식 로스트 템플 경사로, 사용자 2026-12-21)
      return temple ? 'bricks' : 'metal'
    case 'wall':
      return 'concrete'
    case 'ruin':
    case 'crates':
      return null
    case 'barricade':
      // 신전 테마는 공사장 빗금 대신 돌 난간 (사용자 2026-12-21: 로템에 노랑·검정 빗금이 어색하다)
      return temple ? null : 'hazard'
    case 'grass':
      return 'leaves'
    default:
      return null
  }
}

/** 빛이 오는 쪽 (화면 기준 왼쪽 위) */
const LIGHT = { x: -0.6, y: -0.8 }
/** 그림자 방향 (빛 반대, 약간 아래로) */
const SHADOW = { x: 0.32, y: 0.5 }

function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
}

/** 발자국을 그림자 방향으로 끌어 늘인 모양: 옮긴 다각형 + 모서리마다 잇는 사각형 */
function Shadow({ t, sx, sy }: { t: Terrain; sx: number; sy: number }) {
  const k = heightOf(t)
  const dx = sx * k
  const dy = sy * k
  const moved = t.poly.map((p) => ({ x: p.x + dx, y: p.y + dy }))
  return (
    <g className={t.kind === 'grass' && !t.look ? 'is-soft' : undefined}>
      <path d={d(moved)} />
      {t.poly.map((a, i) => {
        const b = t.poly[(i + 1) % t.poly.length]
        return <path key={i} d={d([a, b, { x: b.x + dx, y: b.y + dy }, { x: a.x + dx, y: a.y + dy }])} />
      })}
    </g>
  )
}

/** 모서리 명암: 바깥 법선이 빛 쪽이면 밝게, 반대면 어둡게. 발자국 안쪽으로 반 굵기만큼 들여 긋는다 */
function Bevel({ t, lx, ly }: { t: Terrain; lx: number; ly: number }) {
  const ccw = area2(t.poly) > 0
  const thin = t.size < 2 || t.look === 'debris' || t.look === 'rubble'
  const w = thin ? 0.08 : t.kind === 'building' ? 0.16 : 0.12
  const inset = thin ? 0.12 : w / 2 + 0.04
  const out: ReactNode[] = []
  t.poly.forEach((a, i) => {
    const b = t.poly[(i + 1) % t.poly.length]
    const L = Math.hypot(b.x - a.x, b.y - a.y)
    if (L < 0.05) return
    // 바깥 법선 (y가 아래로 자라는 화면 좌표)
    const nx = ccw ? (b.y - a.y) / L : -(b.y - a.y) / L
    const ny = ccw ? -(b.x - a.x) / L : (b.x - a.x) / L
    const dot = nx * lx + ny * ly
    if (Math.abs(dot) < 0.2) return
    const ux = (b.x - a.x) / L
    const uy = (b.y - a.y) / L
    // 모서리 끝은 조금 줄여 이웃 모서리와 겹치지 않게
    const cut = Math.min(inset, L / 3)
    out.push(
      <line
        key={i}
        className={dot > 0 ? 'sim-ter-lit' : 'sim-ter-dim'}
        x1={a.x - nx * inset + ux * cut}
        y1={a.y - ny * inset + uy * cut}
        x2={b.x - nx * inset - ux * cut}
        y2={b.y - ny * inset - uy * cut}
        strokeWidth={w}
        strokeOpacity={Math.min(1, Math.abs(dot) * 1.2)}
      />,
    )
  })
  return <>{out}</>
}

/** 꼭짓점을 둥글린 테두리: 변 가운데를 지나고 꼭짓점을 조절점으로 쓰는 곡선 (발자국 안쪽으로 살짝 깎인다) */
function smooth(ps: Pt[]): string {
  const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  const m0 = mid(ps[ps.length - 1], ps[0])
  let out = `M${m0.x},${m0.y}`
  ps.forEach((p, i) => {
    const m = mid(p, ps[(i + 1) % ps.length])
    out += `Q${p.x},${p.y} ${m.x},${m.y}`
  })
  return out + 'Z'
}

/**
 * 바위 (사용자 2026-12-20 "다각형 동그라미 말고 바위·자연물처럼"): 둥글린 큰 돌 + 겹쳐 얹힌 작은 돌, 금, 이끼, 자잘한 돌.
 * 발자국 다각형은 투명하게 두고(마우스 이름표용) 둥근 돌만 보인다. 모든 그림은 발자국 안으로 자른다
 */
function Boulder({ t, clip, grad }: { t: Terrain; clip: string; grad: string }) {
  const rnd = hash(t.id)
  const c = centroid(t.poly)
  const r = Math.max(...t.poly.map((p) => Math.hypot(p.x - c.x, p.y - c.y)))
  const big = t.size >= 2
  const lobes: ReactNode[] = []
  // 얹힌 돌: 큰 바위는 2~3개, 작은 바위는 1개
  const nl = big ? 2 + Math.floor(rnd() * 2) : 1
  for (let i = 0; i < nl; i++) {
    const a = rnd() * Math.PI * 2
    const off = r * (0.3 + rnd() * 0.25)
    const lc = { x: c.x + Math.cos(a) * off, y: c.y + Math.sin(a) * off }
    const lr = r * (0.38 + rnd() * 0.18)
    const k = 6 + Math.floor(rnd() * 2)
    const a0 = rnd() * Math.PI
    const lp = Array.from({ length: k }, (_, j) => {
      const aa = a0 + (j / k) * Math.PI * 2
      const rr = lr * (0.8 + rnd() * 0.3)
      return { x: lc.x + Math.cos(aa) * rr, y: lc.y + Math.sin(aa) * rr * (0.85 + rnd() * 0.2) }
    })
    lobes.push(
      <g key={i}>
        <path className="sim-ter-lobe-shade" d={smooth(lp.map((p) => ({ x: p.x + 0.1, y: p.y + 0.14 })))} />
        <path className="sim-ter-lobe" d={smooth(lp)} fill={`url(#${grad})`} />
      </g>,
    )
  }
  // 금: 가장자리 쪽에서 안으로 두세 마디
  const cracks: ReactNode[] = []
  for (let i = 0; i < (big ? 3 : 1); i++) {
    const v = t.poly[Math.floor(rnd() * t.poly.length)]
    const pts2: Pt[] = [{ x: c.x + (v.x - c.x) * 0.85, y: c.y + (v.y - c.y) * 0.85 }]
    for (let j = 0; j < 3; j++) {
      const last = pts2[pts2.length - 1]
      pts2.push({ x: last.x + (c.x - last.x) * 0.3 + (rnd() - 0.5) * 0.3, y: last.y + (c.y - last.y) * 0.3 + (rnd() - 0.5) * 0.3 })
    }
    cracks.push(<polyline key={i} className="sim-ter-rock-crack" points={pts(pts2)} />)
  }
  // 이끼: 빛 반대편이 아니라 그늘진 아래쪽에 낀다
  const moss: ReactNode[] = []
  for (let i = 0; i < (big ? 4 : 2); i++) {
    const a = Math.PI * (0.2 + rnd() * 0.6)
    const rr = r * (0.45 + rnd() * 0.35)
    moss.push(<ellipse key={i} className="sim-ter-moss" cx={c.x + Math.cos(a) * rr} cy={c.y + Math.sin(a) * rr} rx={r * (0.12 + rnd() * 0.12)} ry={r * (0.08 + rnd() * 0.08)} />)
  }
  // 자잘한 돌
  const pebbles: ReactNode[] = []
  for (let i = 0; i < (big ? 5 : 2); i++) {
    const a = rnd() * Math.PI * 2
    const rr = r * (0.55 + rnd() * 0.3)
    pebbles.push(<circle key={i} className="sim-ter-stone" cx={c.x + Math.cos(a) * rr} cy={c.y + Math.sin(a) * rr} r={0.08 + rnd() * 0.1} />)
  }
  return (
    <>
      <g clipPath={`url(#${clip})`}>
        <path className="sim-ter-boulder" d={smooth(t.poly)} fill={`url(#${grad})`} />
        {moss}
        {lobes}
        {cracks}
        {pebbles}
      </g>
      {/* 크기 1은 점선 테두리 (앱 관례) */}
      {!big && <path className="sim-ter-size1" d={smooth(t.poly)} />}
    </>
  )
}

/**
 * 접근 지점 (사용자 2026-12-20 "더 접근 지점처럼"): 건물 바깥으로 내려가는 계단 + 노란 난간,
 * 지붕 쪽에는 노랑·검정 줄무늬 출입구 턱 (신전 테마는 사암 문턱). 규칙상 자리(accessSpan)는 그대로
 */
function Access({ t, ap, id, temple }: { t: Terrain; ap: Pt; id: string; temple: boolean }) {
  const { a, b, n } = accessSpan(t, ap)
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }
  const inset = Math.min(0.12, L / 6)
  const A = { x: a.x + u.x * inset, y: a.y + u.y * inset }
  const B = { x: b.x - u.x * inset, y: b.y - u.y * inset }
  const P = (p: Pt, k: number): Pt => ({ x: p.x + n.x * k, y: p.y + n.y * k })
  // 사용자 2026-12-21 (그림): 접근 지점은 바깥으로 2″쯤 내려오는 큼직한 계단으로
  const DEPTH = 1.9
  const STEPS = temple ? 10 : 7
  const steps: ReactNode[] = []
  for (let i = 0; i < STEPS; i++) {
    const k0 = DEPTH * (1 - i / STEPS)
    const k1 = DEPTH * (1 - (i + 1) / STEPS)
    steps.push(<path key={i} className="sim-access-step" d={d([P(A, k0), P(B, k0), P(B, k1), P(A, k1)])} fillOpacity={0.55 + (0.45 * (i + 1)) / STEPS} />)
  }
  const LAND = 0.38
  return (
    <g className="sim-access" pointerEvents="none">
      {/* 계단 그림자 */}
      <path className="sim-access-shade" d={d([P(A, 0), P(B, 0), P({ x: B.x + 0.12, y: B.y + 0.16 }, DEPTH), P({ x: A.x + 0.12, y: A.y + 0.16 }, DEPTH)])} />
      {steps}
      {/* 지붕 쪽 출입구 턱 */}
      {/* 신전 테마는 빗금 대신 사암 문턱 + 금 띠 (사용자 2026-12-21) */}
      <path className={`sim-access-landing${temple ? ' is-temple' : ''}`} d={d([P(A, 0), P(B, 0), P(B, -LAND), P(A, -LAND)])} fill={temple ? undefined : `url(#${id}-hazard)`} />
      {temple && <line className="sim-access-sill" x1={P(A, -LAND / 2).x} y1={P(A, -LAND / 2).y} x2={P(B, -LAND / 2).x} y2={P(B, -LAND / 2).y} />}
      <path className="sim-access-frame" d={d([P(A, 0), P(B, 0), P(B, -LAND), P(A, -LAND)])} />
      {/* 난간 */}
      <line className="sim-access-rail" x1={P(A, DEPTH).x} y1={P(A, DEPTH).y} x2={P(A, -LAND).x} y2={P(A, -LAND).y} />
      <line className="sim-access-rail" x1={P(B, DEPTH).x} y1={P(B, DEPTH).y} x2={P(B, -LAND).x} y2={P(B, -LAND).y} />
    </g>
  )
}

/** 건물 지붕: 안쪽 난간 테두리 + 환기구 몇 개 (id로 정해지는 자리) */
function Roof({ t, temple, gem, clip, grate }: { t: Terrain; temple: boolean; gem: string; clip: string; grate: string }) {
  if (t.look === 'sector') return <SectorRoof t={t} clip={clip} grate={grate} />
  // 가장 안쪽 점(ㄱ자 건물도 지붕 한가운데)과 그 자리에서 테두리까지 거리
  const { c, r: rIn } = innerCenter(t.poly)
  const rnd = hash(t.id)
  const vents: ReactNode[] = []
  const n = rIn > 1.6 ? 2 + Math.floor(rnd() * 2) : rIn > 0.9 ? 1 : 0
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2
    // 가운데는 비운다 (고지대 위 점령 마커 자리)
    const rr = rIn * (0.42 + 0.2 * rnd())
    const x = c.x + Math.cos(a) * rr
    const y = c.y + Math.sin(a) * rr
    const s = 0.45 + rnd() * 0.35
    vents.push(
      rnd() < 0.5 ? (
        <g key={i}>
          <rect className="sim-ter-vent-shade" x={x - s / 2 + 0.08} y={y - s / 2 + 0.12} width={s} height={s} rx={0.06} />
          <rect className="sim-ter-vent" x={x - s / 2} y={y - s / 2} width={s} height={s} rx={0.06} />
          <line className="sim-ter-ridge" x1={x - s / 2 + 0.08} y1={y} x2={x + s / 2 - 0.08} y2={y} />
        </g>
      ) : (
        <g key={i}>
          <circle className="sim-ter-vent-shade" cx={x + 0.08} cy={y + 0.12} r={s / 2} />
          <circle className="sim-ter-vent" cx={x} cy={y} r={s / 2} />
          <circle className="sim-ter-ridge" cx={x} cy={y} r={s / 4} fill="none" />
        </g>
      ),
    )
  }
  return (
    <>
      {/* 지붕 난간: 테두리를 안쪽으로만 굵게 (오목한 건물도 맞게) */}
      <g clipPath={`url(#${clip})`}>
        <path className="sim-ter-parapet" d={d(t.poly)} />
      </g>
      {temple && <TempleOvergrowth t={t} clip={clip} />}
      {temple && <ProtossEmblem c={c} r={rIn} gem={gem} />}
      {!temple && <g className="sim-ter-vents">{vents}</g>}
    </>
  )
}


/**
 * 3″ 칸 조립식 건물 지붕 (코프룰루, 사용자 2026-12-21): 칸 이음매 + 칸마다 꺾인 패널 줄,
 * 몇 칸에는 그레이팅. 첫 변 방향을 칸 격자 방향으로 쓴다
 */
const SECTOR_CELL = 3
/** 열린 선 (d()는 닫힌 다각형) */
const line = (ps: Pt[]) => ps.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(3)} ${p.y.toFixed(3)}`).join('')
function SectorRoof({ t, clip, grate }: { t: Terrain; clip: string; grate: string }) {
  const o = t.poly[0]
  const L0 = Math.hypot(t.poly[1].x - o.x, t.poly[1].y - o.y) || 1
  const u = { x: (t.poly[1].x - o.x) / L0, y: (t.poly[1].y - o.y) / L0 }
  const v = { x: -u.y, y: u.x }
  const loc = t.poly.map((p) => ({ s: (p.x - o.x) * u.x + (p.y - o.y) * u.y, t: (p.x - o.x) * v.x + (p.y - o.y) * v.y }))
  const s0 = Math.min(...loc.map((p) => p.s))
  const s1 = Math.max(...loc.map((p) => p.s))
  const t0 = Math.min(...loc.map((p) => p.t))
  const t1 = Math.max(...loc.map((p) => p.t))
  const W = (s: number, tt: number): Pt => ({ x: o.x + u.x * s + v.x * tt, y: o.y + u.y * s + v.y * tt })
  const C = SECTOR_CELL
  const rnd = hash(t.id)
  const seams: ReactNode[] = []
  const panels: ReactNode[] = []
  const grates: ReactNode[] = []
  for (let s = s0 + C; s < s1 - 0.1; s += C) seams.push(<path key={`s${s}`} className="sim-ter-sector-seam" d={line([W(s, t0), W(s, t1)])} />)
  for (let tt = t0 + C; tt < t1 - 0.1; tt += C) seams.push(<path key={`t${tt}`} className="sim-ter-sector-seam" d={line([W(s0, tt), W(s1, tt)])} />)
  const inside: { s: number; t: number }[] = []
  for (let s = s0; s < s1 - 0.1; s += C)
    for (let tt = t0; tt < t1 - 0.1; tt += C) {
      const corners = [W(s + 0.2, tt + 0.2), W(s + C - 0.2, tt + 0.2), W(s + C - 0.2, tt + C - 0.2), W(s + 0.2, tt + C - 0.2)]
      if (!corners.every((p) => pointInPoly(p, t.poly))) continue
      inside.push({ s, t: tt })
      // 칸 안 패널 줄: 한쪽으로 꺾인 선 하나 (칸마다 모양이 다르다)
      const k = 0.3 + rnd() * 0.4
      const j = 0.25 + rnd() * 0.5
      const bend = rnd() < 0.5
      panels.push(
        <path
          key={`p${s},${tt}`}
          className="sim-ter-sector-panel"
          d={line(bend ? [W(s, tt + C * k), W(s + C * j, tt + C * k), W(s + C * j + 0.4, tt + C * k + 0.4), W(s + C * j + 0.4, tt + C)] : [W(s + C * k, tt), W(s + C * k, tt + C * j - 0.4), W(s + C * k + 0.4, tt + C * j), W(s + C, tt + C * j)])}
        />,
      )
    }
  // 그레이팅: 가운데에서 가장 가까운 칸 하나 (큰 건물은 하나 더)
  const cs = (s0 + s1) / 2
  const ct = (t0 + t1) / 2
  const picks = [...inside].sort((a, b) => Math.hypot(a.s + C / 2 - cs, a.t + C / 2 - ct) - Math.hypot(b.s + C / 2 - cs, b.t + C / 2 - ct)).slice(0, inside.length >= 6 ? 2 : 1)
  for (const g of picks) {
    const m = 0.75
    const q = [W(g.s + m, g.t + m), W(g.s + C - m, g.t + m), W(g.s + C - m, g.t + C - m), W(g.s + m, g.t + C - m)]
    grates.push(
      <g key={`g${g.s},${g.t}`}>
        <path className="sim-ter-grate" d={d(q)} />
        <path className="sim-ter-grate-mesh" d={d(q)} fill={`url(#${grate})`} />
      </g>,
    )
  }
  return (
    <>
      <g clipPath={`url(#${clip})`}>
        {panels}
        {seams}
        <path className="sim-ter-parapet" d={d(t.poly)} />
      </g>
      {grates}
    </>
  )
}

/**
 * 무너진 신전 벽 (로스트 템플 배치 작례, 사용자 2026-12-21): 띠 모양 벽(thick)의 가운데 줄을 되살려
 * 돌 이음매, 이끼, 양 끝 첨탑을 그린다
 */
function TempleWall({ t, clip }: { t: Terrain; clip: string }) {
  const m = t.poly.length / 2
  if (m < 2 || !Number.isInteger(m)) return null
  const L = (i: number) => t.poly[i]
  const R = (i: number) => t.poly[t.poly.length - 1 - i]
  const mid = (i: number): Pt => ({ x: (L(i).x + R(i).x) / 2, y: (L(i).y + R(i).y) / 2 })
  const rnd = hash(t.id)
  const joints: ReactNode[] = []
  const moss: ReactNode[] = []
  for (let i = 0; i < m - 1; i++) {
    const a = mid(i)
    const b = mid(i + 1)
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    const k = Math.max(1, Math.round(len / 0.9))
    for (let j = 1; j < k; j++) {
      const f = j / k
      const l = { x: L(i).x + (L(i + 1).x - L(i).x) * f, y: L(i).y + (L(i + 1).y - L(i).y) * f }
      const r = { x: R(i).x + (R(i + 1).x - R(i).x) * f, y: R(i).y + (R(i + 1).y - R(i).y) * f }
      joints.push(<line key={`${i}-${j}`} className="sim-ter-joint" x1={l.x} y1={l.y} x2={r.x} y2={r.y} />)
      if (rnd() < 0.3) {
        const c = { x: a.x + (b.x - a.x) * (f - 0.5 / k), y: a.y + (b.y - a.y) * (f - 0.5 / k) }
        moss.push(<circle key={`m${i}-${j}`} className="sim-ter-moss" cx={c.x + (rnd() - 0.5) * 0.3} cy={c.y + (rnd() - 0.5) * 0.3} r={0.18 + rnd() * 0.15} />)
      }
    }
  }
  const spire = (c: Pt, key: string) => {
    const s0 = 0.42
    return (
      <g key={key}>
        <path className="sim-ter-obelisk-l" d={d([{ x: c.x - s0, y: c.y }, { x: c.x, y: c.y - s0 }, c])} />
        <path className="sim-ter-obelisk-d" d={d([{ x: c.x, y: c.y - s0 }, { x: c.x + s0, y: c.y }, c])} />
        <path className="sim-ter-obelisk-d" d={d([{ x: c.x + s0, y: c.y }, { x: c.x, y: c.y + s0 }, c])} />
        <path className="sim-ter-obelisk-l" d={d([{ x: c.x, y: c.y + s0 }, { x: c.x - s0, y: c.y }, c])} />
      </g>
    )
  }
  return (
    <>
      <g clipPath={`url(#${clip})`}>
        {joints}
        {moss}
      </g>
      {spire(mid(0), 'a')}
      {spire(mid(m - 1), 'b')}
    </>
  )
}

/**
 * 긴 돌계단 경사로 (공식 로스트 템플 고지대, 사용자 2026-12-21). q = [위 두 점(고지대 쪽), 아래 두 점(땅 쪽)].
 * 계단 줄, 양옆 난간 벽, 위쪽일수록 밝게
 */
function Ramp({ q }: { q: Pt[] }) {
  const [a, b, c, e] = q
  const lerp = (p: Pt, r: Pt, f: number): Pt => ({ x: p.x + (r.x - p.x) * f, y: p.y + (r.y - p.y) * f })
  const len = Math.hypot(e.x - a.x, e.y - a.y)
  const n = Math.max(4, Math.round(len / 0.55))
  const steps: ReactNode[] = []
  for (let i = 0; i < n; i++) {
    const f0 = i / n
    const f1 = (i + 1) / n
    steps.push(<path key={i} className="sim-ramp-step" d={d([lerp(a, e, f0), lerp(b, c, f0), lerp(b, c, f1), lerp(a, e, f1)])} fillOpacity={1 - 0.45 * f0} />)
  }
  // 난간: 긴 두 변을 안쪽으로 조금 들인 굵은 선
  const w = Math.hypot(b.x - a.x, b.y - a.y) || 1
  const k = 0.18 / w
  const a1 = lerp(a, b, k)
  const e1 = lerp(e, c, k)
  const b1 = lerp(b, a, k)
  const c1 = lerp(c, e, k)
  return (
    <g className="sim-ramp" pointerEvents="none">
      <path className="sim-ramp-shade" d={d(q.map((p) => ({ x: p.x + 0.15, y: p.y + 0.2 })))} />
      {steps}
      <line className="sim-ramp-rail" x1={a1.x} y1={a1.y} x2={e1.x} y2={e1.y} />
      <line className="sim-ramp-rail" x1={b1.x} y1={b1.y} x2={c1.x} y2={c1.y} />
    </g>
  )
}

/** 오벨리스크 (로스트 템플 크기 1): 위에서 본 길쭉한 돌 첨탑, 빛 받는 면과 그늘 면 + 가운데 파란 수정 */
function Obelisk({ t, gem }: { t: Terrain; gem: string }) {
  const c = centroid(t.poly)
  const [a, b, e, f] = t.poly
  return (
    <>
      <path className="sim-ter-obelisk-l" d={d([a, b, c])} />
      <path className="sim-ter-obelisk-l" d={d([e, f, c])} />
      <path className="sim-ter-obelisk-d" d={d([b, e, c])} />
      <path className="sim-ter-obelisk-d" d={d([f, a, c])} />
      <circle className="sim-ter-gem" cx={c.x} cy={c.y} r={0.16} fill={`url(#${gem})`} />
    </>
  )
}

/** 수정 분화구 (로스트 템플 크기 1): 돌 둔덕 위 파란 웅덩이 셋 */
function Craters({ t }: { t: Terrain }) {
  const c = centroid(t.poly)
  const R = Math.min(...t.poly.map((p) => Math.hypot(p.x - c.x, p.y - c.y)))
  const rnd = hash(t.id)
  const a0 = rnd() * Math.PI * 2
  const pits = [0, 1, 2].map((i) => {
    const a = a0 + (i * Math.PI * 2) / 3
    const k = i === 0 ? 0.36 : 0.28
    return { x: c.x + Math.cos(a) * R * 0.42, y: c.y + Math.sin(a) * R * 0.42, r: R * k }
  })
  return (
    <>
      <circle className="sim-ter-mound" cx={c.x} cy={c.y} r={R * 0.95} />
      {pits.map((p, i) => (
        <g key={i}>
          <circle className="sim-ter-crater-rim" cx={p.x} cy={p.y} r={p.r * 1.25} />
          <circle className="sim-ter-crater-pool" cx={p.x} cy={p.y} r={p.r} />
          <circle className="sim-ter-crater-hi" cx={p.x - p.r * 0.25} cy={p.y - p.r * 0.25} r={p.r * 0.4} />
        </g>
      ))}
    </>
  )
}

/** 그레이팅 패드 (크기 1): 테두리 판 + 철망 */
function GratePad({ t, grate }: { t: Terrain; grate: string }) {
  const f = rectFrame(t.poly)
  if (!f) return null
  const m = Math.min(0.25, f.W / 5)
  const q = [at(f, m / f.L, m / f.W), at(f, 1 - m / f.L, m / f.W), at(f, 1 - m / f.L, 1 - m / f.W), at(f, m / f.L, 1 - m / f.W)]
  return (
    <>
      <path className="sim-ter-grate" d={d(q)} />
      <path className="sim-ter-grate-mesh" d={d(q)} fill={`url(#${grate})`} />
    </>
  )
}

/** 환풍기 셋 (크기 1): 둥근 받침 위 팬 세 개 */
function Fans({ t }: { t: Terrain }) {
  const c = centroid(t.poly)
  const R = Math.min(...t.poly.map((p) => Math.hypot(p.x - c.x, p.y - c.y)))
  const r = R * 0.42
  return (
    <>
      {[90, 210, 330].map((a) => {
        const x = c.x + Math.cos(a * (Math.PI / 180)) * R * 0.48
        const y = c.y - Math.sin(a * (Math.PI / 180)) * R * 0.48
        return (
          <g key={a}>
            <circle className="sim-ter-vent-shade" cx={x + 0.06} cy={y + 0.08} r={r} />
            <circle className="sim-ter-fan" cx={x} cy={y} r={r} />
            {[0, 60, 120].map((b) => (
              <line key={b} className="sim-ter-fan-blade" x1={x - Math.cos(b * (Math.PI / 180)) * r * 0.8} y1={y - Math.sin(b * (Math.PI / 180)) * r * 0.8} x2={x + Math.cos(b * (Math.PI / 180)) * r * 0.8} y2={y + Math.sin(b * (Math.PI / 180)) * r * 0.8} />
            ))}
            <circle className="sim-ter-fan-hub" cx={x} cy={y} r={r * 0.25} />
          </g>
        )
      })}
    </>
  )
}

/** 안테나 탑 (크기 1): 십자 받침 + 기둥 꼭대기 */
function Pylon({ t }: { t: Terrain }) {
  const c = centroid(t.poly)
  const R = Math.min(...t.poly.map((p) => Math.hypot(p.x - c.x, p.y - c.y)))
  return (
    <>
      <line className="sim-ter-pylon-leg" x1={c.x - R} y1={c.y} x2={c.x + R} y2={c.y} />
      <line className="sim-ter-pylon-leg" x1={c.x} y1={c.y - R} x2={c.x} y2={c.y + R} />
      <rect className="sim-ter-vent-shade" x={c.x - R * 0.35 + 0.1} y={c.y - R * 0.35 + 0.14} width={R * 0.7} height={R * 0.7} rx={0.06} />
      <rect className="sim-ter-pylon-top" x={c.x - R * 0.35} y={c.y - R * 0.35} width={R * 0.7} height={R * 0.7} rx={0.06} />
      <circle className="sim-ter-pylon-light" cx={c.x} cy={c.y} r={R * 0.12} />
    </>
  )
}

/**
 * 신전 지붕의 풀·이끼와 가장자리 파란 문양 판 (공식 로스트 템플 경사로 도색 작례, 사용자 2026-12-21).
 * 풀은 테두리 쪽에 몰리고 가운데(점령 마커 자리)는 비운다
 */
function TempleOvergrowth({ t, clip }: { t: Terrain; clip: string }) {
  const rnd = hash(`${t.id}g`)
  const xs = t.poly.map((p) => p.x)
  const ys = t.poly.map((p) => p.y)
  const grass: ReactNode[] = []
  const step = 0.55
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += step)
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += step) {
      const p = { x: x + (rnd() - 0.5) * step, y: y + (rnd() - 0.5) * step }
      if (!pointInPoly(p, t.poly)) continue
      const e = edgeDist(p, t.poly)
      // 테두리에서 멀수록 드물게
      if (rnd() > 0.55 - e * 0.32) continue
      const r = 0.18 + rnd() * 0.24
      grass.push(<circle key={`${x}-${y}`} className={rnd() < 0.4 ? 'sim-ter-grass-d' : 'sim-ter-grass-l'} cx={p.x} cy={p.y} r={r} />)
    }
  // 파란 문양 판: 긴 변마다 3″ 간격, 테두리 바로 안쪽
  const glyphs: ReactNode[] = []
  const n = t.poly.length
  const sgn = area2(t.poly) > 0 ? 1 : -1
  for (let i = 0; i < n; i++) {
    const a = t.poly[i]
    const b = t.poly[(i + 1) % n]
    const L = Math.hypot(b.x - a.x, b.y - a.y)
    if (L < 2.4) continue
    const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }
    const nIn = { x: -u.y * sgn, y: u.x * sgn }
    const k = Math.max(1, Math.floor(L / 3))
    for (let j = 0; j < k; j++) {
      const s0 = (L * (j + 0.5)) / k
      const c = { x: a.x + u.x * s0 + nIn.x * 0.32, y: a.y + u.y * s0 + nIn.y * 0.32 }
      // 접근 지점(계단) 자리는 비운다
      if ((t.access ?? []).some((ap) => Math.hypot(ap.x - c.x, ap.y - c.y) < 2)) continue
      const q = (du: number, dn: number): Pt => ({ x: c.x + u.x * du + nIn.x * dn, y: c.y + u.y * du + nIn.y * dn })
      glyphs.push(
        <g key={`${i}-${j}`}>
          <path className="sim-ter-glyph" d={d([q(-0.28, -0.16), q(0.28, -0.16), q(0.28, 0.16), q(-0.28, 0.16)])} />
          <path className="sim-ter-glyph-mark" d={`M${q(-0.14, 0.06).x},${q(-0.14, 0.06).y}L${q(-0.14, -0.06).x},${q(-0.14, -0.06).y}L${q(0.14, -0.06).x},${q(0.14, -0.06).y}L${q(0.14, 0.06).x},${q(0.14, 0.06).y}`} />
        </g>,
      )
    }
  }
  return (
    <>
      <g className="sim-ter-overgrowth" clipPath={`url(#${clip})`}>
        {grass}
      </g>
      <g className="sim-ter-glyphs">{glyphs}</g>
    </>
  )
}

/** 볼록 껍질 (부쉬 덤불 테두리) */
function hull(ps: Pt[]): Pt[] {
  const a = [...ps].sort((p, q) => p.x - q.x || p.y - q.y)
  const cross = (o: Pt, p: Pt, q: Pt) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x)
  const lo: Pt[] = []
  for (const p of a) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop()
    lo.push(p)
  }
  const up: Pt[] = []
  for (const p of [...a].reverse()) {
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop()
    up.push(p)
  }
  return [...lo.slice(0, -1), ...up.slice(0, -1)]
}

/** 네 점 다각형(직사각형)의 원점·긴 축·짧은 축. 아니면 null */
function rectFrame(poly: Pt[]) {
  if (poly.length !== 4) return null
  const [p0, p1, , p3] = poly
  const u = { x: p1.x - p0.x, y: p1.y - p0.y }
  const v = { x: p3.x - p0.x, y: p3.y - p0.y }
  if (Math.abs(u.x * v.x + u.y * v.y) > 1e-3) return null
  const lu = Math.hypot(u.x, u.y)
  const lv = Math.hypot(v.x, v.y)
  return lu >= lv ? { o: p0, u, v, L: lu, W: lv } : { o: p0, u: v, v: u, L: lv, W: lu }
}
/** 직사각형 안 (s, t) ∈ [0,1]² 점 */
const at = (f: NonNullable<ReturnType<typeof rectFrame>>, s: number, t: number): Pt => ({ x: f.o.x + f.u.x * s + f.v.x * t, y: f.o.y + f.u.y * s + f.v.y * t })
const quad = (f: NonNullable<ReturnType<typeof rectFrame>>, s0: number, t0: number, s1: number, t1: number) => d([at(f, s0, t0), at(f, s1, t0), at(f, s1, t1), at(f, s0, t1)])

/** 다각형 안에서 테두리에서 가장 먼 점 (격자로 찾고 둘레를 한 번 더 좁힌다) */
function innerCenter(poly: Pt[]): { c: Pt; r: number } {
  const xs = poly.map((p) => p.x)
  const ys = poly.map((p) => p.y)
  const x0 = Math.min(...xs)
  const y0 = Math.min(...ys)
  const w = Math.max(...xs) - x0
  const h = Math.max(...ys) - y0
  let best = { c: centroid(poly), r: pointInPoly(centroid(poly), poly) ? edgeDist(centroid(poly), poly) : 0 }
  const scan = (cx: number, cy: number, sw: number, sh: number, n: number) => {
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n; j++) {
        const p = { x: cx + (sw * i) / n, y: cy + (sh * j) / n }
        if (!pointInPoly(p, poly)) continue
        const r = edgeDist(p, poly)
        if (r > best.r + 1e-6) best = { c: p, r }
      }
  }
  scan(x0, y0, w, h, 16)
  scan(best.c.x - w / 16, best.c.y - h / 16, w / 8, h / 8, 8)
  return best
}

/** 프로토스 신전 문양 (사용자 2026-12-20): 가운데 파란 보석(카이다린 수정), 금빛 고리와 양쪽 초승달 날개, 네 방향 금줄 */
function ProtossEmblem({ c, r, gem }: { c: Pt; r: number; gem: string }) {
  const R = r * 0.62
  const g = R * 0.32
  // 초승달 날개: 바깥 원호와 안쪽 원호 사이
  const wing = (side: 1 | -1) => {
    const a0 = -55 * (Math.PI / 180)
    const a1 = 55 * (Math.PI / 180)
    const P = (rad: number, a: number) => ({ x: c.x + side * Math.cos(a) * rad, y: c.y + Math.sin(a) * rad })
    const o0 = P(R, a0)
    const o1 = P(R, a1)
    const i1 = P(R * 0.72, a1 * 0.8)
    const i0 = P(R * 0.72, a0 * 0.8)
    const sweep = side > 0 ? 1 : 0
    return `M${o0.x},${o0.y}A${R},${R} 0 0 ${sweep} ${o1.x},${o1.y}L${i1.x},${i1.y}A${R * 0.72},${R * 0.72} 0 0 ${1 - sweep} ${i0.x},${i0.y}Z`
  }
  const rays = [0, 90, 180, 270].map((deg0) => {
    const a = (deg0 * Math.PI) / 180
    return <line key={deg0} className="sim-ter-emblem-ray" x1={c.x + Math.cos(a) * g * 1.5} y1={c.y + Math.sin(a) * g * 1.5} x2={c.x + Math.cos(a) * R * 0.66} y2={c.y + Math.sin(a) * R * 0.66} />
  })
  const diamond = (k: number) => d([{ x: c.x, y: c.y - g * k * 1.3 }, { x: c.x + g * k, y: c.y }, { x: c.x, y: c.y + g * k * 1.3 }, { x: c.x - g * k, y: c.y }])
  return (
    <g className="sim-ter-emblem">
      <circle className="sim-ter-emblem-ring" cx={c.x} cy={c.y} r={R * 1.12} />
      <path className="sim-ter-emblem-wing" d={wing(1)} />
      <path className="sim-ter-emblem-wing" d={wing(-1)} />
      {rays}
      <circle className="sim-ter-gem-glow" cx={c.x} cy={c.y} r={g * 2.2} />
      <path className="sim-ter-gem-set" d={diamond(1.35)} />
      <path className="sim-ter-gem" d={diamond(1)} fill={`url(#${gem})`} />
      <path className="sim-ter-gem-shine" d={d([{ x: c.x, y: c.y - g * 1.2 }, { x: c.x + g * 0.35, y: c.y - g * 0.35 }, { x: c.x, y: c.y - g * 0.1 }])} />
    </g>
  )
}

/** 신전 테마의 크기 2 '상자' = 쓰러진 석판(오벨리스크): 사암 판 + 새긴 테두리 + 가운데 작은 보석 */
function Slab({ t, gem }: { t: Terrain; gem: string }) {
  const f = rectFrame(t.poly)
  if (!f) return null
  const m = 0.18 / f.W
  const mL = 0.18 / f.L
  const c = at(f, 0.5, 0.5)
  const g = Math.min(0.32, f.W * 0.16)
  const lines: ReactNode[] = []
  for (const s0 of [0.22, 0.78]) {
    const a = at(f, s0, m * 1.6)
    const b = at(f, s0, 1 - m * 1.6)
    lines.push(<line key={s0} className="sim-ter-engrave" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)
  }
  return (
    <>
      <path className="sim-ter-slab" d={quad(f, 0, 0, 1, 1)} />
      <path className="sim-ter-engrave" fill="none" d={quad(f, mL, m, 1 - mL, 1 - m)} />
      {lines}
      <circle className="sim-ter-gem-glow" cx={c.x} cy={c.y} r={g * 1.8} />
      <path className="sim-ter-gem" d={d([{ x: c.x, y: c.y - g }, { x: c.x + g * 0.7, y: c.y }, { x: c.x, y: c.y + g }, { x: c.x - g * 0.7, y: c.y }])} fill={`url(#${gem})`} />
    </>
  )
}

/** 신전 테마의 크기 1 네모 '상자' = 무너진 석재 블록 */
function StoneBlocks({ t }: { t: Terrain }) {
  const f = rectFrame(t.poly)
  if (!f) return null
  const rnd = hash(t.id)
  const nx = Math.max(1, Math.round(f.L / 1.2))
  const ny = Math.max(1, Math.round(f.W / 1.2))
  const out: ReactNode[] = []
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const gx = (0.06 + rnd() * 0.06) / f.L
      const gy = (0.06 + rnd() * 0.06) / f.W
      out.push(<path key={`${i}-${j}`} className="sim-ter-block" d={quad(f, i / nx + gx, j / ny + gy, (i + 1) / nx - gx, (j + 1) / ny - gy)} fillOpacity={0.15 + rnd() * 0.25} />)
    }
  return <>{out}</>
}

/** 신전 테마의 둥근 '상자' = 부러진 기둥 밑동: 홈 파인 둥근 단면 + 금 고리 */
function Pillar({ t }: { t: Terrain }) {
  const c = centroid(t.poly)
  const r = Math.min(...t.poly.map((p) => Math.hypot(p.x - c.x, p.y - c.y)))
  const flutes = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2
    return <circle key={i} className="sim-ter-flute" cx={c.x + Math.cos(a) * r * 0.82} cy={c.y + Math.sin(a) * r * 0.82} r={r * 0.1} />
  })
  return (
    <>
      <circle className="sim-ter-pillar" cx={c.x} cy={c.y} r={r * 0.95} />
      {flutes}
      <circle className="sim-ter-pillar-ring" cx={c.x} cy={c.y} r={r * 0.6} />
      <path className="sim-ter-engrave" fill="none" d={`M${c.x - r * 0.35},${c.y - r * 0.1}l${r * 0.25},${r * 0.12}l${r * 0.2},${-r * 0.2}l${r * 0.15},${r * 0.1}`} />
    </>
  )
}

/** 긴 축 (주성분): 잔해 다각형이 어느 쪽으로 길쭉한지 */
function longAxis(ps: Pt[]) {
  const c = centroid(ps)
  let xx = 0
  let yy = 0
  let xy = 0
  for (const p of ps) {
    xx += (p.x - c.x) ** 2
    yy += (p.y - c.y) ** 2
    xy += (p.x - c.x) * (p.y - c.y)
  }
  const a = 0.5 * Math.atan2(2 * xy, xx - yy)
  const u = { x: Math.cos(a), y: Math.sin(a) }
  const v = { x: -u.y, y: u.x }
  const pu = ps.map((p) => (p.x - c.x) * u.x + (p.y - c.y) * u.y)
  const pv = ps.map((p) => (p.x - c.x) * v.x + (p.y - c.y) * v.y)
  return { c, u, v, L: Math.max(...pu) - Math.min(...pu), W: Math.max(...pv) - Math.min(...pv) }
}

/** 코프룰루 잔해 = 불탄 차량 (사용자 2026-12-20): 위에서 본 차체, 깨진 유리, 그을음. 잔해 껍질 안으로 자른다 */
function Wreck({ t, clip }: { t: Terrain; clip: string }) {
  const rnd = hash(t.id)
  const { c, u, v, L, W } = longAxis(t.poly)
  const hl = (L * 0.92) / 2
  const hw = Math.min((W * 0.8) / 2, hl * 0.48)
  const P = (x: number, y: number): Pt => ({ x: c.x + u.x * x * hl + v.x * y * hw, y: c.y + u.y * x * hl + v.y * y * hw })
  const front = rnd() < 0.5 ? 1 : -1
  const F = (x: number, y: number) => P(x * front, y)
  // 차체: 둥근 모서리를 낸 여덟 점
  const body = [F(1, -0.7), F(1, 0.7), F(0.88, 1), F(-0.88, 1), F(-1, 0.75), F(-1, -0.75), F(-0.88, -1), F(0.88, -1)]
  const wind = [F(0.42, -0.78), F(0.42, 0.78), F(0.18, 0.66), F(0.18, -0.66)]
  const rear = [F(-0.55, -0.7), F(-0.55, 0.7), F(-0.4, 0.6), F(-0.4, -0.6)]
  const roof = [F(0.18, -0.66), F(0.18, 0.66), F(-0.4, 0.6), F(-0.4, -0.6)]
  const hue = Math.floor(rnd() * 3)
  const tires = [F(0.62, -1.05), F(0.62, 1.05), F(-0.62, -1.05), F(-0.62, 1.05)].filter(() => rnd() < 0.75)
  const sc = P((rnd() - 0.5) * 0.8, (rnd() - 0.5) * 0.6)
  return (
    <g clipPath={`url(#${clip})`}>
      {tires.map((p, i) => (
        <circle key={i} className="sim-ter-tire" cx={p.x} cy={p.y} r={hw * 0.28} />
      ))}
      <path className={`sim-ter-car sim-ter-car-${hue}`} d={smooth(body)} />
      <path className="sim-ter-car-roof" d={d(roof)} />
      <path className="sim-ter-glass" d={d(wind)} />
      <path className="sim-ter-glass" d={d(rear)} />
      <line className="sim-ter-car-line" x1={F(0.75, -0.85).x} y1={F(0.75, -0.85).y} x2={F(0.75, 0.85).x} y2={F(0.75, 0.85).y} />
      <ellipse className="sim-ter-scorch" cx={sc.x} cy={sc.y} rx={hl * 0.55} ry={hw * 0.9} transform={`rotate(${(Math.atan2(u.y, u.x) * 180) / Math.PI} ${sc.x} ${sc.y})`} />
      <circle className="sim-ter-rust" cx={F(-0.7, 0.4).x} cy={F(-0.7, 0.4).y} r={hw * 0.18} />
      <circle className="sim-ter-rust" cx={F(0.6, -0.5).x} cy={F(0.6, -0.5).y} r={hw * 0.12} />
    </g>
  )
}

/** 크기 2 상자 = 컨테이너: 칠한 철판 + 긴 쪽을 가로지르는 골 + 한쪽 끝 문 */
function Container({ t }: { t: Terrain }) {
  const f = rectFrame(t.poly)
  if (!f) return null
  const rnd = hash(t.id)
  const hue = Math.floor(rnd() * 4)
  const m = 0.12 / f.W
  const n = Math.floor(f.L / 0.3)
  const ribs: ReactNode[] = []
  for (let i = 1; i < n; i++) {
    const s = i / n
    const a = at(f, s, m)
    const b = at(f, s, 1 - m)
    ribs.push(<line key={i} className="sim-ter-rib" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)
  }
  const door = rnd() < 0.5 ? 0.06 : 0.94
  const da = at(f, door, m)
  const db = at(f, door, 1 - m)
  return (
    <>
      <path className={`sim-ter-container sim-ter-container-${hue}`} d={quad(f, 0, 0, 1, 1)} />
      {ribs}
      <line className="sim-ter-door" x1={da.x} y1={da.y} x2={db.x} y2={db.y} />
    </>
  )
}

/** 크기 1 네모 상자 = 나무 상자 더미: 1″ 남짓한 상자마다 뚜껑 테두리와 대각 버팀목 */
function CrateStack({ t }: { t: Terrain }) {
  const f = rectFrame(t.poly)
  if (!f) return null
  const rnd = hash(t.id)
  const nx = Math.max(1, Math.round(f.L / 1))
  const ny = Math.max(1, Math.round(f.W / 1))
  const gx = 0.05 / f.L
  const gy = 0.05 / f.W
  const cells: ReactNode[] = []
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const s0 = i / nx + gx
      const s1 = (i + 1) / nx - gx
      const t0 = j / ny + gy
      const t1 = (j + 1) / ny - gy
      const flip = rnd() < 0.5
      const a = at(f, flip ? s0 : s1, t0)
      const b = at(f, flip ? s1 : s0, t1)
      cells.push(
        <g key={`${i}-${j}`}>
          <path className="sim-ter-crate" d={quad(f, s0, t0, s1, t1)} fillOpacity={0.1 + rnd() * 0.25} />
          <line className="sim-ter-brace" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
        </g>,
      )
    }
  return <>{cells}</>
}

/** 둥근 상자 = 연료 탱크: 테두리 고리, 볼트, 가운데 뚜껑 */
function Tank({ t }: { t: Terrain }) {
  const c = centroid(t.poly)
  const r = Math.min(...t.poly.map((p) => Math.hypot(p.x - c.x, p.y - c.y)))
  const bolts = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2
    return <circle key={i} className="sim-ter-rivet" cx={c.x + Math.cos(a) * r * 0.78} cy={c.y + Math.sin(a) * r * 0.78} r={0.05} />
  })
  return (
    <>
      <circle className="sim-ter-tank" cx={c.x} cy={c.y} r={r * 0.92} />
      <circle className="sim-ter-tank-ring" cx={c.x} cy={c.y} r={r * 0.66} />
      {bolts}
      <circle className="sim-ter-vent-shade" cx={c.x + 0.06} cy={c.y + 0.08} r={r * 0.28} />
      <circle className="sim-ter-vent" cx={c.x} cy={c.y} r={r * 0.28} />
    </>
  )
}

/** 폐허: 지붕이 날아간 건물. 바닥 타일 + 군데군데 무너진 벽 테두리 + 안쪽 돌무더기 */
function Ruin({ t, clip }: { t: Terrain; clip: string }) {
  const rnd = hash(t.id)
  const xs = t.poly.map((p) => p.x)
  const ys = t.poly.map((p) => p.y)
  const x0 = Math.min(...xs)
  const y0 = Math.min(...ys)
  const bw = Math.max(...xs) - x0
  const bh = Math.max(...ys) - y0
  const chunks: ReactNode[] = []
  for (let k = 0, tries = 0; k < Math.round((bw * bh) / 6) + 2 && tries < 60; tries++) {
    const p = { x: x0 + rnd() * bw, y: y0 + rnd() * bh }
    if (!pointInPoly(p, t.poly) || edgeDist(p, t.poly) < 0.5) continue
    // 무너진 벽 조각은 벽 가까이에 많다
    if (edgeDist(p, t.poly) > 1.6 && rnd() < 0.7) continue
    const r = 0.18 + rnd() * 0.28
    const a0 = rnd() * Math.PI
    const shape = Array.from({ length: 5 }, (_, i) => {
      const a = a0 + (i / 5) * Math.PI * 2
      const rr = r * (0.65 + rnd() * 0.45)
      return { x: p.x + Math.cos(a) * rr, y: p.y + Math.sin(a) * rr }
    })
    chunks.push(<path key={k} className="sim-ter-chunk" d={d(shape)} />)
    k++
  }
  // 무너진 벽: 고르지 않은 점선 (끊긴 곳 = 무너진 곳)
  const dash = Array.from({ length: 6 }, (_, i) => (i % 2 ? 0.4 + rnd() * 0.9 : 1.2 + rnd() * 2.6).toFixed(2)).join(' ')
  return (
    <g clipPath={`url(#${clip})`}>
      <path className="sim-ter-ruin-floor" d={d(t.poly)} />
      <path className="sim-ter-ruin-wall" d={d(t.poly)} strokeDasharray={dash} />
      {chunks}
    </g>
  )
}

/** 벽: 가장자리 경사면(안쪽 테두리) + 위 판 이음매. 위에서 보면 두꺼운 방벽 윗면 */
function WallCap({ t, clip }: { t: Terrain; clip: string }) {
  const f = rectFrame(t.poly)
  const joints: ReactNode[] = []
  if (f && f.L > 2) {
    const n = Math.max(2, Math.round(f.L / 2))
    for (let i = 1; i < n; i++) {
      const a = at(f, i / n, 0)
      const b = at(f, i / n, 1)
      joints.push(<line key={i} className="sim-ter-joint" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)
    }
  }
  // 가운데 줄 (테마 색: 신전 금, 연구 시설 청록, 정유 기지 경고 노랑. 없으면 CSS가 숨긴다)
  const inlay = f ? [at(f, 0.02, 0.5), at(f, 0.98, 0.5)] : null
  return (
    <g clipPath={`url(#${clip})`}>
      <path className="sim-ter-wall-slope" d={d(t.poly)} />
      {joints}
      {inlay && <line className="sim-ter-inlay" x1={inlay[0].x} y1={inlay[0].y} x2={inlay[1].x} y2={inlay[1].y} />}
    </g>
  )
}

/** 나무 숲 (아이어, 사용자 2026-12-20): 발자국 안을 나무 갓(둥근 잎 덩어리)으로 빽빽하게. 빛 쪽에 밝은 잎 */
function Trees({ t, lx, ly }: { t: Terrain; lx: number; ly: number }) {
  const rnd = hash(t.id)
  const xs = t.poly.map((p) => p.x)
  const ys = t.poly.map((p) => p.y)
  const crowns: { x: number; y: number; r: number }[] = []
  const step = 0.55
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += step)
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += step) {
      const p = { x: x + (rnd() - 0.5) * step, y: y + (rnd() - 0.5) * step }
      if (!pointInPoly(p, t.poly)) continue
      const e = edgeDist(p, t.poly)
      crowns.push({ ...p, r: Math.min(0.75, 0.32 + e * 0.5) * (0.85 + rnd() * 0.3) })
    }
  // 큰 갓이 아래, 작은 갓이 위에 오게
  crowns.sort((a, b) => b.r - a.r)
  return (
    <g className="sim-ter-trees">
      {crowns.map((c, i) => (
        <circle key={`s${i}`} className="sim-ter-crown-shade" cx={c.x - lx * 0.12} cy={c.y - ly * 0.12} r={c.r} />
      ))}
      {crowns.map((c, i) => (
        <circle key={`c${i}`} className={i % 3 ? 'sim-ter-crown' : 'sim-ter-crown-d'} cx={c.x} cy={c.y} r={c.r * 0.92} />
      ))}
      {crowns.map((c, i) => (
        <circle key={`h${i}`} className="sim-ter-crown-hi" cx={c.x + lx * c.r * 0.35} cy={c.y + ly * c.r * 0.35} r={c.r * 0.38} />
      ))}
    </g>
  )
}

/** 부쉬: 가는 X자 발자국을 덮는 덤불. 껍질 안을 잎 덩어리로 채운다 */
function Bush({ t }: { t: Terrain }) {
  const rnd = hash(t.id)
  const hp = hull(t.poly)
  const xs = hp.map((p) => p.x)
  const ys = hp.map((p) => p.y)
  const out: ReactNode[] = []
  const step = 0.3
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += step)
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += step) {
      const p = { x: x + (rnd() - 0.5) * step, y: y + (rnd() - 0.5) * step }
      if (!pointInPoly(p, hp)) continue
      const e = edgeDist(p, hp)
      const r = Math.min(0.32, 0.14 + e * 0.6) * (0.8 + rnd() * 0.4)
      const tone = rnd()
      out.push(<circle key={`${x}-${y}`} className={tone < 0.35 ? 'sim-ter-leaf-d' : 'sim-ter-leaf-l'} cx={p.x} cy={p.y} r={r} />)
      if (tone > 0.8) out.push(<circle key={`${x}-${y}h`} className="sim-ter-leaf-hi" cx={p.x - r * 0.3} cy={p.y - r * 0.35} r={r * 0.4} />)
    }
  return <g className="sim-ter-bush">{out}</g>
}

/** 무늬 정의. 한 svg에 한 번 */
function TerrainDefs({ id }: { id: string }) {
  return (
    <defs>
      {/* 카이다린 수정 (파란 보석) */}
      <linearGradient id={`${id}-gem`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" className="sim-ter-gem-hi" />
        <stop offset="0.5" className="sim-ter-gem-mid" />
        <stop offset="1" className="sim-ter-gem-lo" />
      </linearGradient>
      {/* 바위 몸통 빛: 왼쪽 위 밝게. 판을 뒤집으면(f) 반대로 */}
      <radialGradient id={`${id}-rock`} cx="0.38" cy="0.32" r="0.75">
        <stop offset="0" className="sim-ter-rock-hi" />
        <stop offset="0.55" className="sim-ter-rock-mid" />
        <stop offset="1" className="sim-ter-rock-lo" />
      </radialGradient>
      <radialGradient id={`${id}-rockf`} cx="0.62" cy="0.68" r="0.75">
        <stop offset="0" className="sim-ter-rock-hi" />
        <stop offset="0.55" className="sim-ter-rock-mid" />
        <stop offset="1" className="sim-ter-rock-lo" />
      </radialGradient>
      <pattern id={`${id}-metal`} patternUnits="userSpaceOnUse" width={3} height={2}>
        <path className="sim-ter-seam" d="M0 0H3M0 0V2M1.5 1V2" />
        <circle className="sim-ter-rivet" cx={0.15} cy={0.15} r={0.05} />
        <circle className="sim-ter-rivet" cx={2.85} cy={0.15} r={0.05} />
        <circle className="sim-ter-rivet" cx={0.15} cy={1.85} r={0.05} />
      </pattern>
      <pattern id={`${id}-concrete`} patternUnits="userSpaceOnUse" width={2.3} height={2.3}>
        <circle className="sim-ter-speck-d" cx={0.3} cy={0.5} r={0.05} />
        <circle className="sim-ter-speck-d" cx={1.4} cy={0.2} r={0.04} />
        <circle className="sim-ter-speck-d" cx={1.9} cy={1.5} r={0.06} />
        <circle className="sim-ter-speck-d" cx={0.8} cy={1.9} r={0.04} />
        <circle className="sim-ter-speck-l" cx={1.1} cy={1.1} r={0.05} />
        <circle className="sim-ter-speck-l" cx={2.0} cy={0.7} r={0.04} />
        <path className="sim-ter-seam" d="M0 0V2.3" />
      </pattern>
      <pattern id={`${id}-hazard`} patternUnits="userSpaceOnUse" width={0.7} height={0.7} patternTransform="rotate(45)">
        <rect className="sim-ter-stripe" x={0} y={0} width={0.35} height={0.7} />
      </pattern>
      <pattern id={`${id}-bricks`} patternUnits="userSpaceOnUse" width={1.6} height={1}>
        <path className="sim-ter-brick" d="M0 0.5H1.6M0 1H1.6M0.4 0V0.5M1.2 0.5V1" />
      </pattern>
      <pattern id={`${id}-grate`} patternUnits="userSpaceOnUse" width={0.22} height={0.22}>
        <rect className="sim-ter-grate-hole" x={0.04} y={0.04} width={0.14} height={0.14} />
      </pattern>
      <pattern id={`${id}-pebbles`} patternUnits="userSpaceOnUse" width={1.4} height={1.4}>
        <circle className="sim-ter-pebble" cx={0.3} cy={0.35} r={0.17} />
        <circle className="sim-ter-pebble" cx={0.95} cy={0.25} r={0.11} />
        <circle className="sim-ter-pebble" cx={0.7} cy={0.9} r={0.2} />
        <circle className="sim-ter-pebble" cx={0.2} cy={1.1} r={0.1} />
        <circle className="sim-ter-pebble" cx={1.25} cy={1.05} r={0.13} />
      </pattern>
      <pattern id={`${id}-leaves`} patternUnits="userSpaceOnUse" width={1.6} height={1.6}>
        <circle className="sim-ter-leaf-d" cx={0.35} cy={0.4} r={0.36} />
        <circle className="sim-ter-leaf-d" cx={1.2} cy={1.15} r={0.4} />
        <circle className="sim-ter-leaf-l" cx={1.15} cy={0.35} r={0.3} />
        <circle className="sim-ter-leaf-l" cx={0.45} cy={1.2} r={0.3} />
        <circle className="sim-ter-leaf-hi" cx={0.28} cy={0.3} r={0.12} />
        <circle className="sim-ter-leaf-hi" cx={1.08} cy={0.26} r={0.1} />
        <circle className="sim-ter-leaf-hi" cx={1.12} cy={1.02} r={0.13} />
      </pattern>
      <pattern id={`${id}-ground`} patternUnits="userSpaceOnUse" width={7} height={7}>
        <GroundTile />
      </pattern>
      {/* 흙 얼룩은 13″×11″ 칸으로 따로: 7″ 알갱이 칸과 어긋나 반복이 덜 보인다 */}
      <pattern id={`${id}-patch`} patternUnits="userSpaceOnUse" width={13} height={11}>
        <ellipse className="sim-gnd-patch" cx={3} cy={3.5} rx={2.4} ry={1.3} transform="rotate(-12 3 3.5)" />
        <ellipse className="sim-gnd-patch" cx={9.5} cy={8.2} rx={1.7} ry={1} transform="rotate(20 9.5 8.2)" />
        <ellipse className="sim-gnd-patch" cx={10.5} cy={2} rx={0.9} ry={0.6} />
      </pattern>
    </defs>
  )
}

/** 바닥 무늬 한 칸 (7″): 흙 알갱이 + 테마별 무늬는 CSS가 보이고 숨긴다 */
function GroundTile() {
  const rnd = hash('ground')
  const specks: ReactNode[] = []
  for (let i = 0; i < 26; i++) {
    const x = rnd() * 7
    const y = rnd() * 7
    const r = 0.04 + rnd() * 0.09
    specks.push(<circle key={i} className={i % 3 ? 'sim-gnd-speck' : 'sim-gnd-speck-l'} cx={x} cy={y} r={r} />)
  }
  return (
    <>
      {specks}
      {/* 금 (코프룰루) */}
      <path className="sim-gnd-crack" d="M4.2 0.8l0.5 0.7-0.2 0.6 0.6 0.5M0.6 5l0.7 0.3 0.3 0.7" />
      {/* 풀포기 (아이어) */}
      <path
        className="sim-gnd-tuft"
        d="M1 5.6l0.15-0.45M1.12 5.6l0.2-0.35M0.9 5.6l-0.1-0.4M5.2 1.6l0.15-0.45M5.32 1.6l0.2-0.35M5.1 1.6l-0.1-0.4M3.6 3.9l0.12-0.4M3.7 3.9l0.2-0.3"
      />
      {/* 기름 얼룩 (정유 기지) */}
      <ellipse className="sim-gnd-oil" cx={5} cy={2.4} rx={0.9} ry={0.55} />
      <ellipse className="sim-gnd-oil" cx={1.6} cy={5.2} rx={0.5} ry={0.35} />
      {/* 돌길 (로스트 템플 배치 작례: 녹색 바닥에 바랜 판석 무늬) */}
      <path
        className="sim-gnd-flag"
        d="M0 0H7M0 2.2H3.1M3.1 2.6H7M0 4.7H4.4M4.4 4.3H7M1.6 0V2.2M4.9 0V2.6M2.4 2.2V4.7M5.8 2.6V4.3M1.2 4.7V7M3.6 4.7V7M6.1 4.3V7M4.4 4.3V4.7M3.1 2.2V2.6"
      />
      {/* 바닥 판 (연구 시설·정유 기지): 3.5″ 판 이음매 */}
      <path className="sim-gnd-plate" d="M0 0H7M0 3.5H7M0 0V7M3.5 0V7" />
    </>
  )
}

/** 판 바닥 질감 (sim-field 바로 위) */
export function TerrainGround({ w, h, id }: { w: number; h: number; id: string }) {
  return (
    <g className="sim-ground" pointerEvents="none">
      <rect x={0} y={0} width={w} height={h} fill={`url(#${id}-patch)`} />
      <rect x={0} y={0} width={w} height={h} fill={`url(#${id}-ground)`} />
    </g>
  )
}

/** svg 안에서 쓰는 무늬 id. 같은 화면에 판이 둘 있어도 겹치지 않게 */
export const useTerrainArtId = () => `sim-ta${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

/**
 * 지형 전부: 그림자 층 → 지형마다 몸통·무늬·명암·금·사다리·이름표.
 * label은 마우스를 올렸을 때 보이는 이름 (Board만 준다)
 */
export const TerrainArt = memo(function TerrainArt({
  terrain,
  id,
  flip,
  label,
  theme,
}: {
  terrain: Terrain[]
  id: string
  flip?: boolean
  /** 지형 테마 (신전 테마는 상자를 석재로, 건물에 프로토스 문양) */
  theme?: string
  label?: (t: Terrain) => ReactNode
}) {
  // 판을 180° 돌려 보면 화면 기준 빛 방향을 맞추려고 판 좌표의 방향도 뒤집는다
  const s = flip ? -1 : 1
  const lx = LIGHT.x * s
  const ly = LIGHT.y * s
  const sx = SHADOW.x * s
  const sy = SHADOW.y * s
  const temple = theme === 'lostTemple' || theme === 'aiur'
  const gem = `${id}-gem`
  return (
    <>
      <TerrainDefs id={id} />
      <g className="sim-ter-shadow" pointerEvents="none">
        {terrain.map((t) => (
          <Shadow key={t.id} t={t} sx={sx} sy={sy} />
        ))}
      </g>
      {terrain.map((tr) => {
        const mat = materialOf(tr, temple)
        const c = centroid(tr.poly)
        return (
          <g key={tr.id} className={`sim-terrain sim-terrain-${tr.look ?? tr.kind}`}>
            {(tr.kind === 'ruin' || tr.kind === 'building' || tr.look === 'rubble' || ((tr.kind === 'wall' || tr.kind === 'rock') && !tr.look) || (temple && tr.kind === 'barricade')) && (
              <clipPath id={`${id}-c${tr.id}`}>
                <path d={d(tr.look === 'rubble' ? hull(tr.poly) : tr.poly)} />
              </clipPath>
            )}
            <polygon points={pts(tr.poly)} />
            <g pointerEvents="none">
              {mat && <path className={`sim-ter-mat sim-ter-mat-${mat}`} d={d(tr.poly)} fill={`url(#${id}-${mat})`} />}
              {tr.kind === 'crates' && tr.size >= 2 && (temple ? <Slab t={tr} gem={gem} /> : <Container t={tr} />)}
              {tr.look === 'grate' && <GratePad t={tr} grate={`${id}-grate`} />}
              {tr.look === 'fans' && <Fans t={tr} />}
              {tr.look === 'pylon' && <Pylon t={tr} />}
              {theme === 'lostTemple' && tr.kind === 'wall' && !tr.look && <TempleWall t={tr} clip={`${id}-c${tr.id}`} />}
              {tr.look === 'obelisk' && <Obelisk t={tr} gem={gem} />}
              {tr.look === 'crater' && <Craters t={tr} />}
              {tr.kind === 'crates' &&
                tr.size < 2 &&
                !tr.look &&
                (tr.poly.length === 4 ? temple ? <StoneBlocks t={tr} /> : <CrateStack t={tr} /> : temple ? <Pillar t={tr} /> : <Tank t={tr} />)}
              {tr.look === 'rubble' && <Wreck t={tr} clip={`${id}-c${tr.id}`} />}
              {tr.kind === 'ruin' && <Ruin t={tr} clip={`${id}-c${tr.id}`} />}
              {((tr.kind === 'wall' && !tr.look) || (temple && tr.kind === 'barricade')) && <WallCap t={tr} clip={`${id}-c${tr.id}`} />}
              {tr.kind === 'rock' && !tr.look && <Boulder t={tr} clip={`${id}-c${tr.id}`} grad={`${id}-rock${flip ? 'f' : ''}`} />}
              {tr.kind === 'building' && <Roof t={tr} temple={temple} gem={gem} clip={`${id}-c${tr.id}`} grate={`${id}-grate`} />}
              {tr.kind === 'grass' && !tr.look && <Bush t={tr} />}
              {tr.look === 'trees' && <Trees t={tr} lx={lx} ly={ly} />}
              {((tr.kind !== 'grass' && tr.kind !== 'rock') || tr.look) && tr.look !== 'trees' ? <Bevel t={tr} lx={lx} ly={ly} /> : null}
              {crackLines(tr).map((ln, i) => (
                <polyline key={`c${i}`} className="sim-crack" points={pts(ln)} />
              ))}
            </g>
            {/* 접근 지점 (사다리): 높이를 바꾸는 곳 */}
            {(tr.ramps ?? []).map((q, i) => (
              <Ramp key={`r${i}`} q={q} />
            ))}
            {!tr.ramps && (tr.access ?? []).map((ap, i) => (
              <Access key={i} t={tr} ap={ap} id={id} temple={temple} />
            ))}
            {label && (
              <text x={c.x} y={c.y + 0.3} textAnchor="middle">
                {label(tr)}
              </text>
            )}
          </g>
        )
      })}
    </>
  )
})
