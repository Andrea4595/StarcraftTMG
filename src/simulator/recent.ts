/** 직전 활성화 기록: 활성화 시작 때 찍은 상태와 끝난 뒤를 비교한다 */
import { alive, type Game, type LogEntry, type Model, type Side } from '../engine'

export interface RecentAttack {
  attacker: string
  target: string
  damage: number
  removed: number
  kind: string
}

export interface RecentAction {
  seq: number
  side: Side | null
  /** 이번에 활성화를 마친 유닛 */
  unit: string | null
  moves: { uid: string; from: Model[]; to: Model[] }[]
  /** 판에서 사라진 모형 (유닛, 자리) */
  lost: { uid: string; m: Model }[]
  attacks: RecentAttack[]
  lines: LogEntry[]
}

export interface ActivationSnapshot {
  seq: number
  logLen: number
  pos: Map<string, Model[]>
  activated: Set<string>
  attacks: RecentAttack[]
}

export function snapshot(game: Game): ActivationSnapshot {
  return {
    seq: game.actSeq ?? 0,
    logLen: game.log.length,
    pos: new Map(game.units.filter((u) => u.onField).map((u) => [u.uid, u.models])),
    activated: new Set(game.units.filter((u) => u.activated).map((u) => u.uid)),
    attacks: [],
  }
}

const same = (a: Model[], b: Model[]) =>
  a.length === b.length && a.every((m) => {
    const n = b.find((x) => x.id === m.id)
    return !!n && Math.hypot(n.x - m.x, n.y - m.y) < 0.05
  })

/** 활성화가 끝났을 때 시작 시점과 비교해 직전 행동을 만든다. 바뀐 게 없으면 null */
export function diffActivation(s: ActivationSnapshot, game: Game): RecentAction | null {
  const moves: RecentAction['moves'] = []
  const lost: RecentAction['lost'] = []
  for (const u of game.units) {
    const from = s.pos.get(u.uid)
    const to = u.onField && alive(u) ? u.models : []
    if (from && to.length) {
      const kept = from.filter((m) => to.some((n) => n.id === m.id))
      if (!same(kept, to.filter((n) => kept.some((m) => m.id === n.id)))) moves.push({ uid: u.uid, from: kept, to })
    } else if (!from && to.length) moves.push({ uid: u.uid, from: [], to })
    if (from) for (const m of from) if (!to.some((n) => n.id === m.id)) lost.push({ uid: u.uid, m })
  }
  const lines = game.log.slice(s.logLen)
  const unit = game.units.find((u) => u.activated && !s.activated.has(u.uid))?.uid ?? null
  // 패스·단계 넘김처럼 유닛이 활성화하지 않았고 판에 변화도 없으면 직전 행동을 바꾸지 않는다
  if (!moves.length && !lost.length && !s.attacks.length && !unit) return null
  const side = unit ? game.units.find((u) => u.uid === unit)!.side : (lines.find((l) => l.side)?.side ?? null)
  return { seq: s.seq, side, unit, moves, lost, attacks: s.attacks, lines }
}

export type AiSpeed = 'slow' | 'normal' | 'fast' | 'step'
export const AI_DELAY: Record<AiSpeed, number> = { slow: 1600, normal: 650, fast: 150, step: 650 }

