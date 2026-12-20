/**
 * 로스터 진화 탐색 (사용자 2026-12-20: 무작위 로스터를 계속 짜서 붙여 보며 좋은 조합을 찾는다).
 * 무작위 로스터 무리를 만들어 서로 붙이고 (진영 바꿔 두 판), 잘한 절반을 남기고 나머지는 남은 로스터를 조금 바꾼 자식으로 채운다.
 * 바꾸기 = 유닛 한두 개를 빼고 같은 진영 카드로 광물을 다시 채운다 (남긴 유닛 종류는 그대로). 세대가 지나며 살아남는 로스터에
 * 자주 함께 나오는 유닛 짝이 콤보 후보다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/roster-evolve.ts --pop 16 --gens 12 --games 4 --jobs 4 --look 0 --out /tmp/evo
 *   --race terran   한 종족만 (없으면 섞어서)
 *   --mineral 1000  광물 한도
 *   --resume        out/state.json에서 이어서
 *
 * 결과: out/gen-N.json (세대마다 로스터와 점수), out/report.md (명예의 전당 + 짝 통계), out/state.json
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Roster } from '../src/types'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../src/data/scenario'
import { RACE_DATA } from '../src/simulator/races'
import { randomRoster } from '../src/autobattle/rosterGen'
import { pick, seededRng, shuffle } from '../src/autobattle/rng'
import { runBattle, swapSides, type Matchup } from '../src/autobattle/runner'
import { rosterMineralTotal } from '../src/roster/rosterCalc'

const arg = (k: string, d = '') => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}

interface Job {
  pairs: { a: number; b: number; seed: number; matchup: Matchup }[]
  look: number
}

/* ── 일꾼: 짝마다 진영 바꿔 두 판, a 쪽 VP 차 합 ── */
if (process.argv.includes('--worker')) {
  const job = JSON.parse(readFileSync(arg('job'), 'utf8')) as Job
  for (const p of job.pairs) {
    let margin = 0
    for (const swap of [false, true]) {
      const m = swap ? swapSides(p.matchup) : p.matchup
      const as = swap ? 'B' : 'A'
      const bs = swap ? 'A' : 'B'
      try {
        const t = await runBattle({ ...m, aiParams: { A: { look: job.look }, B: { look: job.look } } }, p.seed * 2 + (swap ? 1 : 0), `e${p.seed}${swap ? 'x' : ''}`)
        margin += (t.vp[as] ?? 0) - (t.vp[bs] ?? 0)
      } catch {
        /* 한 판이 깨지면 0 */
      }
    }
    console.log('ROW ' + JSON.stringify({ a: p.a, b: p.b, margin }))
  }
  process.exit(0)
}

const out = arg('out', '/tmp/evo')
mkdirSync(out, { recursive: true })
const POP = Number(arg('pop', '16'))
const GENS = Number(arg('gens', '12'))
const GAMES = Number(arg('games', '4')) // 로스터마다 맞붙는 상대 수 (상대마다 2판)
const JOBS = Number(arg('jobs', '4'))
const LOOK = Number(arg('look', '0'))
const MINERAL = Number(arg('mineral', '1000'))
const raceId = arg('race')
const races = raceId ? RACE_DATA.filter((r) => r.id === raceId) : RACE_DATA
const rng = seededRng(Number(arg('seed', '20261220')))

interface Member {
  id: string
  roster: Roster
  born: number
  /** 지난 세대들의 VP 차 합·판 수 (살아남은 로스터는 누적) */
  sum: number
  n: number
}
let seq = 0
const raceOf = (r: Roster) => RACE_DATA.find((x) => x.id === r.raceId)!
const fresh = (gen: number): Member => {
  const race = pick(rng, races)
  const roster = randomRoster(race, rng, { mineralCap: MINERAL })
  return { id: `r${++seq}`, roster: { ...roster, name: `r${seq}` }, born: gen, sum: 0, n: 0 }
}
/** 유닛 한두 개를 빼고 같은 진영 카드로 다시 채운다 */
function mutate(p: Member, gen: number): Member {
  const race = raceOf(p.roster)
  const ids = p.roster.units.filter((e) => !e.summonedBy).map((e) => e.unitId)
  const drop = new Set(shuffle(rng, ids.map((_, i) => i)).slice(0, rng() < 0.5 ? 1 : 2))
  const keep = ids.filter((_, i) => !drop.has(i))
  const roster = randomRoster(race, rng, { mineralCap: MINERAL, factionCardId: p.roster.factionCardId, include: keep })
  return { id: `r${++seq}`, roster: { ...roster, name: `r${seq}<${p.id}` }, born: gen, sum: 0, n: 0 }
}

