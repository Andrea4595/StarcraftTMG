/**
 * 자동 상대 판단 시간 재기: AI 대 AI 판을 돌리며 판단(aiThink)마다 걸린 시간(aiTiming.ts)을 모아
 * 어디서 오래 걸리는지 markdown으로 정리한다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-timing.ts --pairs 1 --seed 1 --out /tmp/timing
 *   --pairs N    종족 조합(6)마다 로스터 쌍 N개
 *   --games F    판 기록 파일(자동 대전 games/*.json의 matchup)을 쉼표로: 이것만 돌린다
 *   --mineral M  광물 한도 (기본 1000)
 *   --only A-B   종족 조합만 (쉼표로, 예: zerg-protoss)
 *   --report     돌리지 않고 out/timing-*.json들로 리포트만 (여러 프로세스로 나눠 돌린 뒤)
 *   --records F  돌리지 않고 실제 판 기록(engine-logs JSON, decisions[].timing: 2026-12-22부터)을 쉼표로 받아 리포트만
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../src/data/scenario'
import { RACE_DATA } from '../src/simulator/races'
import { randomRoster } from '../src/autobattle/rosterGen'
import { pick, seededRng } from '../src/autobattle/rng'
import { runBattle, type Matchup } from '../src/autobattle/runner'
import { planToWire, type AiPlan, type AiTiming, type Game } from '../src/engine'
import { createHash } from 'node:crypto'

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}
const out = arg('out', 'ai-timing-out')
const seed0 = Number(arg('seed', '1'))
mkdirSync(out, { recursive: true })

/** 고른 수 한 줄: 종류 유닛 → 대상 */
function planText(g: Game, p: AiPlan): string {
  const name = (uid?: string) => (uid ? (g.units.find((u) => u.uid === uid)?.card.name.ko ?? uid) : '')
  switch (p.kind) {
    case 'pass':
      return '패스'
    case 'ability':
      return `능력 ${name(p.option.unit)}: ${p.option.ability.name.ko}`
    case 'shoot':
    case 'melee':
    case 'charge':
      return `${p.kind} ${name(p.unit)} → ${name(p.target)}`
    default:
      return `${p.kind} ${name(p.unit)}`
  }
}

interface Row {
  game: string
  round: number
  phase: string
  side: string
  units: number
  options: number
  plan: string
  /** 고른 수 전체(자리 포함)의 지문: 빠르게 고친 전후로 같은 수를 골랐는지 견준다 */
  sig?: string
  timing: AiTiming
}

const records = arg('records', '')
if (records)
  for (const f of records.split(',')) {
    const rec = JSON.parse(readFileSync(f, 'utf8')) as { id: string; decisions: { round: number; phase: string; side: string; plan: { kind?: string }; options: unknown[]; timing?: AiTiming }[] }
    const rows: Row[] = rec.decisions
      .filter((d) => d.timing)
      .map((d) => ({ game: rec.id, round: d.round, phase: d.phase, side: d.side, units: 0, options: d.options.length, plan: String(d.plan.kind ?? ''), timing: d.timing! }))
    writeFileSync(join(out, `timing-rec-${rec.id}.json`), JSON.stringify(rows))
  }
