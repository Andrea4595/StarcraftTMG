/**
 * 반복 자동 대전으로 AI 가중치 손잡이(src/engine/aiParams.ts)를 조정한다.
 *
 * 같은 로스터·임무·지형 쌍에서 후보 값과 기준 값을 맞붙이고 (진영을 바꿔 한 번 더),
 * 후보가 이기면 기준으로 삼는다 (1+1 진화 전략: 손잡이 몇 개를 무작위로 키우거나 줄여 본다).
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-tune.ts --iters 10 --pairs 12 --jobs 4 --out /tmp/tune
 *   --iters N   후보를 몇 번 시험할지
 *   --pairs N   후보마다 로스터 쌍 수 (판 수 = 2N, 진영 바꿔 한 번씩)
 *   --jobs N    동시에 돌릴 프로세스 수
 *   --seed N    로스터·임무 시드 (반복마다 다른 쌍을 쓴다: 과적합 방지)
 *   --start f   시작 기준 값 (JSON, 없으면 기본 1)
 *
 * 결과는 out/tune.jsonl (시험마다 한 줄)과 out/best.json.
 */
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../src/data/scenario'
import { RACE_DATA } from '../src/simulator/races'
import { randomRoster } from '../src/autobattle/rosterGen'
import { pick, seededRng } from '../src/autobattle/rng'
import { runBattle, type Matchup } from '../src/autobattle/runner'
import { TUNE_KEYS, DEFAULT_AI, type AiParams } from '../src/engine/aiParams'

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}

/** 매치업 하나: 로스터 쌍 k (시드 s) */
function matchup(seed: number): Matchup {
  const rng = seededRng(seed)
  const i = Math.floor(rng() * RACE_DATA.length)
  const j = Math.floor(rng() * RACE_DATA.length)
  return {
    rosters: { A: randomRoster(RACE_DATA[i], rng, { mineralCap: 1000 }), B: randomRoster(RACE_DATA[j], rng, { mineralCap: 1000 }) },
    missionId: pick(rng, MISSION_CARDS).id,
    deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
    scale: scaleForMineralCap(1000),
    terrainSeed: Math.floor(rng() * 2 ** 31),
  }
}

/* ── 일꾼: 매치업 시드 목록을 받아 후보(cand)가 양쪽 진영을 한 번씩 맡은 판의 VP 차이를 낸다 ── */
if (process.argv.includes('--worker')) {
  const job = JSON.parse(arg('job', '{}')) as { seeds: number[]; cand: AiParams; base: AiParams }
  const out: { seed: number; margin: number; win: number }[] = []
  for (const s of job.seeds) {
    const m = matchup(s)
    for (const swap of [false, true]) {
      // 두 번째 판은 후보가 B 쪽(로스터 B)을 맡는다 (예전엔 swapSides로 진영만 바뀌어 후보가 늘 로스터 A를 맡았다)
      const mm = m
      const candSide = swap ? 'B' : 'A'
      const t = await runBattle({ ...mm, aiParams: { [candSide]: job.cand, [candSide === 'A' ? 'B' : 'A']: job.base } }, s * 2 + (swap ? 1 : 0), `t${s}${swap ? 'x' : ''}`)
      const me = t.vp[candSide] ?? 0
      const them = t.vp[candSide === 'A' ? 'B' : 'A'] ?? 0
      out.push({ seed: s, margin: me - them, win: Math.sign(me - them) })
    }
  }
  process.stdout.write(`RESULT ${JSON.stringify(out)}\n`)
  process.exit(0)
}

const iters = Number(arg('iters', '5'))
const pairs = Number(arg('pairs', '12'))
const jobs = Number(arg('jobs', '4'))
const seed0 = Number(arg('seed', '1'))
const out = arg('out', 'ai-tune-out')
mkdirSync(out, { recursive: true })
const startFile = arg('start', '')
// 한 수 앞 보기는 판이 몇 배 느려서 학습 중에는 양쪽 모두 끈다 (가중치 손잡이만 찾는다). best.json에는 남기지 않아 시험지 비교 때는 기본값(켬)을 쓴다
let best: AiParams = { ...DEFAULT_AI, ...(startFile && existsSync(startFile) ? JSON.parse(readFileSync(startFile, 'utf8')) : {}), look: 0 }
const rng = seededRng(seed0 * 7919)

function evaluate(cand: AiParams, base: AiParams, seeds: number[]): Promise<{ margin: number; win: number }[]> {
  const chunks: number[][] = Array.from({ length: jobs }, () => [])
  seeds.forEach((s, i) => chunks[i % jobs].push(s))
  return Promise.all(
    chunks
      .filter((c) => c.length)
      .map(
        (c) =>
          new Promise<{ margin: number; win: number }[]>((res, rej) => {
            const p = spawn('npx', ['tsx', '--import', './scripts/ignore-css.mjs', 'scripts/ai-tune.ts', '--worker', '--job', JSON.stringify({ seeds: c, cand, base })], { stdio: ['ignore', 'pipe', 'inherit'] })
            let buf = ''
            p.stdout.on('data', (d) => (buf += d))
            p.on('close', () => {
              const line = buf.split('\n').find((l) => l.startsWith('RESULT '))
              if (!line) return rej(new Error('worker failed'))
              res(JSON.parse(line.slice(7)))
            })
          }),
      ),
  ).then((r) => r.flat())
}

/** 손잡이 1~3개를 ×0.6~1.6 범위에서 바꾼 후보 */
function mutate(p: AiParams): AiParams {
  const c = { ...p }
  const n = 1 + Math.floor(rng() * 3)
  for (let i = 0; i < n; i++) {
    const k = TUNE_KEYS[Math.floor(rng() * TUNE_KEYS.length)]
    // 기본 0(꺼짐)인 손잡이는 곱해서는 못 움직이니 작은 값에서 켜 본다
    const from = c[k] === 0 ? 0.5 : c[k]
    c[k] = Math.round(Math.min(3, Math.max(0.2, from * Math.exp((rng() * 2 - 1) * 0.5))) * 100) / 100
  }
  return c
}

for (let it = 0; it < iters; it++) {
  const cand = mutate(best)
  // 반복마다 새 매치업: 특정 로스터에 맞춘 값이 아니라 두루 나은 값을 찾는다
  const seeds = Array.from({ length: pairs }, (_, k) => seed0 * 1_000_000 + it * 1000 + k)
  const t0 = Date.now()
  const r = await evaluate(cand, best, seeds)
  const margin = r.reduce((n, x) => n + x.margin, 0) / r.length
  const wins = r.filter((x) => x.win > 0).length
  const losses = r.filter((x) => x.win < 0).length
  // 이긴 판이 진 판보다 확실히 많을 때만 바꾼다 (부호 검정 근사: 차이가 √판수 이상)
  const accept = wins - losses >= Math.max(2, Math.sqrt(wins + losses)) && margin > 0
  if (accept) best = cand
  const rec = { it, cand, margin: Math.round(margin * 100) / 100, wins, losses, draws: r.length - wins - losses, accept, sec: Math.round((Date.now() - t0) / 1000) }
  appendFileSync(join(out, 'tune.jsonl'), JSON.stringify(rec) + '\n')
  const { look: _look, ...saved } = best
  writeFileSync(join(out, 'best.json'), JSON.stringify(saved, null, 2))
  console.log(`#${it} ${accept ? '채택' : '기각'} 승${wins} 패${losses} 무${rec.draws} VP차 ${rec.margin} (${rec.sec}s) ${JSON.stringify(cand)}`)
}
console.log('best', JSON.stringify(best))
