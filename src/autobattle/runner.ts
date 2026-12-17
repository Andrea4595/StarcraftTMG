/**
 * 화면 없는 자동 대전: 두 로스터와 임무·전개 카드로 AI 대 AI 한 판을 시드대로 돌리고 BattleTrace로 남긴다.
 * 같은 시드로 진영(청·적)을 바꿔 한 번 더 돌려 자리 유불리를 줄인다.
 */
import type { Roster } from '../types'
import { BATTLEFIELD_CARDS, MISSION_CARDS, type EngagementScale } from '../data/scenario'
import { alive, creepCoverage, defaultTerrain, isFlying, isZerg, newGame, onCreep, resourcesReady, setDamageListener, type DamageEvent, playGame, resolveMarkers, seeded, setEngineRng, type AttackEvent, type FlowHooks, type Game, type GameConfig, type Side, type UnitSetup } from '../engine'
import { findUnit, unitEntryMineralCost } from '../roster/rosterCalc'
import { RACE_DATA, supported } from '../simulator/races'
import { importRoster } from '../simulator/rosterImport'
import type { BattleTrace, TraceBlock, TraceCardRound, TraceCreepRound, TraceDecision, TraceEffect, TraceMarkerRound, TraceUnit } from './trace'
import { findBlocks } from './blocking'
import { traceUnit } from './fromRecord'

export interface Matchup {
  rosters: Record<Side, Roster>
  missionId: string
  /** 전개 카드 id (BATTLEFIELD_CARDS) */
  deploymentId: string
  scale: EngagementScale
  terrain?: boolean
}

export function matchupConfig(m: Matchup): GameConfig {
  const mission = MISSION_CARDS.find((x) => x.id === m.missionId)!
  const dep = BATTLEFIELD_CARDS.find((x) => x.id === m.deploymentId)!
  const side = dep.sides[m.scale]
  const board = { w: side.width, h: side.height }
  const markers = side.markers.map(([n, x, y]) => ({ n, x, y }))
  const race = (r: Roster) => RACE_DATA.find((x) => x.id === r.raceId)!
  return {
    board,
    markers,
    terrain: m.terrain === false ? undefined : defaultTerrain(board, markers),
    zones: side.zones.map((z) => ({ side: z.color === 'red' ? ('B' as const) : ('A' as const), poly: z.points })),
    deployment: { id: `deploy:${dep.id}`, name: side.name },
    mission: { id: mission.id, name: mission.name, side: mission.sides[m.scale] },
    players: { A: { name: race(m.rosters.A).id, race: race(m.rosters.A).race }, B: { name: race(m.rosters.B).id, race: race(m.rosters.B).race } },
  }
}

/** 로스터 항목마다 광물 비용 (importRoster와 같은 순서·같은 거름) */
function entryCosts(r: Roster): { cost: number; summonedBy?: string }[] {
  const race = RACE_DATA.find((x) => x.id === r.raceId)!
  return r.units.flatMap((e) => {
    const card = findUnit(race, e.unitId)
    return card && card.squad[e.squadTierIndex] && supported(card) ? [{ cost: unitEntryMineralCost(card, e), summonedBy: e.summonedBy }] : []
  })
}

export const swapSides = (m: Matchup): Matchup => ({ ...m, rosters: { A: m.rosters.B, B: m.rosters.A } })

