import { memo, useId, type ReactNode } from 'react'
import { accessOutline, crackLines, type Pt, type Terrain } from '../engine'

/*
 * 지형 그림 (사용자 2026-12-20 "지도가 밋밋하다"): 규칙에 쓰는 발자국(poly)은 그대로 두고 겉모양만 꾸민다.
 * - 그림자: 높이(크기)만큼 오른쪽 아래로 드리운다. 판을 뒤집어 보면(flip) 화면 기준으로 같은 쪽에 드리우게 방향도 뒤집는다
 * - 모서리 명암: 빛이 왼쪽 위에서 온다고 보고 그쪽 모서리는 밝게, 반대쪽은 어둡게
 * - 재질 무늬: 건물 금속 지붕, 벽 콘크리트, 상자 판자, 바리케이드 경고 줄무늬, 바위 각진 면, 부쉬 잎, 폐허 벽돌, 잔해 자갈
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
  switch (t.kind) {
    case 'building':
      return t.top ? 0.6 + 0.2 * t.size : 0.9
    case 'wall':
      return 0.7
    case 'ruin':
      return 0.6
    case 'rock':
      return t.size >= 2 ? 0.75 : 0.3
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
function materialOf(t: Terrain): string | null {
  if (t.look === 'cracked' || t.look === 'debris') return 'concrete'
  if (t.look === 'rubble') return 'pebbles'
  switch (t.kind) {
    case 'building':
      return 'metal'
    case 'wall':
      return 'concrete'
    case 'ruin':
      return 'bricks'
    case 'crates':
      return 'crate'
    case 'barricade':
      return 'hazard'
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

/** 바위: 가운데(빛 쪽으로 조금 치우친 꼭대기)에서 모서리로 나눈 각진 면 */
function RockFacets({ t, lx, ly }: { t: Terrain; lx: number; ly: number }) {
  const c = centroid(t.poly)
  const r = Math.max(...t.poly.map((p) => Math.hypot(p.x - c.x, p.y - c.y)))
  const top = { x: c.x + lx * r * 0.18, y: c.y + ly * r * 0.18 }
  const ccw = area2(t.poly) > 0
  return (
    <>
      {t.poly.map((a, i) => {
        const b = t.poly[(i + 1) % t.poly.length]
        const L = Math.hypot(b.x - a.x, b.y - a.y) || 1
        const nx = ccw ? (b.y - a.y) / L : -(b.y - a.y) / L
        const ny = ccw ? -(b.x - a.x) / L : (b.x - a.x) / L
        const dot = nx * lx + ny * ly
        return (
          <path
            key={i}
            d={d([top, a, b])}
            className={dot > 0 ? 'sim-ter-facet-lit' : 'sim-ter-facet-dim'}
            fillOpacity={Math.abs(dot) * (dot > 0 ? 0.22 : 0.38)}
          />
        )
      })}
      {t.poly.map((a, i) => (
        <line key={`r${i}`} className="sim-ter-ridge" x1={top.x} y1={top.y} x2={a.x} y2={a.y} />
      ))}
    </>
  )
}

/** 건물 지붕: 안쪽 난간 테두리 + 환기구 몇 개 (id로 정해지는 자리) */
function Roof({ t }: { t: Terrain }) {
  const c = centroid(t.poly)
  const rIn = Math.min(
    ...t.poly.map((p, i) => {
      const q = t.poly[(i + 1) % t.poly.length]
      const L = Math.hypot(q.x - p.x, q.y - p.y) || 1
      return Math.abs((q.x - p.x) * (c.y - p.y) - (q.y - p.y) * (c.x - p.x)) / L
    }),
  )
  const k = Math.max(0.5, 1 - 0.45 / Math.max(rIn, 0.6))
  const inner = t.poly.map((p) => ({
    x: c.x + (p.x - c.x) * k,
    y: c.y + (p.y - c.y) * k,
  }))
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
      <path className="sim-ter-parapet" d={d(inner)} />
      {vents}
    </>
  )
}

