import { useEffect, useId, useState } from 'react'
import { creepCircles, type Game, type Pt } from '../engine'

/** 가장자리 울퉁불퉁함 (인치, ±). 규칙 범위는 그대로이고 그림만 살짝 들쭉날쭉하고 천천히 일렁인다 */
const WOBBLE = 0.2
const STEPS = 96

/** 원 하나를 가장자리가 울퉁불퉁하고 조금 일렁이는 다각형으로 (선명한 경계, 흐림 없음) */
function wobblyPath(c: { x: number; y: number; r: number }, i: number, t: number): string {
  const ph = i * 1.7
  // 둘레 길이에 맞춰 혹 개수를 정해 원 크기와 상관없이 혹 크기가 비슷하게
  const n = Math.max(6, Math.round((2 * Math.PI * c.r) / 2.2))
  let d = ''
  for (let k = 0; k < STEPS; k++) {
    const a = (k / STEPS) * Math.PI * 2
    const v = 0.5 * Math.sin(n * a + ph + t) + 0.3 * Math.sin(Math.round(n * 1.7 + 1) * a - ph * 1.3 - 0.8 * t) + 0.2 * Math.sin(Math.round(n * 0.45 + 1) * a + ph * 0.7 + 0.5 * t)
    const r = Math.max(0, c.r + WOBBLE * v)
    d += `${k ? 'L' : 'M'}${(c.x + r * Math.cos(a)).toFixed(3)} ${(c.y + r * Math.sin(a)).toFixed(3)}`
  }
  return d + 'Z'
}

/** 고지대 지붕 가장자리에서 점막이 물러나는 평균 거리 (인치). 지붕 테두리가 보이게 */
const ROOF_INSET = 0.45

/** 지붕 테두리를 따라 가며 바깥·안쪽으로 조금씩 들쭉날쭉한 닫힌 선 (이 선을 굵게 지워 점막 가장자리를 울퉁불퉁하게) */
function lumpyRing(poly: Pt[], seed: number): string {
  let s = 0
  let d = ''
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (len < 1e-6) continue
    const nx = -(b.y - a.y) / len
    const ny = (b.x - a.x) / len
    const n = Math.max(1, Math.ceil(len / 0.2))
    for (let k = 0; k < n; k++) {
      const f = k / n
      const u = s + f * len
      const v = WOBBLE * (0.6 * Math.sin((u / 2.2) * Math.PI * 2 + seed) + 0.4 * Math.sin((u / 1.3) * Math.PI * 2 - seed * 1.7))
      d += `${d ? 'L' : 'M'}${(a.x + (b.x - a.x) * f + nx * v).toFixed(3)} ${(a.y + (b.y - a.y) * f + ny * v).toFixed(3)}`
    }
    s += len
  }
  return d + 'Z'
}

/** 일렁임 시계 (0.1초마다, 움직임 줄이기 설정이면 멈춤) */
function useWobbleClock(on: boolean): number {
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!on || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const t0 = performance.now()
    const h = window.setInterval(() => setT(((performance.now() - t0) / 1000) * 1.4), 100)
    return () => window.clearInterval(h)
  }, [on])
  return t
}

/**
 * 점막: 모든 점막 근원(점막 종양, 점막 생성원 모형)의 6″ 범위를 하나로 합친 도형에 점막 무늬를 입힌다.
 * 테두리 선·흐림 없이 가장자리를 울퉁불퉁한 경계로 자르고, 아주 살짝 일렁인다 (사용자 2026-12-22).
 * part='ground'는 지형 그림 밑(땅)에, part='high'는 지형 그림 위에서 고지대 지붕 안에만, 지붕 테두리에서 울퉁불퉁하게 물러나게 그린다.
 * 범위는 규칙(creepCircles)과 같다.
 */
