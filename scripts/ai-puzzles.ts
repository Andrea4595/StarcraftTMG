/**
 * 전술 퍼즐 시험지 (src/autobattle/puzzles.ts): 퍼즐마다 AI 첫 행동을 여러 번 뽑아 전술에 맞힌 비율.
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-puzzles.ts [--tries 20] [--params f.json]
 */
import { existsSync, readFileSync } from 'node:fs'
import { PUZZLES, solvePuzzle } from '../src/autobattle/puzzles'
import { setAiParams } from '../src/engine'

const arg = (k: string, d = '') => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}
const tries = Number(arg('tries', '20'))
const pf = arg('params')
const params = pf && existsSync(pf) ? JSON.parse(readFileSync(pf, 'utf8')) : {}
setAiParams({ A: params, B: params })
let total = 0
for (const pz of PUZZLES) {
  const r = await solvePuzzle(pz, tries)
  total += r.ok / tries
  const counts = new Map<string, number>()
  for (const p of r.plans) counts.set(p, (counts.get(p) ?? 0) + 1)
  console.log(`${r.ok === tries ? '✓' : '✗'} ${pz.id} ${r.ok}/${tries} — ${pz.rule}`)
  if (r.ok < tries) console.log(`    ${[...counts].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} ×${n}`).join(', ')}`)
}
console.log(`PUZZLES ${(total / PUZZLES.length).toFixed(3)}`)
