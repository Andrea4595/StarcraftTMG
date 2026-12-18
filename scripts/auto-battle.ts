/**
 * 자동 대전 묶음 실행: 종족 조합마다 무작위 로스터·임무·전개 카드로 AI 대 AI를 돌리고
 * (같은 시드로 진영을 바꿔 한 번 더) 판 기록(JSON)과 특이사항 리포트(markdown)를 남긴다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/auto-battle.ts --pairs 6 --seed 1 --out /tmp/auto
 *   --pairs N   종족 조합마다 로스터 쌍 N개 (판 수 = 조합 6 × N × 2)
 *   --races terran,zerg   이 종족만
 *   --only 5            조합 번호 하나만 (0부터, 디버그용)
 *   --mineral 1000        광물 한도 (1000 이하면 국지전)
 *   --report              돌리지 않고 out/games의 판들로 리포트만 다시 만든다 (여러 프로세스를 나눠 돌린 뒤)
 *   --check               불변식 검사기(invariants.ts)를 매 상태에 돌려 판 기록에 violations를 남기고,
 *                         리포트 때 out/invariants.md로 종류별 개수와 예시 판을 모은다
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../src/data/scenario'
import { RACE_DATA } from '../src/simulator/races'
import { randomRoster } from '../src/autobattle/rosterGen'
import { pick, seededRng } from '../src/autobattle/rng'
import { runBattle, swapSides, type Matchup } from '../src/autobattle/runner'
import { buildReport } from '../src/autobattle/report'
import type { BattleTrace } from '../src/autobattle/trace'
import { invariantChecker, type Violation } from '../src/autobattle/invariants'

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}
const pairsN = Number(arg('pairs', '3'))
const seed0 = Number(arg('seed', '1'))
const out = arg('out', 'auto-battle-out')
const mineral = Number(arg('mineral', '1000'))
const raceIds = arg('races', '').split(',').filter(Boolean)
const races = RACE_DATA.filter((r) => !raceIds.length || raceIds.includes(r.id))
const scale = scaleForMineralCap(mineral)

mkdirSync(join(out, 'games'), { recursive: true })
const rng = seededRng(seed0)
const traces: BattleTrace[] = []
const combos: [number, number][] = []
for (let i = 0; i < races.length; i++) for (let j = i; j < races.length; j++) combos.push([i, j])

let seed = seed0 * 100000
const reportOnly = process.argv.includes('--report')
const check = process.argv.includes('--check')
const violations: { game: string; v: Violation }[] = []
let checked = 0
if (reportOnly)
  for (const f of readdirSync(join(out, 'games'))) {
    const d = JSON.parse(readFileSync(join(out, 'games', f), 'utf8'))
    if (d.trace) traces.push(d.trace)
    if (d.violations) checked++
    for (const v of (d.violations ?? []) as Violation[]) violations.push({ game: f.replace(/\.json$/, ''), v })
  }
const t0 = Date.now()
if (!reportOnly)
for (const [i, j] of combos)
  for (let k = 0; k < pairsN; k++) {
    const m: Matchup = {
      rosters: { A: randomRoster(races[i], rng, { mineralCap: mineral }), B: randomRoster(races[j], rng, { mineralCap: mineral }) },
      missionId: pick(rng, MISSION_CARDS).id,
      deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
      scale,
      terrainSeed: Math.floor(rng() * 2 ** 31),
    }
    m.rosters.A.name = `${races[i].id}#${k + 1}a`
    m.rosters.B.name = `${races[j].id}#${k + 1}b`
    seed++
    for (const [tag, mm] of [['', m], ['x', swapSides(m)]] as const) {
      const id = `s${seed}${tag}`
      writeFileSync(join(out, 'games', `${id}.json`), JSON.stringify({ matchup: mm }))
      try {
        const checker = check ? invariantChecker() : null
        const found: Violation[] = []
        const t = await runBattle(mm, seed, id, checker ? { onGame: (g) => found.push(...checker(g)) } : {})
        traces.push(t)
        for (const v of found) violations.push({ game: id, v })
        if (checker) checked++
        writeFileSync(join(out, 'games', `${id}.json`), JSON.stringify({ trace: t, matchup: mm, ...(checker ? { violations: found } : {}) }))
        process.stdout.write(`${id} ${races[i].id} vs ${races[j].id} ${t.vp.A}:${t.vp.B}${t.finished ? '' : ' (unfinished)'}\n`)
      } catch (e) {
        process.stdout.write(`${id} ERROR ${(e as Error).message}\n`)
      }
    }
  }
const rep = buildReport(traces, { title: `자동 대전 리포트 (${traces.length}판, 광물 ${mineral})` })
writeFileSync(join(out, 'report.md'), rep.markdown)
writeFileSync(join(out, 'aggregates.json'), JSON.stringify(rep.aggregates.map(({ games: _g, ...a }) => a), null, 1))
if (checked) {
  const byKind = new Map<string, { game: string; v: Violation }[]>()
  for (const x of violations) byKind.set(x.v.kind, [...(byKind.get(x.v.kind) ?? []), x])
  const lines = [`# 불변식 위반 (${checked}판 검사)`, '']
  if (!violations.length) lines.push('위반 없음')
  for (const [kind, xs] of [...byKind].sort((a, b) => b[1].length - a[1].length)) {
    lines.push(`## ${kind}: ${xs.length}건, ${new Set(xs.map((x) => x.game)).size}판`, '')
    for (const x of xs.slice(0, 8)) lines.push(`- ${x.game} R${x.v.round} ${x.v.phase} ${x.v.uid}: ${x.v.detail}`)
    lines.push('')
  }
  writeFileSync(join(out, 'invariants.md'), lines.join('\n'))
  process.stdout.write(`invariant violations: ${violations.length} → ${out}/invariants.md\n`)
}
process.stdout.write(`\n${traces.length} games in ${((Date.now() - t0) / 1000).toFixed(0)}s → ${out}/report.md\n`)
