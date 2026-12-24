/**
 * 화면 없는 자동 대전: 두 로스터와 임무·전개 카드로 AI 대 AI 한 판을 시드대로 돌리고 BattleTrace로 남긴다.
 * 같은 시드로 진영(청·적)을 바꿔 한 번 더 돌려 자리 유불리를 줄인다.
 */
import type { Roster } from '../types'
import { BATTLEFIELD_CARDS, MISSION_CARDS, type EngagementScale } from '../data/scenario'
import { chargeNeed, expectedDamage, expectedMeleeIfEngaged, speedOf, weaponsFor, setAiParams, type AiParams, alive, armourBonus, consumeFodder, detectRange, hasAbility, hasStatus, unitDist, type AttackRoll, creepCoverage, terrainLayout, isFlying, isZerg, newGame, onCreep, resourcesReady, setDamageListener, type DamageEvent, playGame, resolveMarkers, seeded, setDecisionRng, setEngineRng, type AttackEvent, type FlowHooks, type Game, type GameConfig, type TerrainThemeId, type Side, type UnitSetup } from '../engine'
import { findUnit, unitEntryMineralCost } from '../roster/rosterCalc'
import { RACE_DATA, isSummon, supported } from '../simulator/races'
import { importRoster } from '../simulator/rosterImport'
import type { BattleTrace, TraceBlock, TraceCardRound, TraceCredit, TraceCreepRound, TraceDecision, TraceEffect, TraceMarkerRound, TraceUnit } from './trace'
import { findBlocks } from './blocking'
import { traceUnit } from './fromRecord'

export interface Matchup {
  rosters: Record<Side, Roster>
  missionId: string
  /** 전개 카드 id (BATTLEFIELD_CARDS) */
  deploymentId: string
  scale: EngagementScale
  terrain?: boolean
  /** 지형 배치 시드 (없으면 7: 예전 판 기록 그대로) */
  terrainSeed?: number
  /** 지형 테마 (없으면 로스트 템플) */
  terrainTheme?: TerrainThemeId
  /** 쪽마다 AI 가중치 손잡이 (반복 대전으로 조정할 때, 없으면 기본값) */
  aiParams?: Partial<Record<Side, Partial<AiParams>>>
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
    ...(m.terrain === false ? {} : (() => {
      const lay = terrainLayout(board, markers, m.terrainSeed ?? 7, m.terrainTheme, side.zones.map((z) => ({ side: z.color === 'red' ? ('B' as const) : ('A' as const), poly: z.points })))
      return { terrain: lay.terrain, roads: lay.roads.length ? lay.roads : undefined }
    })()),
    terrainTheme: m.terrainTheme,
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
    return card && card.squad[e.squadTierIndex] && !isSummon(card) && supported(card) ? [{ cost: unitEntryMineralCost(card, e), summonedBy: e.summonedBy }] : []
  })
}

/** AI 선택용 무작위: 주사위 시드에서 갈라 낸다 */
export const decisionSeed = (seed: number) => seeded((seed ^ 0x5bd1e995) >>> 0)

/** 매치업의 처음 게임 (로스터 → 유닛·카드) */
export function matchupGame(m: Matchup): Game {
  const setups: UnitSetup[] = []
  const cards: Partial<Record<Side, NonNullable<ReturnType<typeof importRoster>>['cards']>> = {}
  for (const side of ['A', 'B'] as Side[]) {
    const imp = importRoster(m.rosters[side], side)
    if (!imp) throw new Error(`bad roster ${side}`)
    setups.push(...imp.units)
    cards[side] = imp.cards
  }
  return newGame(matchupConfig(m), setups, cards)
}

export const swapSides = (m: Matchup): Matchup => ({ ...m, rosters: { A: m.rosters.B, B: m.rosters.A }, aiParams: m.aiParams && { A: m.aiParams.B, B: m.aiParams.A } })