/** 부쉬: 테두리를 따라 잎 덩어리를 겹쳐 그린다 (발자국이 가는 X자 두 가닥이라 무늬만으로는 안 보인다) */
function Leaves({ t }: { t: Terrain }) {
  const rnd = hash(t.id)
  const out: ReactNode[] = []
  t.poly.forEach((a, i) => {
    const b = t.poly[(i + 1) % t.poly.length]
    const L = Math.hypot(b.x - a.x, b.y - a.y)
    const n = Math.max(1, Math.round(L / 0.26))
    for (let j = 0; j < n; j++) {
      const f = (j + rnd() * 0.6) / n
      const x = a.x + (b.x - a.x) * f
      const y = a.y + (b.y - a.y) * f
      const r = 0.15 + rnd() * 0.09
      const tone = rnd()
      out.push(<circle key={`${i}-${j}`} className={tone < 0.4 ? 'sim-ter-leaf-d' : 'sim-ter-leaf-l'} cx={x} cy={y} r={r} />)
      if (tone > 0.75) out.push(<circle key={`${i}-${j}h`} className="sim-ter-leaf-hi" cx={x - 0.06} cy={y - 0.07} r={r * 0.4} />)
    }
  })
  return <g className="sim-ter-bush">{out}</g>
}

/** 무늬 정의. 한 svg에 한 번 */
function TerrainDefs({ id }: { id: string }) {
  return (
    <defs>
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
      <pattern id={`${id}-crate`} patternUnits="userSpaceOnUse" width={1} height={1}>
        <rect className="sim-ter-plank" x={0.04} y={0.04} width={0.92} height={0.92} />
        <path className="sim-ter-seam" d="M0.04 0.35H0.96M0.04 0.65H0.96" />
        <path className="sim-ter-brace" d="M0.1 0.1L0.9 0.9" />
      </pattern>
      <pattern id={`${id}-hazard`} patternUnits="userSpaceOnUse" width={0.7} height={0.7} patternTransform="rotate(45)">
        <rect className="sim-ter-stripe" x={0} y={0} width={0.35} height={0.7} />
      </pattern>
      <pattern id={`${id}-bricks`} patternUnits="userSpaceOnUse" width={1.2} height={0.8}>
        <path className="sim-ter-seam" d="M0 0H1.2M0 0.4H1.2M0.3 0V0.4M0.9 0.4V0.8" />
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
}: {
  terrain: Terrain[]
  id: string
  flip?: boolean
  label?: (t: Terrain) => ReactNode
}) {
  // 판을 180° 돌려 보면 화면 기준 빛 방향을 맞추려고 판 좌표의 방향도 뒤집는다
  const s = flip ? -1 : 1
  const lx = LIGHT.x * s
  const ly = LIGHT.y * s
  const sx = SHADOW.x * s
  const sy = SHADOW.y * s
  return (
    <>
      <TerrainDefs id={id} />
      <g className="sim-ter-shadow" pointerEvents="none">
        {terrain.map((t) => (
          <Shadow key={t.id} t={t} sx={sx} sy={sy} />
        ))}
      </g>
      {terrain.map((tr) => {
        const mat = materialOf(tr)
        const c = centroid(tr.poly)
        return (
          <g key={tr.id} className={`sim-terrain sim-terrain-${tr.look ?? tr.kind}`}>
            <polygon points={pts(tr.poly)} />
            <g pointerEvents="none">
              {mat && <path className={`sim-ter-mat sim-ter-mat-${mat}`} d={d(tr.poly)} fill={`url(#${id}-${mat})`} />}
              {tr.kind === 'rock' && !tr.look && <RockFacets t={tr} lx={lx} ly={ly} />}
              {tr.kind === 'building' && <Roof t={tr} />}
              {tr.kind === 'grass' && !tr.look && <Leaves t={tr} />}
              {tr.kind !== 'grass' || tr.look ? <Bevel t={tr} lx={lx} ly={ly} /> : null}
              {crackLines(tr).map((ln, i) => (
                <polyline key={`c${i}`} className="sim-crack" points={pts(ln)} />
              ))}
            </g>
            {/* 접근 지점 (사다리): 높이를 바꾸는 곳 */}
            {(tr.access ?? []).map((ap, i) => (
              <path
                key={i}
                className="sim-access"
                d={`M${accessOutline(tr, ap)
                  .map((p) => `${p.x},${p.y}`)
                  .join('L')}Z`}
              />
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