export async function runBattle(m: Matchup, seed: number, id = `s${seed}`, opts: { log?: (line: string) => void; maxSteps?: number; onGame?: (g: Game) => void; override?: FlowHooks['override']; focus?: string } = {}): Promise<BattleTrace> {
  const setups: UnitSetup[] = []
  const costs: { cost: number; summonedBy?: string }[] = []
  const cards: Partial<Record<Side, NonNullable<ReturnType<typeof importRoster>>['cards']>> = {}
  for (const side of ['A', 'B'] as Side[]) {
    const imp = importRoster(m.rosters[side], side)
    if (!imp) throw new Error(`bad roster ${side}`)
    setups.push(...imp.units)
    costs.push(...entryCosts(m.rosters[side]))
    cards[side] = imp.cards
  }
  let round = 1
  const effects: (DamageEvent & { round: number })[] = []
  const prevListener = setDamageListener((e) => effects.push({ ...e, round }))
  const prev = setEngineRng(seeded(seed))
  try {
    const g0 = newGame(matchupConfig(m), setups, cards)
    const units = g0.units.map((u, i) => {
      const base = traceUnit(u.uid, u.side, u.card, u.models.length)
      return { ...base, cost: costs[i]?.cost ?? base.cost }
    })
    // 게임 중에 소환된 유닛 (자동 포탑, 갑충탄 등): 비용 0, 자기 기여도는 따로 본다
    const summoned = new Map<string, TraceUnit>()
    // 소환물(갑충탄·애벌레 등)이 한 공격은 부른 유닛 몫으로 친다
    const parent = new Map<string, string>()
    g0.units.forEach((u, i) => {
      const by = costs[i]?.summonedBy
      const src = by && g0.units.find((x) => x.side === u.side && x.card.id === by)
      if (src) parent.set(u.uid, src.uid)
    })
    const credit = (uid: string): string => {
      if (!parent.has(uid)) return uid
      const p = parent.get(uid)
      return p && p !== uid ? credit(p) : uid
    }
    const attacks: AttackEvent[] = []
    const decisions: TraceDecision[] = []
    const markers: TraceMarkerRound[] = []
    const blocks: TraceBlock[] = []
    const cardRounds: TraceCardRound[] = []
    const creepRounds: TraceCreepRound[] = []
    let prevGame: Game | null = null
    // 라운드가 끝날 때(다음 라운드로 넘어가기 직전 상태) 남은 자원
    const cardsAtEnd = (g: Game) => {
      if (cardRounds.some((c) => c.round === g.round)) return
      for (const side of ['A', 'B'] as Side[]) {
        const cs = g.cards?.[side] ?? []
        const total = cs.reduce((n, c) => n + c.card.resource, 0)
        if (total > 0) cardRounds.push({ round: g.round, side, total, unused: resourcesReady(g, side) })
        const zergs = g.units.filter((u) => u.side === side && isZerg(u) && u.onField && alive(u) && !isFlying(u))
        if (zergs.length)
          creepRounds.push({
            round: g.round,
            side,
            coverage: creepCoverage(g),
            onCreep: zergs.filter((u) => onCreep(g, u)).length / zergs.length,
            tumors: (g.tokens ?? []).filter((t) => t.kind === 'creepTumor' && t.side === side).length,
          })
      }
    }
    const blockSeen = new Set<string>()
    const hpValue = (g: Game, uid: string, hp: number) => {
      const t = units.find((x) => x.uid === uid)
      const u = g.units.find((x) => x.uid === uid)
      return t && u ? (t.cost * hp) / Math.max(1, t.models * u.card.stat.hp) : 0
    }
    const deployed = new Set<string>()
    let logged = 0
    const seen = (g: Game) => {
      if (opts.log) {
        for (const l of g.log.slice(logged)) opts.log(`R${g.round} ${g.phase} ${l.side ?? "-"} ${l.en}`)
        logged = g.log.length
      }
      if (prevGame && g.round > prevGame.round) cardsAtEnd(prevGame)
      prevGame = g
      round = g.round
      for (const u of g.units) {
        if (!units.some((x) => x.uid === u.uid) && !summoned.has(u.uid)) summoned.set(u.uid, { ...traceUnit(u.uid, u.side, u.card, u.models.length), cost: 0 })
        if (u.onField) deployed.add(u.uid)
        const pf = u.flags?.find((f) => f.startsWith('parent:'))
        if (pf && !parent.has(u.uid)) parent.set(u.uid, pf.slice(7))
      }
      if (g.phase === 'control' && !markers.some((x) => x.round === g.round))
        for (const r of resolveMarkers(g)) markers.push({ round: g.round, n: r.n, after: r.after, units: r.contest.map((c) => c.unit.uid), supply: r.contest.map((c) => c.supply) })
    }
    const end = await playGame(
      {
        onGame: (g) => {
          seen(g)
          opts.onGame?.(g)
        },
        onAttack: (e) => {
          opts.log?.(`  · attack ${e.attacker} → ${e.target} ${e.weapon ?? e.kind}: ${e.damage} dmg, ${e.removed} removed`)
          attacks.push(e)
        },
        override: opts.override,
        onDecision: (g, side, plan, options) => {
          // 살펴보는 유닛의 후보와 가중치 (이상한 케이스 분석)
          if (opts.focus && opts.log) {
            const mine = options.filter((o) => {
              const p = o.plan as { unit?: string; option?: { unit: string } }
              return (p.unit ?? p.option?.unit) === opts.focus
            })
            if (mine.length) {
              const total = options.reduce((n, o) => n + o.weight, 0)
              const desc = (o: (typeof options)[number]) => {
                const p = o.plan as { kind: string; target?: string; weapon?: { id: string }; option?: { ability: { id: string } } }
                return `${p.kind}${p.option ? ` ${p.option.ability.id}` : ''}${p.target ? ` → ${p.target}` : ''}${p.weapon ? ` (${p.weapon.id})` : ''}`
              }
              opts.log(`  ? ${opts.focus} R${g.round} ${g.phase}: ${[...mine].sort((a, b) => b.weight - a.weight).slice(0, 8).map((o) => `${desc(o)} ${o.weight.toFixed(2)} (${Math.round((o.weight / total) * 100)}%)`).join(' | ')}`)
            }
          }
          opts.log?.(`  · decide ${side}: ${plan.kind} ${JSON.stringify((plan as { unit?: string }).unit ?? (plan as { option?: { id: string } }).option?.id ?? '')} (${options.length} options)`)
          // 행동하려는 유닛이 적의 역장·포탑에 막힌 행동 (차단 기여)
          const actor = (plan as { unit?: string }).unit
          if (actor)
            for (const b of findBlocks(g, actor)) {
              const key = `${g.round}|${b.blocker.key}|${b.unit}|${b.target}`
              if (blockSeen.has(key)) continue
              blockSeen.add(key)
              const by = credit(b.blocker.owner)
              blocks.push({ round: g.round, blocker: by, via: by !== b.blocker.owner ? b.blocker.owner : undefined, unit: b.unit, kind: b.kind, target: b.target, minerals: b.kind === 'charge' ? hpValue(g, b.target, b.hp) : 0, vp: b.vp })
            }
          const p = plan as { kind: string; unit?: string; target?: string; weapon?: { id: string }; option?: { unit: string; ability: { id: string } } }
          decisions.push({
            round: g.round,
            phase: g.phase,
            side,
            kind: p.kind,
            unit: p.unit ?? p.option?.unit,
            target: p.target,
            weapon: p.weapon?.id,
            ability: p.option?.ability.id,
            offered: options.filter((o) => o.plan.kind === 'ability' && o.weight > 0.05).map((o) => {
              const op = (o.plan as { option: { unit: string; ability: { id: string } } }).option
              return `${op.unit}:${op.ability.id}`
            }),
          })
        },
      },
      g0,
      opts.maxSteps,
    )
    seen(end)
    if (end.phase === 'gameOver') cardsAtEnd(end)
    const vp = end.vp
    // 공격·효과 기록으로 설명되지 않는 모형 손실 (규칙상 제거 등): 지표에 빠진 몫을 알 수 있게 남긴다
    const lostOther = (e: Game) => {
      let n = 0
      for (const u of units) {
        const now = e.units.find((x) => x.uid === u.uid)?.models.length ?? 0
        const byAttacks = attacks.filter((a) => a.target === u.uid).reduce((k, a) => k + a.removed, 0) + effects.filter((x) => x.target === u.uid).reduce((k, x) => k + x.removed, 0)
        n += Math.max(0, u.models - now - byAttacks)
      }
      return n
    }
    return {
      id,
      seed,
      missionId: m.missionId,
      deploymentId: m.deploymentId,
      races: { A: m.rosters.A.raceId ?? '', B: m.rosters.B.raceId ?? '' },
      labels: { A: m.rosters.A.name, B: m.rosters.B.name },
      units: [...units, ...summoned.values()].map((u) => (parent.has(u.uid) && credit(u.uid) !== u.uid ? { ...u, parent: credit(u.uid) } : u)),
      attacks: attacks.map((a) => ({
        round: a.round,
        phase: a.phase,
        kind: a.kind,
        attacker: credit(a.attacker),
        via: credit(a.attacker) !== a.attacker ? a.attacker : undefined,
        target: a.target,
        weapon: a.weapon,
        damage: a.damage,
        removed: a.removed,
        supplyDelta: a.supplyBefore - a.supplyAfter,
      })),
      effects: effects.map((e): TraceEffect => ({
        round: e.round,
        kind: e.kind,
        source: e.source ? credit(e.source) : null,
        via: e.source && credit(e.source) !== e.source ? e.source : undefined,
        target: e.target,
        amount: e.amount,
        removed: e.removed,
        supplyDelta: e.supplyBefore !== undefined && e.supplyAfter !== undefined ? e.supplyBefore - e.supplyAfter : undefined,
      })),
      lostOther: lostOther(end),
      decisions,
      end: [...units, ...summoned.values()].map((u) => {
        const e = end.units.find((x) => x.uid === u.uid)
        return { uid: u.uid, models: e?.models.length ?? 0, onField: !!e?.onField, deployed: deployed.has(u.uid) }
      }),
      markers,
      blocks,
      cardRounds,
      creepRounds,
      vp,
      vpLog: end.vpLog?.map((v) => ({ round: v.round, side: v.side, vp: v.vp, en: v.en })),
      winner: vp.A === vp.B ? null : vp.A > vp.B ? 'A' : 'B',
      rounds: end.round,
      finished: end.phase === 'gameOver',
    }
  } finally {
    setEngineRng(prev)
    setDamageListener(prevListener)
  }
}
