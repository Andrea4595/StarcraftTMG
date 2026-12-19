/**
 * 시뮬레이터가 Firebase Storage에 올린 게임 기록(engine-logs/…json)을 BattleTrace로 바꾼다.
 * 실제로 사람이 둔 판도 자동 대전과 같은 지표로 볼 수 있게 한다.
 */
import { roleOf } from '../engine/roles'
import type { UnitCard } from '../types'
import type { Side } from '../engine/types'
import { squadTierIndex } from '../engine/game'
import { RACE_DATA } from '../simulator/races'
import type { BattleTrace, TraceUnit } from './trace'

/** 기록 파일의 형태 중 여기서 읽는 부분 (gameRecord.ts의 GameRecord) */
export interface RecordLike {
  id: string
  finished: boolean
  setup: { missionId: string; presetId: string; units: { side: Side; card: string; models: number; upgrades: string[] }[] }
  config: { players: Record<Side, { race: string }> }
  decisions: { round: number; phase: string; side: Side; plan: Record<string, unknown>; options: { plan: Record<string, unknown> }[] }[]
  attacks: Record<string, unknown>[]
  vp: Record<Side, number> | null
  vpLog: { round: number; side: Side; vp: number; en: string }[] | null
  units: { uid: string; side: Side; card: string; models: number; damage: number; onField: boolean }[]
}

const cardOf = (id: string): UnitCard | undefined => RACE_DATA.flatMap((r) => r.units).find((u) => u.id === id)

export function traceUnit(uid: string, side: Side, card: UnitCard, models: number, upgradeCost = 0): TraceUnit {
  const tier = card.squad[Math.max(0, squadTierIndex(card.squad, models))]
  return {
    uid,
    side,
    cardId: card.id,
    name: card.name,
    models,
    cost: (tier?.pts ?? 0) + upgradeCost,
    supply: tier?.supply ?? 0,
    actives: card.abilities.filter((a) => a.kind === 'rule' && a.type === 'Active').map((a) => a.id),
    weapons: card.abilities.filter((a) => a.kind === 'weapon').map((a) => a.id),
    hp: card.stat.hp,
    role: roleOf(card).role,
  }
}

const abilityOf = (plan: Record<string, unknown>): { unit?: string; ability?: string } => {
  const o = plan.option as { id?: string } | undefined
  if (!o?.id) return {}
  const [unit, ability] = o.id.split(':')
  return { unit, ability }
}

export function traceFromRecord(rec: RecordLike): BattleTrace {
  const count: Record<string, number> = {}
  const units: TraceUnit[] = []
  for (const s of rec.setup.units) {
    const card = cardOf(s.card)
    if (!card) continue
    const key = `${s.side}-${card.id}`
    count[key] = (count[key] ?? 0) + 1
    units.push(traceUnit(count[key] > 1 ? `${key}-${count[key]}` : key, s.side, card, s.models))
  }
  const onFieldEver = new Set<string>()
  for (const d of rec.decisions) if (d.plan.kind === 'deploy' && typeof d.plan.unit === 'string') onFieldEver.add(d.plan.unit)
  for (const u of rec.units) if (u.onField) onFieldEver.add(u.uid)
  const vp = rec.vp ?? { A: 0, B: 0 }
  const lastRound = Math.max(1, ...rec.decisions.map((d) => d.round), ...(rec.vpLog ?? []).map((v) => v.round))
  return {
    id: rec.id,
    missionId: rec.setup.missionId,
    deploymentId: rec.setup.presetId.startsWith('deploy:') ? rec.setup.presetId.slice(7) : undefined,
    races: { A: String(rec.config.players.A.race), B: String(rec.config.players.B.race) },
    units,
    attacks: rec.attacks.map((a) => ({
      round: Number(a.round ?? 0),
      phase: String(a.phase ?? ''),
      kind: a.kind as 'ranged' | 'melee' | 'impact',
      attacker: String(a.attacker),
      target: String(a.target),
      weapon: (a.weapon as string | null) ?? null,
      damage: Number(a.totalDamage ?? 0),
      removed: Number(a.removed ?? 0),
    })),
    decisions: rec.decisions.map((d) => {
      const ab = d.plan.kind === 'ability' ? abilityOf(d.plan) : {}
      return {
        round: d.round,
        phase: d.phase,
        side: d.side,
        kind: String(d.plan.kind),
        unit: (d.plan.unit as string | undefined) ?? ab.unit,
        target: d.plan.target as string | undefined,
        weapon: d.plan.weapon as string | undefined,
        ability: ab.ability,
        offered: d.options.filter((o) => o.plan.kind === 'ability').map((o) => { const x = abilityOf(o.plan); return `${x.unit}:${x.ability}` }),
      }
    }),
    end: units.map((u) => {
      const e = rec.units.find((x) => x.uid === u.uid)
      return { uid: u.uid, models: e?.models ?? 0, onField: !!e?.onField, deployed: onFieldEver.has(u.uid) }
    }),
    vp,
    vpLog: rec.vpLog ?? undefined,
    winner: vp.A === vp.B ? null : vp.A > vp.B ? 'A' : 'B',
    rounds: lastRound,
    finished: rec.finished,
  }
}
