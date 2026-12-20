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
  /** via: 한 활성화에서 여러 번 움직였으면 (번개 질주 두 번째 돌격 등) 그 사이 자리들, 차례대로 */
  moves: { uid: string; from: Model[]; to: Model[]; via?: Model[][] }[]
  /** 판에서 사라진 모형 (유닛, 자리) */
  lost: { uid: string; m: Model }[]
  /** 예비 병력으로 돌아간 모형 (8.5.5). 죽은 게 아니라 판에서 잠시 빠진 것 */
  left?: { uid: string; m: Model }[]
  attacks: RecentAttack[]
  lines: LogEntry[]
}

export interface ActivationSnapshot {
  seq: number
  logLen: number
  pos: Map<string, Model[]>
  /** 활성화 동안 판에 보인 자리들 (처음 자리 다음부터). 한 활성화에 두 번 움직인 길을 따로 그리려고 */
  seen: Map<string, Model[][]>
  activated: Set<string>
  attacks: RecentAttack[]
}

export function snapshot(game: Game): ActivationSnapshot {
  return {
    seq: game.actSeq ?? 0,
    logLen: game.log.length,
    pos: new Map(game.units.filter((u) => u.onField).map((u) => [u.uid, u.models])),
    seen: new Map(),
    activated: new Set(game.units.filter((u) => u.activated).map((u) => u.uid)),
    attacks: [],
  }
}

const same = (a: Model[], b: Model[]) =>
  a.length === b.length && a.every((m) => {
    const n = b.find((x) => x.id === m.id)
    return !!n && Math.hypot(n.x - m.x, n.y - m.y) < 0.05
  })

/** 활성화 중간에 판이 바뀔 때마다: 움직인 유닛의 새 자리를 적어 둔다 */
export function noteStep(s: ActivationSnapshot, game: Game) {
  for (const u of game.units) {
    if (!u.onField || !u.models.length) continue
    const start = s.pos.get(u.uid)
    if (!start) continue
    const list = s.seen.get(u.uid) ?? []
    const last = list[list.length - 1] ?? start
    const kept = last.filter((m) => u.models.some((n) => n.id === m.id))
    if (!kept.length || same(kept, u.models.filter((n) => kept.some((m) => m.id === n.id)))) continue
    list.push(u.models)
    s.seen.set(u.uid, list)
  }
}

/** 활성화가 끝났을 때 시작 시점과 비교해 직전 행동을 만든다. 바뀐 게 없으면 null */
export function diffActivation(s: ActivationSnapshot, game: Game): RecentAction | null {
  const moves: RecentAction['moves'] = []
  const lost: RecentAction['lost'] = []
  const left: NonNullable<RecentAction['left']> = []
  for (const u of game.units) {
    const from = s.pos.get(u.uid)
    const to = u.onField && alive(u) ? u.models : []
    if (from && to.length) {
      const kept = from.filter((m) => to.some((n) => n.id === m.id))
      if (!same(kept, to.filter((n) => kept.some((m) => m.id === n.id)))) {
        const steps = s.seen.get(u.uid) ?? []
        // 마지막으로 본 자리가 끝 자리면 빼고, 나머지가 사이 자리
        const via = (steps.length && same(steps[steps.length - 1].filter((m) => to.some((n) => n.id === m.id)), to) ? steps.slice(0, -1) : steps).filter((v) => v.some((m) => to.some((n) => n.id === m.id)))
        moves.push({ uid: u.uid, from: kept, to, ...(via.length ? { via } : {}) })
      }
    } else if (!from && to.length) moves.push({ uid: u.uid, from: [], to })
    // 판을 떠났어도 모형이 남아 있으면 예비로 돌아간 것 (빨간 ×가 아니라 따로 그린다)
    const away = !u.onField && alive(u)
    if (from) for (const m of from) if (!to.some((n) => n.id === m.id)) (away && u.models.some((n) => n.id === m.id) ? left : lost).push({ uid: u.uid, m })
  }
  const lines = game.log.slice(s.logLen)
  const unit = game.units.find((u) => u.activated && !s.activated.has(u.uid))?.uid ?? null
  // 패스·단계 넘김처럼 유닛이 활성화하지 않았고 판에 변화도 없으면 직전 행동을 바꾸지 않는다
  if (!moves.length && !lost.length && !left.length && !s.attacks.length && !unit) return null
  const side = unit ? game.units.find((u) => u.uid === unit)!.side : (lines.find((l) => l.side)?.side ?? null)
  return { seq: s.seq, side, unit, moves, lost, ...(left.length ? { left } : {}), attacks: s.attacks, lines }
}

export type AiSpeed = 'slow' | 'normal' | 'fast' | 'step'
export const AI_DELAY: Record<AiSpeed, number> = { slow: 1600, normal: 650, fast: 150, step: 650 }

