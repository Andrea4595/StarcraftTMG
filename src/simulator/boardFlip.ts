import type { GameConfig, Side } from '../engine'

/** 한 쪽 영향권의 세로 가운데 (위아래 끝 사이) */
function zoneMidY(config: Pick<GameConfig, 'zones'>, s: Side): number | null {
  const ys = config.zones?.filter((z) => z.side === s).flatMap((z) => z.poly.map(([, y]) => y)) ?? []
  return ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : null
}

/**
 * 친구와 대전에서 판을 180° 돌려 볼지: 내 영향권(진입 경계)이 상대보다 아래에 오게 한다.
 * 전개 카드마다 청색 영향권이 위에 있기도 해서 (차 평원·버려진 야영지 등) 적색만 돌리면 둘 다 자기 쪽이 위로 보인다.
 * 두 영향권 높이가 같으면 (왼쪽·오른쪽 끝) 예전처럼 적색만 돌린다. 늘 둘 중 한 사람만 돌린다.
 */
export function boardFlipFor(config: Pick<GameConfig, 'zones'> | undefined, me: Side): boolean {
  const a = config && zoneMidY(config, 'A')
  const b = config && zoneMidY(config, 'B')
  if (a == null || b == null || Math.abs(a - b) < 1) return me === 'B'
  const aTop = a < b
  return me === 'A' ? aTop : !aTop
}