const statePath = join(out, 'state.json')
let pop: Member[]
let startGen = 0
if (process.argv.includes('--resume') && existsSync(statePath)) {
  const st = JSON.parse(readFileSync(statePath, 'utf8'))
  pop = st.pop
  startGen = st.gen
  seq = st.seq
} else pop = Array.from({ length: POP }, () => fresh(0))

const score = (m: Member) => (m.n ? m.sum / m.n : 0)

async function playGen(gen: number): Promise<void> {
  // 로스터마다 GAMES명의 다른 상대 (원형으로 섞어 짝짓기)
  const pairs: Job['pairs'] = []
  const order = shuffle(rng, pop.map((_, i) => i))
  for (let k = 1; k <= Math.ceil(GAMES / 2); k++)
    for (let i = 0; i < order.length; i++) {
      const a = order[i]
      const b = order[(i + k) % order.length]
      const seed = Math.floor(rng() * 2 ** 31)
      const mr = seededRng(seed)
      pairs.push({
        a,
        b,
        seed,
        matchup: { rosters: { A: pop[a].roster, B: pop[b].roster }, missionId: pick(mr, MISSION_CARDS).id, deploymentId: pick(mr, BATTLEFIELD_CARDS).id, scale: scaleForMineralCap(MINERAL), terrainSeed: Math.floor(mr() * 2 ** 31) },
      })
    }
  const chunks = Array.from({ length: JOBS }, (_, w) => pairs.filter((_, i) => i % JOBS === w)).filter((c) => c.length)
  await Promise.all(
    chunks.map(
      (c, w) =>
        new Promise<void>((res) => {
          const f = join(out, `job-${w}.json`)
          writeFileSync(f, JSON.stringify({ pairs: c, look: LOOK } satisfies Job))
          const p = spawn('npx', ['tsx', '--import', './scripts/ignore-css.mjs', 'scripts/roster-evolve.ts', '--worker', '--job', f], { stdio: ['ignore', 'pipe', 'inherit'] })
          let buf = ''
          p.stdout.on('data', (d) => {
            buf += d
            const lines = buf.split('\n')
            buf = lines.pop() ?? ''
            for (const l of lines)
              if (l.startsWith('ROW ')) {
                const r = JSON.parse(l.slice(4)) as { a: number; b: number; margin: number }
                pop[r.a].sum += r.margin
                pop[r.a].n += 2
                pop[r.b].sum -= r.margin
                pop[r.b].n += 2
              }
          })
          p.on('close', () => res())
        }),
    ),
  )
}

const unitsOf = (r: Roster) => [...new Set(r.units.filter((e) => !e.summonedBy).map((e) => e.unitId))]
const nameOf = (raceId: string, id: string) => RACE_DATA.find((x) => x.id === raceId)?.units.find((u) => u.id === id)?.name.ko ?? id
const describe = (r: Roster) => {
  const race = raceOf(r)
  const fc = race.factionCards.find((c) => c.id === r.factionCardId)
  return `${race.id} · ${fc?.name.ko ?? r.factionCardId} · ${rosterMineralTotal(race, r)} 광물: ${r.units.filter((e) => !e.summonedBy).map((e) => nameOf(r.raceId, e.unitId)).join(', ')}`
}

const hall: { gen: number; m: Member; score: number }[] = []
for (let gen = startGen; gen < GENS; gen++) {
  const t0 = Date.now()
  await playGen(gen)
  const ranked = [...pop].sort((a, b) => score(b) - score(a))
  writeFileSync(join(out, `gen-${gen}.json`), JSON.stringify(ranked.map((m) => ({ id: m.id, score: score(m), n: m.n, born: m.born, roster: m.roster })), null, 1))
  for (const m of ranked.slice(0, 3)) hall.push({ gen, m: JSON.parse(JSON.stringify(m)), score: score(m) })
  console.log(`gen ${gen}: ${Math.round((Date.now() - t0) / 1000)}s best ${score(ranked[0]).toFixed(2)} (${ranked[0].id}, ${ranked[0].n}판) ${describe(ranked[0].roster)}`)
  // 위 절반은 남기고 (점수는 누적), 아래 절반은 위 로스터의 자식 3/4 + 새 무작위 1/4
  const keep = ranked.slice(0, Math.ceil(POP / 2))
  const kids: Member[] = []
  while (keep.length + kids.length < POP) kids.push(rng() < 0.75 ? mutate(pick(rng, keep.slice(0, Math.max(2, Math.ceil(keep.length / 2)))), gen + 1) : fresh(gen + 1))
  pop = [...keep, ...kids]
  writeFileSync(statePath, JSON.stringify({ gen: gen + 1, seq, pop }))
}