else if (!process.argv.includes('--report')) {
  const matchups: { id: string; m: Matchup; seed: number }[] = []
  const files = arg('games', '')
  if (files)
    for (const f of files.split(',')) {
      const seed = Number(/s(\d+)/.exec(f)?.[1] ?? seed0)
      matchups.push({ id: f.replace(/^.*\//, '').replace(/\.json$/, ''), m: JSON.parse(readFileSync(f, 'utf8')).matchup, seed })
    }
  else {
    const mineral = Number(arg('mineral', '1000'))
    /** --only zerg-zerg,zerg-protoss: 이 종족 조합만 (시드·로스터는 전체를 돌릴 때와 같다) */
    const only = arg('only', '').split(',').filter(Boolean)
    const rng = seededRng(seed0)
    let seed = seed0 * 100000
    for (let i = 0; i < RACE_DATA.length; i++)
      for (let j = i; j < RACE_DATA.length; j++)
        for (let k = 0; k < Number(arg('pairs', '1')); k++) {
          const m: Matchup = {
            rosters: { A: randomRoster(RACE_DATA[i], rng, { mineralCap: mineral }), B: randomRoster(RACE_DATA[j], rng, { mineralCap: mineral }) },
            missionId: pick(rng, MISSION_CARDS).id,
            deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
            scale: scaleForMineralCap(mineral),
            terrainSeed: Math.floor(rng() * 2 ** 31),
          }
          seed++
          if (only && !only.includes(`${RACE_DATA[i].id}-${RACE_DATA[j].id}`)) continue
          matchups.push({ id: `s${seed}-${RACE_DATA[i].id}-${RACE_DATA[j].id}`, m, seed })
        }
  }
  for (const { id, m, seed } of matchups) {
    const rows: Row[] = []
    const t0 = Date.now()
    const t = await runBattle(m, seed, id, {
      onDecision: (g, side, plan, options, timing) => {
        if (!timing) return
        const units = g.units.filter((u) => u.side === side && !u.activated && u.models.length > 0).length
        rows.push({ game: id, round: g.round, phase: g.phase, side, units, options: options.length, plan: planText(g, plan), sig: createHash('sha1').update(JSON.stringify(planToWire(plan))).digest('hex').slice(0, 10), timing })
      },
    })
    writeFileSync(join(out, `timing-${id}.json`), JSON.stringify(rows))
    const sum = rows.reduce((n, r) => n + r.timing.ms, 0)
    process.stdout.write(`${id}: ${rows.length}번 판단, 판단 합 ${(sum / 1000).toFixed(1)}s / 판 ${((Date.now() - t0) / 1000).toFixed(1)}s, 최대 ${(Math.max(0, ...rows.map((r) => r.timing.ms)) / 1000).toFixed(2)}s (VP ${t.vp.A}:${t.vp.B})\n`)
  }
}

// ── 리포트 ──
const rows: Row[] = readdirSync(out)
  .filter((f) => f.startsWith('timing-') && f.endsWith('.json'))
  .flatMap((f) => JSON.parse(readFileSync(join(out, f), 'utf8')) as Row[])
if (!rows.length) process.exit(0)
const s = (ms: number) => (ms / 1000).toFixed(2) + 's'
const pct = (xs: number[], q: number) => {
  const a = [...xs].sort((x, y) => x - y)
  return a[Math.min(a.length - 1, Math.floor(q * a.length))]
}
/** 구간의 자기 시간: 그 구간 시간 − 바로 아래 구간들 시간 */
const selfTimes = (t: AiTiming) => {
  const m = new Map(t.parts.map((p) => [p.path, p.ms]))
  const self = new Map<string, number>()
  const root = t.ms - t.parts.filter((p) => !p.path.includes(' > ')).reduce((n, p) => n + p.ms, 0)
  self.set('(판단 틀: 위 구간 밖)', root)
  for (const p of t.parts) {
    const kids = t.parts.filter((c) => c.path.startsWith(p.path + ' > ') && !c.path.slice(p.path.length + 3).includes(' > '))
    self.set(p.path, Math.max(0, (m.get(p.path) ?? 0) - kids.reduce((n, c) => n + c.ms, 0)))
  }
  return self
}

const total = rows.reduce((n, r) => n + r.timing.ms, 0)
const L: string[] = []
L.push(`# 자동 상대 판단 시간 (${new Set(rows.map((r) => r.game)).size}판, 판단 ${rows.length}번)`, '')
L.push(`판단 시간 합 ${s(total)}. 한 번에 중앙값 ${s(pct(rows.map((r) => r.timing.ms), 0.5))}, 90% ${s(pct(rows.map((r) => r.timing.ms), 0.9))}, 99% ${s(pct(rows.map((r) => r.timing.ms), 0.99))}, 최대 ${s(Math.max(...rows.map((r) => r.timing.ms)))}.`, '')

const walled = rows.filter((r) => r.timing.wallMs !== undefined)
if (walled.length) {
  const wall = walled.reduce((n, r) => n + r.timing.wallMs!, 0)
  const inside = walled.reduce((n, r) => n + r.timing.ms, 0)
  L.push(`워커 왕복 ${s(wall)} 중 판단 ${s(inside)}: 판 복사·전달에 ${s(wall - inside)} (${((100 * (wall - inside)) / wall).toFixed(1)}%). 20초 넘은 판단 ${walled.filter((r) => r.timing.wallMs! > 20000).length}번 (워커를 버리고 화면에서 다시 계산).`, '')
} else L.push(`20초 넘은 판단 ${rows.filter((r) => r.timing.ms > 20000).length}번 (화면에서는 워커 제한 시간 20초를 넘으면 워커를 버리고 화면에서 다시 계산한다: 그동안 화면이 멈춘다).`, '')

L.push('## 단계별', '', '| 단계 | 판단 수 | 합 | 중앙값 | 90% | 최대 | 1초 넘은 판단 |', '|---|---|---|---|---|---|---|')
for (const ph of ['movement', 'assault', 'combat']) {
  const xs = rows.filter((r) => r.phase === ph).map((r) => r.timing.ms)
  if (!xs.length) continue
  L.push(`| ${ph} | ${xs.length} | ${s(xs.reduce((a, b) => a + b, 0))} | ${s(pct(xs, 0.5))} | ${s(pct(xs, 0.9))} | ${s(Math.max(...xs))} | ${xs.filter((x) => x > 1000).length} |`)
}
L.push('')

// 경로별 (포함 시간)
const byPath = new Map<string, { ms: number; n: number }>()
const bySelf = new Map<string, number>()
const byLeaf = new Map<string, number>()
for (const r of rows) {
  for (const p of r.timing.parts) {
    const x = byPath.get(p.path) ?? { ms: 0, n: 0 }
    x.ms += p.ms
    x.n += p.n
    byPath.set(p.path, x)
  }
  for (const [path, ms] of selfTimes(r.timing)) {
    bySelf.set(path, (bySelf.get(path) ?? 0) + ms)
    const leaf = path.split(' > ').pop()!
    byLeaf.set(leaf, (byLeaf.get(leaf) ?? 0) + ms)
  }
}
L.push('## 무엇에 시간이 드나 (자기 시간을 이름별로 합침: 한 수 앞 보기 안에서 다시 부른 것 포함)', '', '| 구간 | 합 | 몫 |', '|---|---|---|')
for (const [k, ms] of [...byLeaf].sort((a, b) => b[1] - a[1]).slice(0, 20)) L.push(`| ${k} | ${s(ms)} | ${((100 * ms) / total).toFixed(1)}% |`)
L.push('')
L.push('## 경로별 포함 시간 (상위 30)', '', '| 경로 | 합 | 몫 | 들어간 횟수 |', '|---|---|---|---|')
for (const [k, x] of [...byPath].sort((a, b) => b[1].ms - a[1].ms).slice(0, 30)) L.push(`| ${k} | ${s(x.ms)} | ${((100 * x.ms) / total).toFixed(1)}% | ${x.n} |`)
L.push('')
L.push('## 가장 오래 걸린 판단 15개', '')
for (const r of [...rows].sort((a, b) => b.timing.ms - a.timing.ms).slice(0, 15)) {
  L.push(`- **${s(r.timing.ms)}** ${r.game} R${r.round} ${r.phase} ${r.side} (남은 유닛 ${r.units}, 후보 ${r.options}) → ${typeof r.plan === 'string' ? r.plan : String((r.plan as { kind?: string }).kind)}`)
  const self = [...selfTimes(r.timing)].sort((a, b) => b[1] - a[1]).slice(0, 4)
  L.push(`  - ${self.map(([p, ms]) => `${p} ${s(ms)}`).join(' · ')}`)
}
writeFileSync(join(out, 'report.md'), L.join('\n') + '\n')
process.stdout.write(`→ ${join(out, 'report.md')}\n`)
