/**
 * 전술 규칙 지표 (사용자가 정한 '똑똑한 운영' 규칙이 지켜지는 비율). 학습·튜닝이 승률만 올리고
 * 이런 규칙을 깨면 안 되므로, 시험지 결과에 함께 남겨 기준 AI와 비교한다.
 * 유닛이 활성화를 마친 순간마다 그 유닛에 맞는 규칙을 본다.
 * - supportNearWard: 지원형(의무관 등)이 보호할 아군(태그) 지원 사거리 + 2″ 안 (사용자 2026-12-17)
 * - partnerNear: 다른 아군을 대상으로 써야 하는 유닛(알라라크 등)이 그 아군 곁 (사용자 2026-12-18)
 * - siegeHeld: 한 번 공성 모드로 자리 잡은 공성 전차가 계속 공성 모드인지 (사용자 2026-12-19)
 * 판에 그 아군이 없으면 세지 않는다.
 */
import { partnerNeed } from '../engine/ai'
import { alive, unitDist } from '../engine/geometry'
import { roleOf } from '../engine/roles'
import type { Game, Unit } from '../engine/types'

export type GuardName = 'supportNearWard' | 'partnerNear' | 'siegeHeld'
export type GuardTally = Record<GuardName, { ok: number; n: number }>

export const emptyGuards = (): GuardTally => ({ supportNearWard: { ok: 0, n: 0 }, partnerNear: { ok: 0, n: 0 }, siegeHeld: { ok: 0, n: 0 } })

const friendsOf = (g: Game, u: Unit) => g.units.filter((f) => f.uid !== u.uid && f.side === u.side && f.onField && alive(f))
const hasTag = (u: Unit, tag?: string | null) => !tag || u.card.tags.some((t) => t.name === tag)

/** 상태를 차례로 받아 tally에 더하는 검사기 */
export function guardChecker(tally: GuardTally): (g: Game) => void {
  const prev = new Map<string, boolean>()
  const sieged = new Set<string>()
  return (g) => {
    for (const u of g.units) {
      const inSiege = !!u.statuses?.includes('SIEGE MODE')
      if (inSiege) sieged.add(u.uid)
      const was = prev.get(u.uid)
      prev.set(u.uid, u.activated)
      if (!u.activated || was !== false || !u.onField || !alive(u)) continue
      if (sieged.has(u.uid)) {
        tally.siegeHeld.n++
        if (inSiege) tally.siegeHeld.ok++
      }
      const role = roleOf(u.card)
      if (role.role === 'support') {
        const wards = friendsOf(g, u).filter((f) => hasTag(f, role.tag) && roleOf(f.card).role !== 'support')
        if (wards.length) {
          tally.supportNearWard.n++
          if (wards.some((f) => unitDist(u, f) <= role.range + 2 + 1e-6)) tally.supportNearWard.ok++
        }
      }
      const need = partnerNeed(u)
      if (need) {
        const ps = friendsOf(g, u).filter((f) => hasTag(f, need.tag))
        if (ps.length) {
          tally.partnerNear.n++
          if (ps.some((f) => unitDist(u, f) <= need.range + 1e-6)) tally.partnerNear.ok++
        }
      }
    }
  }
}