/* ── 리포트: 오래 살아남은 로스터, 짝 통계 ── */
const all = new Map<string, { m: Member; gens: number }>()
for (let g = 0; g < GENS; g++) {
  const f = join(out, `gen-${g}.json`)
  if (!existsSync(f)) continue
  for (const x of JSON.parse(readFileSync(f, 'utf8')) as { id: string; score: number; n: number; born: number; roster: Roster }[]) {
    const old = all.get(x.id)
    all.set(x.id, { m: { id: x.id, roster: x.roster, born: x.born, sum: x.score * x.n, n: x.n }, gens: (old?.gens ?? 0) + 1 })
  }
}
const members = [...all.values()]
// 짝마다: 그 짝이 든 로스터의 평균 점수 vs 같은 종족 전체 평균, 살아남은 세대 수 합
const pairStat = new Map<string, { race: string; a: string; b: string; scores: number[]; gens: number }>()
for (const { m, gens } of members) {
  const us = unitsOf(m.roster).sort()
  for (let i = 0; i < us.length; i++)
    for (let j = i + 1; j < us.length; j++) {
      const k = `${m.roster.raceId}|${us[i]}|${us[j]}`
      const s = pairStat.get(k) ?? { race: m.roster.raceId, a: us[i], b: us[j], scores: [], gens: 0 }
      s.scores.push(score(m))
      s.gens += gens
      pairStat.set(k, s)
    }
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const raceMean = new Map<string, number>()
for (const r of RACE_DATA) raceMean.set(r.id, mean(members.filter((x) => x.m.roster.raceId === r.id).map((x) => score(x.m))))
const pairsOut = [...pairStat.values()].filter((s) => s.scores.length >= 3).map((s) => ({ ...s, lift: mean(s.scores) - (raceMean.get(s.race) ?? 0) })).sort((x, y) => y.lift * Math.sqrt(y.scores.length) - x.lift * Math.sqrt(x.scores.length))
const longest = [...members].sort((a, b) => b.gens - a.gens || score(b.m) - score(a.m)).slice(0, 8)
const lines = [
  `# 로스터 진화 탐색 (${GENS}세대 × ${POP}로스터, 로스터마다 세대당 ${GAMES}상대 × 2판, 광물 ${MINERAL}, 한 수 앞 보기 ${LOOK})`,
  '',
  '## 오래 살아남은 로스터',
  '',
  '| 로스터 | 살아남은 세대 | 평균 VP 차 (판) | 구성 |',
  '|---|---|---|---|',
  ...longest.map((x) => `| ${x.m.id} | ${x.gens} | ${score(x.m).toFixed(2)} (${x.m.n}) | ${describe(x.m.roster)} |`),
  '',
  '## 함께 나올 때 점수가 높은 유닛 짝 (같은 종족 평균 대비)',
  '',
  '| 종족 | 짝 | 로스터 수 | 평균 VP 차 | 종족 평균 대비 | 살아남은 세대 합 |',
  '|---|---|---|---|---|---|',
  ...pairsOut.slice(0, 20).map((s) => `| ${s.race} | ${nameOf(s.race, s.a)} + ${nameOf(s.race, s.b)} | ${s.scores.length} | ${mean(s.scores).toFixed(2)} | ${s.lift >= 0 ? '+' : ''}${s.lift.toFixed(2)} | ${s.gens} |`),
  '',
  '판 수가 적어 점수 차는 경향으로만 본다. 살아남은 세대가 길수록 여러 상대에게 꾸준히 이긴 로스터다.',
]
writeFileSync(join(out, 'report.md'), lines.join('\n') + '\n')
console.log(lines.join('\n'))
