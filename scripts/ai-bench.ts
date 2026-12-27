/**
 * AI 시험지: 고정된 매치업 묶음(scripts/bench/v3.json, 2026-12-20: 규칙에 맞는 단계·광물 95% 이상. v1은 9.1.6 이전 로스터)에서 두 AI 설정을 맞붙이고 (로스터·진영을 바꿔 한 번 더),
 * 승패와 함께 '환경·운영 지표'를 낸다. 학습·튜닝·AI 코드 변경을 같은 기준으로 재기 위한 도구.
 *
 *   시험지 만들기 (한 번):  npx tsx --import ./scripts/ignore-css.mjs scripts/ai-bench.ts --make 60 --first 700000 --suite scripts/bench/v3.json
 *   돌리기:               npx tsx --import ./scripts/ignore-css.mjs scripts/ai-bench.ts --suite scripts/bench/v3.json --jobs 4 --out /tmp/bench
 *   --cand f.json   후보 AI 손잡이 값 (aiParams). 없으면 기본값 = 같은 AI끼리 (A/A: 잡음 측정)
 *   --base f.json   맞상대 손잡이 값 (없으면 기본값)
 *   --compare f     지난 결과(summary.json)와 지표를 나란히 (기준 AI v1과 비교)
 *   --limit N       앞의 N개 매치업만
 *   --resume        out/games.jsonl에서 두 판 다 끝난 매치업은 건너뛰고 잇는다
 *   --shard i/n     매치업 k % n === i 만 돌린다 (GitHub 러너 여러 대에 나눌 때. 합친 games.jsonl을 --resume으로 요약)
 *   --make N --first S  시험지를 시드 S부터 (확인용 새 시험지: --first 300000)
 *
 * 결과: out/games.jsonl (판마다 한 줄), out/summary.json, out/summary.md
 * 승패는 매치업마다 (진영 바꾼 두 판 평균 VP 차) 짝지어 평균과 95% 구간을 낸다: 구간이 0을 넘지 않으면 차이 없음.
 */
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../src/data/scenario'
import { RACE_DATA } from '../src/simulator/races'
import { randomRoster } from '../src/autobattle/rosterGen'
import { pick, seededRng } from '../src/autobattle/rng'
import { runBattle, type Matchup } from '../src/autobattle/runner'
import { invariantChecker } from '../src/autobattle/invariants'
import { emptyGuards, guardChecker, type GuardTally } from '../src/autobattle/guards'
import { DEFAULT_AI, type AiParams } from '../src/engine/aiParams'
import { chargeOdds, exposure, getUnit } from '../src/engine'
import type { Game } from '../src/engine/types'

const arg = (k: string, d = '') => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}
const readJson = <T,>(f: string, d: T): T => (f && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : d)

interface Suite {
  version: string
  made: string
  matchups: { seed: number; matchup: Matchup }[]
}
interface GameRow {
  seed: number
  swap: boolean
  /** 후보 쪽 VP − 상대 VP */
  margin: number
  rounds: number
  finished: boolean
  kills: number
  holds: number
  abilities: number
  cardTotal: number
  cardUnused: number
  violations: number
  /** 돌격 선언·성공, AI가 본 성공 확률 합 (보정: 합 ÷ 선언 수 ≈ 실제 성공률이어야 한다) */
  charges: number
  chargeOk: number
  chargePSum: number
  /** 아르타니스 전개: 위상 분광기로 바꿔 나옴 / 그냥 전개, 바꿔 준 아군의 노출(맞을 기대 피해 가치) 합 */
  prism: number
  artanisDeploy: number
  prismRisk: number
  /** 잠복 기습을 가진 유닛의 전개 수와 그중 잠복 기습으로 나온 수 */
  ambushable: number
  ambush: number
  /** 근접·충격으로 없앤 모형 */
  meleeKills: number
  /** 이동 단계에 놓고 나중에 터지는 것: 쓴 횟수, 적을 하나라도 맞힌 횟수, 적·아군에 준 피해 (드론·부식성 담즙·담즙 폭탄 사격) */
  hazards?: Record<HazardKind, HazardTally>
  /** 같은 값의 맞상대 쪽 (후보와 기준이 같은 매치업에서 바꿔 쓴 결과를 견준다) */
  hazardsBase?: Record<HazardKind, HazardTally>
  /** 파괴자·갑충탄 (아케이드 리버, 2026-12-27): 후보 쪽 / 맞상대 쪽 */
  reaver?: ReaverTally
  reaverBase?: ReaverTally
  guards: GuardTally
  ms: number
}

