import { CONTROL_RANGE } from './game'
import { isEngaged, speedOf } from './geometry'
import { hasStatus } from './abilities'
import { aiParam } from './aiParams'
import type { Game, Side, Unit } from './types'

/**
 * 이동 단계에 놓고 나중에 터지는 것(파괴 드론·부식성 담즙: 공세 단계 끝, 담즙 폭탄: 부패주둥이의 공세 사격)이
 * 이 적을 실제로 맞힐 가능성 (0~1). 사용자 2026-12-19: 아직 안 움직인 적 옆에 놓아 봤자 적당히 비켜서면 그만이니
 * 이번 단계에 이미 움직인(활성화한) 적 옆에 놓는다.
 * - 교전 중, 움직이지 못함(구조물·공성 모드): 못 비킨다
 * - 이동 단계에 이미 활성화: 공세 단계에 질주로 비킬 수는 있지만 그 대신 공격을 버려야 한다
 * - 공세 단계에 이미 활성화: 공세 끝까지 못 움직인다
 * - 아직 활성화하지 않음: 공짜로 자리를 고쳐 잡는다 (마커를 지키는 중이면 조금 덜)
 */
export function stuckFactor(g: Game, x: Unit, aimer: Side): number {
  const engaged = isEngaged(g, x)
  const onMarker = g.config.markers.some((m) => x.models.some((mm) => Math.hypot(mm.x - m.x, mm.y - m.y) - x.r <= CONTROL_RANGE))
  // 예전 기준 (손잡이 끔): 교전 1, 마커 0.8, 그 밖 0.5
  if (!aiParam(aimer, 'stuckAim')) return engaged ? 1 : onMarker ? 0.8 : 0.5
  if (engaged || speedOf(x, g) === null || hasStatus(x, 'SIEGE MODE')) return 1
  if (x.activated) return g.phase === 'assault' ? 1 : 0.9
  if (g.phase === 'assault') return onMarker ? 0.8 : 0.6
  return onMarker ? 0.55 : 0.3
}
