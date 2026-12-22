import type { PickZone } from '../engine/abilities'

/** 선분 하나를 r만큼 넓힌 모양 (점이면 원) */
function Cap({ c, grow = 0, ...rest }: { c: PickZone[number]; grow?: number } & React.SVGProps<SVGElement>) {
  const r = c.r + grow
  if (c.a.x === c.b.x && c.a.y === c.b.y) return <circle cx={c.a.x} cy={c.a.y} r={r} {...(rest as React.SVGProps<SVGCircleElement>)} />
  return <line x1={c.a.x} y1={c.a.y} x2={c.b.x} y2={c.b.y} strokeWidth={2 * r} strokeLinecap="round" {...(rest as React.SVGProps<SVGLineElement>)} />
}

/**
 * 놓을 수 있는 영역 (점막 확산: 진입 경계·점막 종양 6″ 안): 합친 한 덩어리를 밝게 칠하고 바깥 테두리만 긋는다.
 * 점막 위에 그려서 점막과 섞이지 않게 한다. 글자는 없다 (놓일 자리 고스트가 이름을 단다). pad: 놓을 토큰 반지름
 */
export function PickZoneArea({ zone, pad, w, h }: { zone: PickZone; pad: number; w: number; h: number }) {
  if (!zone.length) return null
  const caps = zone.map((c) => ({ ...c, r: c.r + pad }))
  return (
    <g className="sim-pick-zone" pointerEvents="none" clipPath="url(#sim-pick-zone-clip)">
      <clipPath id="sim-pick-zone-clip">
        <rect x={0} y={0} width={w} height={h} />
      </clipPath>
      <g className="sim-pick-zone-fill">
        {caps.map((c, i) => (
          <Cap key={i} c={c} />
        ))}
      </g>
      <mask id="sim-pick-zone-m">
        <rect x={-10} y={-10} width={w + 20} height={h + 20} fill="black" />
        {caps.map((c, i) => (
          <Cap key={i} c={c} grow={0.09} fill="white" stroke="white" />
        ))}
        {caps.map((c, i) => (
          <Cap key={`in${i}`} c={c} fill="black" stroke="black" />
        ))}
      </mask>
      <rect className="sim-pick-zone-ring" x={-10} y={-10} width={w + 20} height={h + 20} mask="url(#sim-pick-zone-m)" />
    </g>
  )
}