type HazardKind = 'drone' | 'bile' | 'bombard'
/** 파괴자가 있던 판: 갑충탄 소환, 그중 전개 직후, 갑충탄 공격·피해, 파괴자 복귀, 끝에 살아남은 파괴자 / 있던 파괴자 */
interface ReaverTally { games: number; scarabs: number; afterDeploy: number; scarabHits: number; scarabDmg: number; recalls: number; alive: number; reavers: number }
const emptyReaver = (): ReaverTally => ({ games: 0, scarabs: 0, afterDeploy: 0, scarabHits: 0, scarabDmg: 0, recalls: 0, alive: 0, reavers: 0 })
const SCARAB_SUMMON = new Set(['Scarab', 'Solarite Scarab', 'Phasing Scarab'])
interface HazardTally {
  uses: number
  hit: number
  enemyDmg: number
  ownDmg: number
  removed: number
}
const HAZARD_ABILITY: Record<string, HazardKind> = { 'Griffin Support': 'drone', 'Corrosive Bile': 'bile', Bombard: 'bombard' }
const emptyHazards = (): Record<HazardKind, HazardTally> => ({ drone: { uses: 0, hit: 0, enemyDmg: 0, ownDmg: 0, removed: 0 }, bile: { uses: 0, hit: 0, enemyDmg: 0, ownDmg: 0, removed: 0 }, bombard: { uses: 0, hit: 0, enemyDmg: 0, ownDmg: 0, removed: 0 } })

/* ── 시험지 만들기: 무작위 종족 조합·로스터·임무·전개·지형을 시드로 뽑아 그대로 저장한다 (데이터가 바뀌어도 시험지는 그대로) ── */
const make = Number(arg('make', '0'))
if (make) {
  const matchups = Array.from({ length: make }, (_, k) => {
    const seed = k + Number(arg('first', '1'))
    const rng = seededRng(seed * 104729)
    const i = Math.floor(rng() * RACE_DATA.length)
    const j = Math.floor(rng() * RACE_DATA.length)
    const m: Matchup = {
      rosters: { A: randomRoster(RACE_DATA[i], rng, { mineralCap: 1000 }), B: randomRoster(RACE_DATA[j], rng, { mineralCap: 1000 }) },
      missionId: pick(rng, MISSION_CARDS).id,
      deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
      scale: scaleForMineralCap(1000),
      terrainSeed: Math.floor(rng() * 2 ** 31),
    }
    m.rosters.A.name = `${RACE_DATA[i].id}#${seed}a`
    m.rosters.B.name = `${RACE_DATA[j].id}#${seed}b`
    return { seed, matchup: m }
  })
  const suite: Suite = { version: arg('version', 'v3'), made: new Date().toISOString().slice(0, 10), matchups }
  writeFileSync(arg('suite', 'scripts/bench/v3.json'), JSON.stringify(suite))
  console.log(`suite ${matchups.length} matchups → ${arg('suite', 'scripts/bench/v3.json')}`)
  process.exit(0)
}

