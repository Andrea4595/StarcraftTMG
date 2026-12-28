/**
 * 작은 학습 시험 (2026-12-28, 강화학습 준비 2단계): 지금 AI가 후보를 내고, 학습한 쪽이 그중 하나를 고른다.
 * 교재 = 한 수 앞 보기(look 3)가 고른 수. 후보는 유닛 이름 없이 특징(src/engine/pickFeatures.ts)으로만 적는다.
 * 배운 가중치는 src/engine/pickWeights.ts, 켜는 손잡이는 aiParams 'pick' (1 = 한 수 앞 보기 대신 학습한 점수로 고름).
 *
 *   모으기: npx tsx --import ./scripts/ignore-css.mjs scripts/ai-pick.ts --collect --games 20 --seed 1 --out /tmp/pick
 *           (프로세스 여러 개로 --seed를 달리해 돌린다. 판마다 out/rows-s<seed>-<k>.jsonl)
 *   배우기: npx tsx --import ./scripts/ignore-css.mjs scripts/ai-pick.ts --fit --out /tmp/pick [--write]
 *           판 5개 중 하나는 따로 빼서 맞힌 비율을 잰다. --write면 src/engine/pickWeights.ts를 고쳐 쓴다.
 *   --human F.jsonl  사람 기록에서 뽑은 줄(scripts/ai-pick-human.ts, chosen = 사람이 고른 후보)도 따로 맞힌 비율을 잰다
 *   --teacher human  사람 기록으로 배운다 (한 수 앞 보기 기록은 맞힌 비율만)
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../src/data/scenario'
import { RACE_DATA } from '../src/simulator/races'
import { randomRoster } from '../src/autobattle/rosterGen'
import { pick, seededRng } from '../src/autobattle/rng'
import { runBattle, type Matchup } from '../src/autobattle/runner'
import { setLookRecorder } from '../src/engine/flow'
import { PICK_FEATURES, pickFeatures } from '../src/engine/pickFeatures'

const arg = (k: string, d = '') => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}
const out = arg('out', 'ai-pick-out')
mkdirSync(out, { recursive: true })

export interface PickRow {
  game: string
  round: number
  phase: string
  side: string
  kinds: string[]
  feats: number[][]
  chosen: number
  scores: number[]
}

if (process.argv.includes('--collect')) {
  const seed0 = Number(arg('seed', '1'))
  const games = Number(arg('games', '10'))
  // 시험지(v1~v5: 시드 100000~900000대)와 겹치지 않는 시드
  const rng = seededRng(5_000_000 + seed0)
  for (let k = 0; k < games; k++) {
    const i = Math.floor(rng() * RACE_DATA.length)
    const j = Math.floor(rng() * RACE_DATA.length)
    const m: Matchup = {
      rosters: { A: randomRoster(RACE_DATA[i], rng, { mineralCap: 1000 }), B: randomRoster(RACE_DATA[j], rng, { mineralCap: 1000 }) },
      missionId: pick(rng, MISSION_CARDS).id,
      deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
      scale: scaleForMineralCap(1000),
      terrainSeed: Math.floor(rng() * 2 ** 31),
    }
    const id = `s${seed0}-${k}`
    const file = join(out, `rows-${id}.jsonl`)
    if (existsSync(file)) continue
    const rows: PickRow[] = []
    setLookRecorder((g, side, cands, chosen, scores) => {
      rows.push({ game: id, round: g.round, phase: g.phase, side, kinds: cands.map((c) => c.plan.kind), feats: pickFeatures(g, side, cands).map((f) => f.map((x) => Math.round(x * 1e4) / 1e4)), chosen, scores: scores.map((x) => (Number.isFinite(x) ? Math.round(x * 1e3) / 1e3 : -999)) })
    })
    const t0 = Date.now()
    const t = await runBattle(m, seed0 * 1000 + k, id, {})
    setLookRecorder(null)
    writeFileSync(file, rows.map((r) => JSON.stringify(r) + '\n').join(''))
    process.stdout.write(`${id} ${RACE_DATA[i].id}-${RACE_DATA[j].id}: ${rows.length}번 견줌, ${((Date.now() - t0) / 1000).toFixed(0)}s, VP ${t.vp.A}:${t.vp.B}\n`)
  }
  process.exit(0)
}

/* ── 배우기: 조건부 로짓 (판단마다 후보끼리 softmax), L2 ── */
const readRows = (files: string[]): PickRow[] => files.flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as PickRow))
const aiRows = readRows(readdirSync(out).filter((f) => f.startsWith('rows-') && f.endsWith('.jsonl')).map((f) => join(out, f))).filter((r) => r.chosen >= 0 && r.feats.length >= 2)
// --teacher human: 사람 기록(--human)으로 배운다 (한 수 앞 보기 기록은 맞힌 비율만 잰다)
const teacherHuman = arg('teacher') === 'human'
const humanRows = arg('human') && existsSync(arg('human')) ? readRows([arg('human')]).filter((r) => r.chosen >= 0 && r.feats.length >= 2) : []
const rows = teacherHuman ? humanRows : aiRows
const games = [...new Set(rows.map((r) => r.game))].sort()
const held = new Set(games.filter((_, i) => i % 5 === 4))
const train = rows.filter((r) => !held.has(r.game))
const test = rows.filter((r) => held.has(r.game))
const D = PICK_FEATURES.length
// 특징마다 크기를 맞춘다 (학습만 빠르게: 가중치는 원래 크기로 되돌려 적는다)
const sd = new Array(D).fill(0).map((_, d) => {
  const xs = train.flatMap((r) => r.feats.map((f) => f[d] ?? 0))
  const m = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length)) || 1
})
const score = (w: number[], f: number[]) => f.reduce((s, x, d) => s + (x / sd[d]) * w[d], 0)
function fit(data: PickRow[], l2: number, iters = 400): number[] {
  const w = new Array(D).fill(0)
  // 시작점: 가중치 비율만 믿는 지금 AI (wRatio)
  w[PICK_FEATURES.indexOf('wRatio')] = sd[PICK_FEATURES.indexOf('wRatio')]
  const m = new Array(D).fill(0)
  const v = new Array(D).fill(0)
  const lr = 0.05
  for (let it = 1; it <= iters; it++) {
    const g = new Array(D).fill(0)
    for (const r of data) {
      const s = r.feats.map((f) => score(w, f))
      const mx = Math.max(...s)
      const e = s.map((x) => Math.exp(x - mx))
      const Z = e.reduce((a, b) => a + b, 0)
      r.feats.forEach((f, k) => {
        const p = e[k] / Z - (k === r.chosen ? 1 : 0)
        for (let d = 0; d < D; d++) g[d] += (p * (f[d] ?? 0)) / sd[d]
      })
    }
    for (let d = 0; d < D; d++) {
      const gd = g[d] / data.length + l2 * w[d]
      m[d] = 0.9 * m[d] + 0.1 * gd
      v[d] = 0.999 * v[d] + 0.001 * gd * gd
      w[d] -= (lr * (m[d] / (1 - 0.9 ** it))) / (Math.sqrt(v[d] / (1 - 0.999 ** it)) + 1e-8)
    }
  }
  return w
}
const acc = (data: PickRow[], pickOf: (r: PickRow) => number) => (data.length ? data.filter((r) => pickOf(r) === r.chosen).length / data.length : 0)
/** 행동 종류만 맞힌 비율 (사격·질주·돌격 등: 이동 자리가 조금 달라도 맞힌 것으로) */
const kindAcc = (data: PickRow[], pickOf: (r: PickRow) => number) => (data.length ? data.filter((r) => r.kinds[pickOf(r)] === r.kinds[r.chosen]).length / data.length : 0)
const pct = (x: number) => (100 * x).toFixed(1) + '%'
const argmax = (xs: number[]) => xs.reduce((b, x, i) => (x > xs[b] ? i : b), 0)
const wTopPick = (r: PickRow) => argmax(r.feats.map((f) => f[PICK_FEATURES.indexOf('wRatio')]))
const L: string[] = []
L.push(`# 학습한 후보 고르기 (교재: ${teacherHuman ? '사람' : '한 수 앞 보기'}): 판 ${games.length} (따로 뺀 판 ${held.size}), 견줌 ${rows.length} (배움 ${train.length} / 시험 ${test.length})`, '')
L.push(`교재 = 가중치 1위: 배움 ${(100 * acc(train, wTopPick)).toFixed(1)}%, 시험 ${(100 * acc(test, wTopPick)).toFixed(1)}% (이게 '지금 AI 가중치만'의 맞힌 비율), 행동 종류만 ${pct(kindAcc(test, wTopPick))}`, '')
let best: { l2: number; w: number[]; a: number } | null = null
for (const l2 of [0.1, 0.01, 0.001]) {
  const w = fit(train, l2)
  const a = acc(test, (r) => argmax(r.feats.map((f) => score(w, f))))
  L.push(`- L2 ${l2}: 배움 ${(100 * acc(train, (r) => argmax(r.feats.map((f) => score(w, f))))).toFixed(1)}%, 시험 ${(100 * a).toFixed(1)}%, 행동 종류만 ${pct(kindAcc(test, (r) => argmax(r.feats.map((f) => score(w, f)))))}`)
  if (!best || a > best.a) best = { l2, w, a }
}
const wRaw = best!.w.map((x, d) => Math.round((x / sd[d]) * 1e4) / 1e4)
L.push('', `고른 L2 ${best!.l2}. 가중치 (원래 크기):`, '', '| 특징 | 가중치 |', '|---|---|', ...PICK_FEATURES.map((k, d) => `| ${k} | ${wRaw[d]} |`), '')
// 종류별: 한 수 앞 보기가 가중치 1위를 뒤집은 판단에서 맞힌 비율
const flipped = test.filter((r) => wTopPick(r) !== r.chosen)
L.push(`뒤집은 판단 ${flipped.length}개 (시험)에서 맞힘: ${(100 * acc(flipped, (r) => argmax(r.feats.map((f) => score(best!.w, f))))).toFixed(1)}%`)
const other = teacherHuman ? aiRows : humanRows
if (other.length)
  L.push('', `${teacherHuman ? '한 수 앞 보기' : '사람'} 기록 ${other.length}개: 가중치 1위 ${pct(acc(other, wTopPick))} (종류 ${pct(kindAcc(other, wTopPick))}), 학습 ${pct(acc(other, (r) => argmax(r.feats.map((f) => score(best!.w, f)))))} (종류 ${pct(kindAcc(other, (r) => argmax(r.feats.map((f) => score(best!.w, f)))))})`)
writeFileSync(join(out, 'fit.md'), L.join('\n') + '\n')
console.log(L.join('\n'))
if (process.argv.includes('--write'))
  writeFileSync(
    'src/engine/pickWeights.ts',
    `/** 학습한 후보 고르기 가중치 (pickFeatures.ts PICK_FEATURES 순서). scripts/ai-pick.ts --fit --write 가 쓴다 (판 ${games.length}, 시험 맞힘 ${(100 * best!.a).toFixed(1)}%) */\nexport const PICK_WEIGHTS: readonly number[] = ${JSON.stringify(wRaw)}\n`,
  )