export async function runBattle(m: Matchup, seed: number, id = `s${seed}`, opts: { log?: (line: string) => void; maxSteps?: number; onGame?: (g: Game) => void; onDecision?: FlowHooks['onDecision']; override?: FlowHooks['override']; focus?: string } = {}): Promise<BattleTrace> {
  setAiParams(m.aiParams ?? {})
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
  // AI가 고르는 무작위는 주사위와 따로 (같은 시드면 같은 판)
  const prevDecide = setDecisionRng(decisionSeed(seed))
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
    const credits: TraceCredit[] = []
    // 감염시킨 유닛: 대상 uid → { 감염시킨 유닛, 라운드 }
    const infestedBy = new Map<string, { by: string; round: number }>()
    const lastModels = new Map<string, number>()
    // 체력 1의 광물 가치 (그 유닛 기준)
    const perHp = (g: Game | null, uid: string) => {
      const t = units.find((x) => x.uid === uid)
      const u = g?.units.find((x) => x.uid === uid)
      return t && u ? t.cost / Math.max(1, t.models * u.card.stat.hp) : 0
    }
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
        // 되살아난 모형 (부활): 모형 수가 늘면
        const before = lastModels.get(u.uid)
        const t = units.find((x) => x.uid === u.uid)
        if (t && before !== undefined && u.models.length > before && deployed.has(u.uid) && g.phase !== 'setup')
          credits.push({ round: g.round, uid: u.uid, kind: 'respawn', minerals: ((u.models.length - before) * t.cost) / Math.max(1, t.models) })
        lastModels.set(u.uid, u.models.length)
        if (!units.some((x) => x.uid === u.uid) && !summoned.has(u.uid)) summoned.set(u.uid, { ...traceUnit(u.uid, u.side, u.card, u.models.length), cost: 0 })
        if (u.onField) deployed.add(u.uid)
        const pf = u.flags?.find((f) => f.startsWith('parent:'))
        if (pf && !parent.has(u.uid)) parent.set(u.uid, pf.slice(7))
      }
      if (g.phase === 'control' && !markers.some((x) => x.round === g.round))
        for (const r of resolveMarkers(g)) markers.push({ round: g.round, n: r.n, after: r.after, units: r.contest.map((c) => c.unit.uid), supply: r.contest.map((c) => c.supply) })
    }
    // 공격 하나에서 나오는 역할별 기여: 막은 피해, 베테랑, 탐지, 미끼, 감염 도움
    const roleCredits = (e: AttackEvent, roll: AttackRoll) => {
      const g = prevGame
      if (!g) return
      const tgt = g.units.find((x) => x.uid === e.target)
      const att = g.units.find((x) => x.uid === e.attacker)
      if (!tgt || !att || tgt.side === att.side) return
      const saves = roll.defDice.filter((d) => d >= roll.armTarget).length + (roll.evade ? roll.evade.dice.filter((d) => d >= roll.evade!.target).length : 0)
      const tgtCredit = credit(tgt.uid)
      const real = units.some((x) => x.uid === tgt.uid)
      if (saves > 0 && real) credits.push({ round: g.round, uid: tgt.uid, kind: 'armour', minerals: saves * roll.damagePer * perHp(g, tgt.uid) })
      if (real && armourBonus(g, tgt).x > 0) {
        const vet = roll.defDice.filter((d) => d === roll.armTarget).length
        if (vet) credits.push({ round: g.round, uid: tgt.uid, kind: 'veteran', minerals: vet * roll.damagePer * perHp(g, tgt.uid) })
      }
      // 탐지: 은신 상태인데 탐지기 때문에 노릴 수 있었던 적
      if (hasStatus(tgt, 'HIDDEN') && e.damage > 0) {
        const det = g.units.filter((d) => d.side === att.side && d.onField && alive(d) && detectRange(d) > 0 && unitDist(d, tgt) <= detectRange(d) + 1e-6)
        for (const d of det) credits.push({ round: g.round, uid: credit(d.uid), kind: 'detect', minerals: (e.damage * perHp(g, tgt.uid)) / det.length })
      }
      // 미끼: 비용 0 소환물이 맞아 준 공격은 부른 유닛 몫 (진짜 유닛 평균 체력 가치로)
      if (!real && tgtCredit !== tgt.uid && e.damage > 0) {
        const side = g.units.filter((x) => x.side === tgt.side && units.some((t) => t.uid === x.uid) && x.onField && alive(x))
        const avg = side.length ? side.reduce((n, x) => n + perHp(g, x.uid), 0) / side.length : 0
        credits.push({ round: g.round, uid: tgtCredit, kind: 'decoy', minerals: e.damage * avg })
      }
      // 감염 도움: 감염된 적(감염 뒤 그 라운드와 다음 라운드)이 입은 피해의 절반
      const inf = infestedBy.get(tgt.uid)
      if (inf && g.round - inf.round <= 1 && e.damage > 0 && credit(e.attacker) !== inf.by) credits.push({ round: g.round, uid: inf.by, kind: 'infest', minerals: (e.damage * perHp(g, tgt.uid)) / 2 })
    }
    const end = await playGame(
      {
        onGame: (g) => {
          seen(g)
          opts.onGame?.(g)
        },
        onAttack: (e, roll) => {
          opts.log?.(`  · attack ${e.attacker} → ${e.target} ${e.weapon ?? e.kind}: ${e.damage} dmg, ${e.removed} removed`)
          attacks.push(e)
          roleCredits(e, roll)
        },
        override: opts.override,
        // 반응으로 아군 피해를 줄였으면 (생명 유지·수혈·강인함 등) 반응한 유닛 몫
        onReaction: (g, used, trig) => {
          // 흡수(파멸충)로 반응 비용을 낸 먹이
          if (used.effect.consume) credits.push({ round: g.round, uid: credit(used.effect.consume), kind: 'fodder', minerals: 0, cp: 1 })
          const roll = trig.kind === 'damage' || trig.kind === 'beforeArmour' || trig.kind === 'beforeEvade' ? trig.roll : null
          const mods = used.effect.mods
          if (!roll || !mods || !used.unit) return
          const saved = (mods.reduce ?? 0) + (mods.tough ?? 0) * roll.damagePer
          const tgt = g.units.find((x) => x.uid === roll.target)
          if (saved > 0 && tgt && tgt.side === used.side) credits.push({ round: g.round, uid: credit(used.unit), kind: 'protect', minerals: Math.min(saved, Math.max(roll.totalDamage, saved)) * perHp(g, tgt.uid) })
        },
        onDecision: (g, side, plan, options, timing) => {
          opts.onDecision?.(g, side, plan, options, timing)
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
          // 사이오닉 번개 견제 (사용자 2026-12-18): 번개를 아직 안 친 태사다르의 방벽 2″ 안 적이 공세 단계에 공격 대신 이동으로 빠지면,
          // 그 유닛이 포기한 공격(가장 큰 기대 피해)의 광물 가치를 태사다르 차단 기여로
          if (g.phase === 'assault' && plan.kind === 'move') {
            const mover = g.units.find((x) => x.uid === plan.unit)
            const walls = (g.tokens ?? []).filter((t) => {
              if (t.kind !== 'forceField' || !mover || t.side === mover.side) return false
              const o = g.units.find((x) => x.uid === t.owner)
              return !!o && o.onField && alive(o) && hasAbility(o, 'Psi Lightning') && !o.activesUsed?.includes('Psi Lightning') && !o.activated
            })
            const near = (models: { x: number; y: number }[]) => !!mover && walls.some((t) => models.some((m) => Math.hypot(m.x - t.x, m.y - t.y) - mover.r - 0.6 <= 2))
            if (mover && !mover.activated && near(mover.models) && !near(plan.models)) {
              let best = { hp: 0, target: '' }
              for (const o of options) {
                const pl = o.plan
                if ((pl.kind !== 'shoot' && pl.kind !== 'charge') || pl.unit !== mover.uid) continue
                const tgt = g.units.find((x) => x.uid === pl.target)
                if (!tgt) continue
                let hp = 0
                if (pl.kind === 'shoot') hp = expectedDamage(g, mover, tgt, pl.weapon, 'ranged')
                else {
                  const melee = weaponsFor(mover, 'Combat')[0]
                  const sp = speedOf(mover, g)
                  const need = Math.ceil(chargeNeed(g, mover, tgt, sp + 6) - sp - 1e-6)
                  const p = need >= 7 ? 0 : need <= 1 ? 1 : (7 - need) / 6
                  hp = melee ? p * expectedMeleeIfEngaged(mover, tgt, melee, g) : 0
                }
                if (hpValue(g, tgt.uid, hp) > hpValue(g, best.target, best.hp)) best = { hp, target: tgt.uid }
              }
              const owner = walls[0].owner!
              if (best.target) blocks.push({ round: g.round, blocker: credit(owner), unit: mover.uid, kind: 'deter', target: best.target, minerals: hpValue(g, best.target, best.hp), vp: 0 })
            }
          }
          // 감염을 건 능력, 흡수의 먹이
          if (plan.kind === 'ability') {
            const op = plan.option
            if (op.target && /INFESTATION on/.test(op.summary.en)) infestedBy.set(op.target, { by: credit(op.unit), round: g.round })
            if (op.id.endsWith(':consume')) {
              const self = g.units.find((x) => x.uid === op.unit)
              const food = self && consumeFodder(g, self)
              if (food) credits.push({ round: g.round, uid: credit(food.uid), kind: 'fodder', minerals: 0, cp: 1 })
            }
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
    // 코비드 반응로: 라운드마다 처음 쓴 특수 능력이 가장 가까운 적을 노려 실제로 비용 -1을 받았을 때만
    for (const u of end.units) for (const k of u.gameUsed ?? []) if (k.startsWith('Corvid Reactor:cut:')) credits.push({ round: Number(k.split(':')[2]), uid: credit(u.uid), kind: 'corvid', minerals: 0, cp: 1 })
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
      credits,
      vp,
      vpLog: end.vpLog?.map((v) => ({ round: v.round, side: v.side, vp: v.vp, en: v.en })),
      winner: vp.A === vp.B ? null : vp.A > vp.B ? 'A' : 'B',
      rounds: end.round,
      finished: end.phase === 'gameOver',
    }
  } finally {
    setEngineRng(prev)
    setDecisionRng(prevDecide)
    setDamageListener(prevListener)
  }
}