/* ── 일꾼: 매치업 몇 개를 양 진영으로 한 번씩 ── */
if (process.argv.includes('--worker')) {
  const job = JSON.parse(arg('job', '{}')) as { suite: string; idx: number[]; cand: AiParams; base: AiParams }
  const suite = readJson<Suite>(job.suite, { version: '', made: '', matchups: [] })
  for (const k of job.idx) {
    const { seed, matchup } = suite.matchups[k]
    for (const swap of [false, true]) {
      // 두 번째 판은 후보가 B 쪽(로스터 B)을 맡는다: 두 AI가 두 로스터·두 진영을 한 번씩 (예전엔 swapSides로 진영만 바뀌어 후보가 늘 로스터 A를 맡았다)
      const mm = matchup
      const cs = swap ? 'B' : 'A'
      const os = swap ? 'A' : 'B'
      const inv = invariantChecker()
      const guards = emptyGuards()
      const gc = guardChecker(guards)
      let violations = 0
      let charges = 0
      let chargeOk = 0
      let chargePSum = 0
      let prism = 0
      let artanisDeploy = 0
      let prismRisk = 0
      let ambushable = 0
      let ambush = 0
      // 쓴 것: 라운드·쓴 유닛별로 모아 두고, 그 라운드의 피해 기록과 맞춘다 (후보 쪽 hz, 맞상대 쪽 hzBase)
      const hz = emptyHazards()
      const hzBase = emptyHazards()
      const uses: { kind: HazardKind; round: number; uid: string; side: string }[] = []
      const cardOf = new Map<string, string>()
      const sideOf = new Map<string, string>()
      const rv = { [cs]: emptyReaver(), [os]: emptyReaver() } as Record<string, ReaverTally>
      let lastDeploy: string | undefined
      let last: Game | undefined
      const t0 = Date.now()
      const t = await runBattle({ ...mm, aiParams: { [cs]: job.cand, [os]: job.base } }, seed * 2 + (swap ? 1 : 0), `b${seed}${swap ? 'x' : ''}`, {
        onGame: (g) => {
          for (const u of g.units) {
            cardOf.set(u.uid, u.card.id)
            sideOf.set(u.uid, u.side)
          }
          violations += inv(g).length
          gc(g)
          last = g
        },
        onDecision: (g, side, plan) => {
          if (plan.kind === 'ability' && SCARAB_SUMMON.has(plan.option.ability.id)) {
            rv[side].scarabs++
            if (lastDeploy === plan.option.unit) rv[side].afterDeploy++
          }
          if (plan.kind === 'ability') {
            const who = plan.option.ability.id === 'Phase Prism' ? plan.option.target : plan.option.ability.id === 'Strategic Recall' ? plan.option.unit : undefined
            if (who && getUnit(g, who).card.id === 'Reaver') rv[side].recalls++
          }
          lastDeploy = plan.kind === 'deploy' ? plan.unit : plan.kind === 'ability' && lastDeploy === plan.option.unit ? lastDeploy : undefined
          const hk = plan.kind === 'ability' ? HAZARD_ABILITY[plan.option.ability.id] : undefined
          if (hk && plan.kind === 'ability') uses.push({ kind: hk, round: g.round, uid: plan.option.unit, side })
          if (plan.kind === 'ability' && plan.option.ability.id === 'Phase Prism' && plan.option.target) {
            prism++
            const f = getUnit(g, plan.option.target)
            prismRisk += exposure(g, f, f.models)
          }
          if (plan.kind === 'deploy' && getUnit(g, plan.unit).card.id === 'Artanis') artanisDeploy++
          if (plan.kind === 'deploy' && getUnit(g, plan.unit).card.abilities.some((a) => a.kind === 'rule' && a.id === 'Burrow Ambush')) {
            ambushable++
            if (plan.route?.kind === 'ambush') ambush++
          }
          if (plan.kind !== 'charge') return
          charges++
          chargePSum += chargeOdds(g, getUnit(g, plan.unit), getUnit(g, plan.target)).p
        },
        log: (l) => {
          if (/ charges /.test(l) && !/fails to charge/.test(l) && /^R\d+ /.test(l)) chargeOk++
        },
      })
      // 드론: 그 라운드에 후보 쪽 드론이 낸 피해. 담즙: 그 라운드 그 궤멸충의 효과 피해. 폭격: 그 라운드 그 부패주둥이의 담즙 폭탄 사격
      for (const u of uses) {
        const x = (u.side === cs ? hz : hzBase)[u.kind]
        x.uses++
        let enemyHit = false
        const add = (target: string, amount: number, removed: number) => {
          if (sideOf.get(target) === u.side) x.ownDmg += amount
          else {
            x.enemyDmg += amount
            x.removed += removed
            if (amount > 0) enemyHit = true
          }
        }
        if (u.kind === 'bombard') {
          for (const a of t.attacks) if (a.round === u.round && a.attacker === u.uid && /Bile Bomb|담즙 폭탄/.test(a.weapon ?? '')) add(a.target, a.damage, a.removed)
        } else
          for (const e of t.effects ?? []) {
            if (e.kind !== 'damage' || e.round !== u.round) continue
            const raw = e.via ?? e.source ?? ''
            const ok = u.kind === 'drone' ? cardOf.get(raw) === 'Sabotage Drone' && sideOf.get(raw) === u.side : raw === u.uid
            if (ok) add(e.target, e.amount, e.removed)
          }
        if (enemyHit) x.hit++
      }
      for (const sd of [cs, os]) {
        const rs = (last?.units ?? []).filter((u) => u.side === sd && u.card.id === 'Reaver')
        if (!rs.length) continue
        const x = rv[sd]
        x.games = 1
        x.reavers = rs.length
        x.alive = rs.filter((u) => u.models.length > 0).length
        for (const a of t.attacks) {
          const sc = a.via ?? a.attacker
          if (sideOf.get(sc) !== sd || !/Scarab/.test(cardOf.get(sc) ?? '')) continue
          x.scarabHits++
          x.scarabDmg += a.damage
        }
      }
      const cards = t.cardRounds ?? []
      const row: GameRow = {
        seed,
        swap,
        margin: (t.vp[cs] ?? 0) - (t.vp[os] ?? 0),
        rounds: t.rounds,
        finished: t.finished,
        kills: t.attacks.reduce((n, a) => n + a.removed, 0) + (t.effects ?? []).reduce((n, e) => n + (e.kind === 'damage' ? e.removed : 0), 0),
        holds: t.decisions.filter((d) => d.kind === 'hold').length,
        abilities: t.decisions.filter((d) => d.kind === 'ability').length,
        cardTotal: cards.reduce((n, c) => n + c.total, 0),
        cardUnused: cards.reduce((n, c) => n + c.unused, 0),
        violations,
        charges,
        chargeOk,
        chargePSum,
        prism,
        artanisDeploy,
        prismRisk,
        ambushable,
        ambush,
        meleeKills: t.attacks.reduce((n, a) => n + (a.kind !== 'ranged' ? a.removed : 0), 0),
        hazards: hz,
        hazardsBase: hzBase,
        reaver: rv[cs],
        reaverBase: rv[os],
        guards,
        ms: Date.now() - t0,
      }
      process.stdout.write(`ROW ${JSON.stringify(row)}\n`)
    }
  }
  process.exit(0)
}

