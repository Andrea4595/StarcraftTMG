import { useId } from 'react'
import { creepCircles, type Game } from '../engine'

/**
 * 점막: 모든 점막 근원(점막 종양, 점막 생성원 모형)의 6″ 범위를 하나로 합친 도형에 점막 무늬를 입힌다.
 * 합친 모양은 원들의 clipPath로 만들고, 가장자리는 "다른 원 안쪽이 아닌 곳"만 남긴 띠로 그려
 * 원끼리 겹친 자리에는 선이 생기지 않는다. 범위는 규칙(creepCircles)과 똑같다.
 */
export function CreepLayer({ game }: { game: Game }) {
  const raw = useId().replace(/:/g, '')
  const id = `sim-creep-${raw}`
  const cs = creepCircles(game)
  if (!cs.length) return null
  const { w, h } = game.config.board
  const circles = (shrink = 0, fill?: string) => cs.map((c, i) => <circle key={i} cx={c.x} cy={c.y} r={Math.max(0, c.r - shrink)} fill={fill} />)
  // 가장자리 띠: 두께 bw, 합친 도형 안쪽에서 경계를 따라간다
  const band = (bw: number, cls: string) => (
    <g mask={`url(#${id}-m${String(bw).replace('.', '')})`} clipPath={`url(#${id}-c)`}>
      {cs.map((c, i) => (
        <circle key={i} className={cls} cx={c.x} cy={c.y} r={c.r} strokeWidth={bw * 2} />
      ))}
    </g>
  )
  const bandMask = (bw: number) => (
    <mask id={`${id}-m${String(bw).replace('.', '')}`} maskUnits="userSpaceOnUse" x={-10} y={-10} width={w + 20} height={h + 20}>
      <rect x={-10} y={-10} width={w + 20} height={h + 20} fill="white" />
      {circles(bw, 'black')}
    </mask>
  )
  return (
    <g className="sim-creep" pointerEvents="none">
      <defs>
        <clipPath id={`${id}-c`}>{circles()}</clipPath>
        {bandMask(0.18)}
        {bandMask(0.7)}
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
      {band(0.7, 'sim-creep-glow')}
      {band(0.18, 'sim-creep-rim')}
    </g>
  )
}