export function CreepLayer({ game, part }: { game: Game; part: 'ground' | 'high' }) {
  const raw = useId().replace(/:/g, '')
  const id = `sim-creep-${raw}`
  const cs = creepCircles(game)
  const high = part === 'high' ? (game.config.terrain ?? []).filter((tr) => tr.top) : []
  const show = cs.length > 0 && (part === 'ground' || high.length > 0)
  const t = useWobbleClock(show)
  if (!show) return null
  const { w, h } = game.config.board
  return (
    <g className="sim-creep" pointerEvents="none" mask={part === 'high' ? `url(#${id}-hm)` : undefined}>
      <defs>
        {part === 'high' && (
          <mask id={`${id}-hm`} maskUnits="userSpaceOnUse" x={-10} y={-10} width={w + 20} height={h + 20}>
            {high.map((tr, i) => (
              <g key={tr.id}>
                <polygon points={tr.poly.map((p) => `${p.x},${p.y}`).join(' ')} fill="white" />
                <path d={lumpyRing(tr.poly, i * 2.3)} fill="none" stroke="black" strokeWidth={ROOF_INSET * 2} strokeLinejoin="round" />
              </g>
            ))}
          </mask>
        )}
        <clipPath id={`${id}-c`}>
          <path d={cs.map((c, i) => wobblyPath(c, i, t)).join('')} fillRule="nonzero" />
        </clipPath>
        {/* 큰 무늬: 혈관처럼 갈라지는 줄기와 혹 */}
        <pattern id={`${id}-p1`} patternUnits="userSpaceOnUse" width={7} height={7} patternTransform="rotate(13)">
          <rect width={7} height={7} className="sim-creep-base" />
          <path
            className="sim-creep-vein"
            d="M-0.2 1.1 C0.9 0.8 1.5 2.0 2.6 1.7 S4.2 0.5 5.4 1.3 S6.6 1.6 7.2 1.1 M2.6 1.7 C2.9 2.9 2.1 3.8 2.9 4.9 S3.6 6.6 3.3 7.2 M2.9 4.9 C4.0 4.4 4.9 5.3 5.8 4.7 S6.7 4.2 7.2 4.5 M-0.2 4.5 C0.5 4.1 1.0 4.9 1.6 5.6 S1.7 6.6 2.1 7.2 M1.2 -0.2 C1.4 0.4 1.1 0.8 1.6 1.4 M5.4 1.3 C5.6 2.3 5.0 3.0 5.5 3.6"
          />
          <path className="sim-creep-vein sim-creep-vein-thin" d="M4.2 0.6 C4.4 1.6 4.0 2.4 4.4 3.1 M0.7 2.5 C1.3 2.9 1.0 3.5 1.6 3.9 M5.8 4.7 C6.1 5.6 5.6 6.2 6.0 7.0 M3.9 5.8 C4.5 6.2 4.4 6.6 4.9 6.9 M0.4 6.0 C0.9 6.3 1.0 6.6 1.6 5.6" />
          <ellipse className="sim-creep-bump" cx={2.6} cy={1.7} rx={0.34} ry={0.25} />
          <ellipse className="sim-creep-bump" cx={2.9} cy={4.9} rx={0.27} ry={0.21} />
          <ellipse className="sim-creep-bump" cx={4.4} cy={3.1} rx={0.17} ry={0.13} />
          <ellipse className="sim-creep-bump" cx={0.8} cy={3.2} rx={0.21} ry={0.16} />
          <ellipse className="sim-creep-bump" cx={5.5} cy={3.6} rx={0.24} ry={0.18} />
          <ellipse className="sim-creep-bump" cx={1.6} cy={5.6} rx={0.15} ry={0.12} />
          <ellipse className="sim-creep-bump" cx={6.1} cy={6.3} rx={0.2} ry={0.15} />
          <circle className="sim-creep-pore" cx={1.5} cy={2.6} r={0.08} />
          <circle className="sim-creep-pore" cx={3.7} cy={3.6} r={0.06} />
          <circle className="sim-creep-pore" cx={4.6} cy={0.4} r={0.07} />
          <circle className="sim-creep-pore" cx={0.4} cy={0.6} r={0.05} />
          <circle className="sim-creep-pore" cx={4.6} cy={6.0} r={0.06} />
          <circle className="sim-creep-pore" cx={6.5} cy={2.6} r={0.05} />
        </pattern>
        {/* 작은 무늬: 다른 크기·각도로 겹쳐 되풀이가 덜 보이게 */}
        <pattern id={`${id}-p2`} patternUnits="userSpaceOnUse" width={4.3} height={4.3} patternTransform="rotate(41)">
          <path className="sim-creep-blot" d="M0.4 0.5 C0.9 0.2 1.4 0.6 1.2 1.0 S0.5 1.4 0.4 0.5 Z M2.1 2.0 C2.6 1.8 3.0 2.3 2.7 2.7 S1.9 2.6 2.1 2.0 Z" />
          <path className="sim-creep-vein sim-creep-vein-thin" d="M1.2 1.0 C1.6 1.4 1.8 1.6 2.1 2.0 M2.7 2.7 C2.9 3.0 3.2 3.1 3.4 3.4" />
        </pattern>
      </defs>
      <g clipPath={`url(#${id}-c)`}>
        <rect x={0} y={0} width={w} height={h} fill={`url(#${id}-p1)`} />
        <rect x={0} y={0} width={w} height={h} fill={`url(#${id}-p2)`} />
      </g>
    </g>
  )
}