/* ── 지휘: 일꾼에게 나눠 돌리고 요약 ── */
const suiteFile = arg('suite', 'scripts/bench/v3.json')
const suite = readJson<Suite>(suiteFile, { version: '', made: '', matchups: [] })
if (!suite.matchups.length) throw new Error(`no suite at ${suiteFile} (make one with --make N)`)
const out = arg('out', 'ai-bench-out')
mkdirSync(out, { recursive: true })
const cand: AiParams = { ...DEFAULT_AI, ...readJson(arg('cand'), {}) }
const base: AiParams = { ...DEFAULT_AI, ...readJson(arg('base'), {}) }
const jobs = Number(arg('jobs', '4'))
const limit = Number(arg('limit', String(suite.matchups.length)))
// --resume: 지난 실행(games.jsonl)에서 두 판 다 끝난 매치업은 건너뛴다 (환경이 재시작돼 끊긴 실행 잇기)
const resumed: GameRow[] = []
if (process.argv.includes('--resume') && existsSync(join(out, 'games.jsonl'))) {
  const old = readFileSync(join(out, 'games.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as GameRow)
  const n = new Map<number, number>()
  for (const r of old) n.set(r.seed, (n.get(r.seed) ?? 0) + 1)
  resumed.push(...old.filter((r) => n.get(r.seed) === 2))
}
const doneSeeds = new Set(resumed.map((r) => r.seed))
// --shard i/n: 매치업 k % n === i 만 (여러 러너에 나눠 돌리고 games.jsonl을 합쳐 --resume으로 요약)
const [shardI, shardN] = arg('shard', '0/1').split('/').map(Number)
const idx = suite.matchups
  .slice(0, limit)
  .map((_, k) => k)
  .filter((k) => k % shardN === shardI && !doneSeeds.has(suite.matchups[k].seed))
const rows: GameRow[] = [...resumed]
writeFileSync(join(out, 'games.jsonl'), resumed.map((r) => JSON.stringify(r) + '\n').join(''))
const t0 = Date.now()
// 일꾼 jobs개가 매치업을 하나씩 받아 간다 (미리 나누면 가장 느린 일꾼이 끝날 때까지 기다린다: 판마다 걸리는 시간이 3~4배 차이)
const queue = [...idx]
const runOne = (k: number) =>
  new Promise<void>((res) => {
    const p = spawn('npx', ['tsx', '--import', './scripts/ignore-css.mjs', 'scripts/ai-bench.ts', '--worker', '--job', JSON.stringify({ suite: suiteFile, idx: [k], cand, base })], { stdio: ['ignore', 'pipe', 'inherit'] })
    let buf = ''
    p.stdout.on('data', (d) => {
      buf += d
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const l of lines)
        if (l.startsWith('ROW ')) {
          const r = JSON.parse(l.slice(4)) as GameRow
          rows.push(r)
          appendFileSync(join(out, 'games.jsonl'), JSON.stringify(r) + '\n')
        }
    })
    p.on('close', () => res())
  })
await Promise.all(
  Array.from({ length: Math.min(jobs, queue.length) }, async () => {
    for (let k = queue.shift(); k !== undefined; k = queue.shift()) await runOne(k)
  }),
)

/* ── 요약 ── */
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const sd = (xs: number[]) => {
  const m = mean(xs)
  return xs.length > 1 ? Math.sqrt(xs.reduce((n, x) => n + (x - m) ** 2, 0) / (xs.length - 1)) : 0
}
const r2 = (x: number) => Math.round(x * 100) / 100
const bySeed = new Map<number, GameRow[]>()
for (const r of rows) bySeed.set(r.seed, [...(bySeed.get(r.seed) ?? []), r])
const paired = [...bySeed.values()].filter((p) => p.length === 2).map((p) => mean(p.map((r) => r.margin)))
const pm = mean(paired)
const half = paired.length > 1 ? (1.96 * sd(paired)) / Math.sqrt(paired.length) : 0
const sum = (f: (r: GameRow) => number) => rows.reduce((n, r) => n + f(r), 0)
const guard = (k: keyof GuardTally) => {
  const n = sum((r) => r.guards[k]?.n ?? 0)
  return n ? r2(sum((r) => r.guards[k]?.ok ?? 0) / n) : null
}
const summary = {
  suite: `${suite.version} (${suite.matchups.length})`,
  games: rows.length,
  cand,
  base,
  wins: rows.filter((r) => r.margin > 0).length,
  losses: rows.filter((r) => r.margin < 0).length,
  draws: rows.filter((r) => r.margin === 0).length,
  /** 매치업당 VP 차 평균과 95% 구간 반폭 */
  margin: r2(pm),
  marginCI: r2(half),
  marginSd: r2(sd(paired)),
  metrics: {
    killsPerGame: r2(sum((r) => r.kills) / rows.length),
    holdsPerGame: r2(sum((r) => r.holds) / rows.length),
    abilitiesPerGame: r2(sum((r) => r.abilities) / rows.length),
    cardWaste: r2(sum((r) => r.cardUnused) / Math.max(1, sum((r) => r.cardTotal))),
    roundsPerGame: r2(sum((r) => r.rounds) / rows.length),
    unfinished: rows.filter((r) => !r.finished).length,
    violations: sum((r) => r.violations),
    chargesPerGame: r2(sum((r) => r.charges ?? 0) / rows.length),
    chargeSuccess: r2(sum((r) => r.chargeOk ?? 0) / Math.max(1, sum((r) => r.charges ?? 0))),
    chargePredicted: r2(sum((r) => r.chargePSum ?? 0) / Math.max(1, sum((r) => r.charges ?? 0))),
    /** 아르타니스가 나온 방법 중 바꿔 나오기 비율, 바꿔 준 아군의 평균 노출 */
    artanisViaPrism: sum((r) => (r.prism ?? 0) + (r.artanisDeploy ?? 0)) ? r2(sum((r) => r.prism ?? 0) / sum((r) => (r.prism ?? 0) + (r.artanisDeploy ?? 0))) : null,
    prismRisk: sum((r) => r.prism ?? 0) ? r2(sum((r) => r.prismRisk ?? 0) / sum((r) => r.prism ?? 0)) : null,
    /** 잠복 기습을 가진 유닛이 잠복 기습으로 전개한 비율 */
    ambushRate: sum((r) => r.ambushable ?? 0) ? r2(sum((r) => r.ambush ?? 0) / sum((r) => r.ambushable ?? 0)) : null,
    meleeKillsPerGame: r2(sum((r) => r.meleeKills ?? 0) / rows.length),
    supportNearWard: guard('supportNearWard'),
    partnerNear: guard('partnerNear'),
    siegeHeld: guard('siegeHeld'),
    ...Object.fromEntries(
      (['', 'Base'] as const).map((who) => {
        const tot = (f: keyof ReaverTally) => sum((r) => (who ? r.reaverBase : r.reaver)?.[f] ?? 0)
        return [`reaver${who}`, tot('games') ? { games: tot('games'), scarabs: tot('scarabs'), afterDeploy: tot('afterDeploy'), scarabHits: tot('scarabHits'), scarabDmg: tot('scarabDmg'), recalls: tot('recalls'), alive: `${tot('alive')}/${tot('reavers')}` } : null]
      }),
    ),
    ...Object.fromEntries(
      (['drone', 'bile', 'bombard'] as HazardKind[]).flatMap((k) =>
        (['', 'Base'] as const).flatMap((who) => {
          const tot = (f: keyof HazardTally) => sum((r) => (who ? r.hazardsBase : r.hazards)?.[k][f] ?? 0)
          const n = tot('uses')
          return [
            [`${k}Uses${who}`, n],
            [`${k}HitRate${who}`, n ? r2(tot('hit') / n) : null],
            [`${k}EnemyDmgPerUse${who}`, n ? r2(tot('enemyDmg') / n) : null],
            [`${k}OwnDmgPerUse${who}`, n ? r2(tot('ownDmg') / n) : null],
          ]
        }),
      ),
    ),
  },
  sec: Math.round((Date.now() - t0) / 1000),
}
writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2))

const prev = readJson<typeof summary | null>(arg('compare'), null)
const lines = [
  `# AI 시험지 ${summary.suite}: ${summary.games}판`,
  '',
  `후보 승 ${summary.wins} · 패 ${summary.losses} · 무 ${summary.draws}`,
  `매치업당 VP 차 ${summary.margin} ± ${summary.marginCI} (95%) ${Math.abs(summary.margin) > summary.marginCI ? '→ 차이 있음' : '→ 잡음 범위'}`,
  '',
  `| 지표 | 값 |${prev ? ' 비교 대상 |' : ''}`,
  `|---|---|${prev ? '---|' : ''}`,
  ...Object.entries(summary.metrics).map(([k, v]) => `| ${k} | ${v ?? '-'} |${prev ? ` ${(prev.metrics as Record<string, unknown>)[k] ?? '-'} |` : ''}`),
]
writeFileSync(join(out, 'summary.md'), lines.join('\n') + '\n')
console.log(lines.join('\n'))
