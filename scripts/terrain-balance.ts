/**
 * 전장·지형 테마별 유불리: 판(전장 카드 × 규모 × 테마)마다 무작위 로스터 매치업을 만들고, ai-bench로 진영을 바꿔 두 판씩 돌린 뒤
 * 같은 로스터가 A(파랑)일 때와 B(빨강)일 때 VP 차이로 '파랑 쪽이 얼마나 유리한가'를 잰다 (로스터 세기는 진영 교대로 지워진다).
 *
 *   시험지:  npx tsx --import ./scripts/ignore-css.mjs scripts/terrain-balance.ts --make 10 --scale skirmish --suite /tmp/s.json (Actions 시간 제한 때문에 홀짝으로 -1·-2 두 파일로 나눠 둔다)
 *   한 테마만: --theme lostTemple
 *   돌리기:  scripts/ai-bench.ts --suite scripts/bench/terrain-skirmish-1.json --cand scripts/bench/base-look0.json --base scripts/bench/base-look0.json --jobs 4 --out OUT
 *   보고서:  npx tsx --import ./scripts/ignore-css.mjs scripts/terrain-balance.ts --report OUT/games.jsonl --suite scripts/bench/terrain-skirmish-1.json (여럿은 쉼표로: --report a,b --suite a,b)
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { BATTLEFIELD_CARDS, MISSION_CARDS } from '../src/data/scenario'
import { RACE_DATA } from '../src/simulator/races'
import { randomRoster } from '../src/autobattle/rosterGen'
import { pick, seededRng } from '../src/autobattle/rng'
import type { Matchup } from '../src/autobattle/runner'
import { TERRAIN_THEMES } from '../src/engine'

const arg = (k: string, d = '') => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}
type Scale = 'skirmish' | 'standard'
interface Row { seed: number; swap: boolean; margin: number }
interface Suite { version: string; made: string; matchups: { seed: number; matchup: Matchup }[] }

const make = Number(arg('make', '0'))
if (make) {
  const scale = arg('scale', 'skirmish') as Scale
  const cap = scale === 'skirmish' ? 1000 : 2000
  const first = Number(arg('first', scale === 'skirmish' ? '1100000' : '1200000'))
  const matchups: Suite['matchups'] = []
  let seed = first
  for (const card of BATTLEFIELD_CARDS)
    for (const theme of TERRAIN_THEMES.filter((t) => !arg('theme') || t.id === arg('theme')))
      for (let k = 0; k < make; k++, seed++) {
        const rng = seededRng(seed * 104729)
        const i = Math.floor(rng() * RACE_DATA.length)
        const j = Math.floor(rng() * RACE_DATA.length)
        const m: Matchup = {
          rosters: { A: randomRoster(RACE_DATA[i], rng, { mineralCap: cap }), B: randomRoster(RACE_DATA[j], rng, { mineralCap: cap }) },
          missionId: pick(rng, MISSION_CARDS).id,
          deploymentId: card.id,
          scale,
          terrainSeed: Math.floor(rng() * 2 ** 31),
          terrainTheme: theme.id,
        }
        m.rosters.A.name = `${RACE_DATA[i].id}#${seed}a`
        m.rosters.B.name = `${RACE_DATA[j].id}#${seed}b`
        matchups.push({ seed, matchup: m })
      }
  writeFileSync(arg('suite'), JSON.stringify({ version: `terrain-${scale}`, made: new Date().toISOString().slice(0, 10), matchups }))
  console.log(`${matchups.length} matchups → ${arg('suite')}`)
  process.exit(0)
}

// 보고서: 매치업마다 파랑 이점 = (원래 판 차이 − 바꾼 판 차이) / 2 (원래 판 margin = A−B, 바꾼 판 margin = B−A 기준 후보 쪽)
const pairs: { card: string; scale: string; theme: string; adv: number }[] = []
const sfs = arg('suite').split(',')
for (const [k, rf] of arg('report').split(',').filter(Boolean).entries()) {
  const sf = sfs[k]
  const suite = JSON.parse(readFileSync(sf, 'utf8')) as Suite
  const bySeed = new Map(suite.matchups.map((x) => [x.seed, x.matchup]))
  const rows = readFileSync(rf, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Row)
  const g = new Map<number, Row[]>()
  for (const r of rows) g.set(r.seed, [...(g.get(r.seed) ?? []), r])
  for (const [seed, rs] of g) {
    const a = rs.find((r) => !r.swap)
    const b = rs.find((r) => r.swap)
    const m = bySeed.get(seed)
    if (!a || !b || !m) continue
    pairs.push({ card: m.deploymentId, scale: m.scale, theme: m.terrainTheme ?? 'lostTemple', adv: (a.margin - b.margin) / 2 })
  }
}
const stat = (xs: number[]) => {
  const n = xs.length
  const mean = xs.reduce((s, x) => s + x, 0) / Math.max(1, n)
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, n - 1))
  return { n, mean, ci: n > 1 ? (1.96 * sd) / Math.sqrt(n) : NaN }
}
const fmt = (xs: number[]) => {
  const s = stat(xs)
  const sig = Math.abs(s.mean) > s.ci ? (s.mean > 0 ? ' **파랑 유리**' : ' **빨강 유리**') : ''
  return `${s.mean >= 0 ? '+' : ''}${s.mean.toFixed(2)} ±${s.ci.toFixed(2)} (${s.n})${sig}`
}
const cardName = (id: string) => BATTLEFIELD_CARDS.find((c) => c.id === id)?.sides.standard.name.ko ?? id
const themeName = (id: string) => TERRAIN_THEMES.find((t) => t.id === id)?.name.ko ?? id
const by = <K extends string>(key: (p: (typeof pairs)[number]) => K) => {
  const m = new Map<K, number[]>()
  for (const p of pairs) m.set(key(p), [...(m.get(key(p)) ?? []), p.adv])
  return [...m].sort((a, b) => Math.abs(stat(b[1]).mean) - Math.abs(stat(a[1]).mean))
}
const out: string[] = ['# 전장·테마별 파랑(A) 이점, VP (같은 로스터를 진영만 바꿔 두 판, 95% 구간)', '', `매치업 ${pairs.length}개. 전체: ${fmt(pairs.map((p) => p.adv))}`, '']
out.push('## 전장 × 규모', '', ...by((p) => `${cardName(p.card)} · ${p.scale}`).map(([k, xs]) => `- ${k}: ${fmt(xs)}`), '')
out.push('## 테마 × 규모', '', ...by((p) => `${themeName(p.theme)} · ${p.scale}`).map(([k, xs]) => `- ${k}: ${fmt(xs)}`), '')
out.push('## 판 (전장 × 규모 × 테마), 치우침 큰 순 상위 15', '', ...by((p) => `${cardName(p.card)} · ${p.scale} · ${themeName(p.theme)}`).slice(0, 15).map(([k, xs]) => `- ${k}: ${fmt(xs)}`), '')
writeFileSync(arg('out', '/tmp/terrain-balance.md'), out.join('\n'))
console.log(out.join('\n'))
