/**
 * 사용자 AI 평가(👍👎)를 전술 퍼즐 파일로 만든다 (src/autobattle/ratingPuzzles.ts).
 *
 *   node scripts/feedback-admin.mjs ratings /tmp/ratings.jsonl      (GCP_SA_KEY 필요)
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-rating-puzzles.ts --in /tmp/ratings.jsonl
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-puzzles.ts     (손 퍼즐 + 평가 퍼즐을 함께 푼다)
 *
 * 이미 있는 평가 id는 건너뛴다. 판을 되살릴 수 없는 평가(카드 id가 바뀜 등)는 이유와 함께 건너뛴다.
 * 결과: scripts/bench/rating-puzzles/<평가 id>.json — 커밋하면 야간 퍼즐 단계도 같이 푼다.
 */
import '../src/engine'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ratingToFile } from '../src/autobattle/ratingPuzzles'

const arg = (k: string, d = '') => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}
const input = arg('in')
if (!input || !existsSync(input)) throw new Error('--in ratings.jsonl (node scripts/feedback-admin.mjs ratings FILE)')
const dir = arg('out', 'scripts/bench/rating-puzzles')
mkdirSync(dir, { recursive: true })
let made = 0
for (const line of readFileSync(input, 'utf8').split('\n')) {
  if (!line.trim()) continue
  const r = JSON.parse(line)
  const file = join(dir, `${r.id}.json`)
  if (existsSync(file)) continue
  const f = ratingToFile(r)
  if (!f) {
    console.log(`건너뜀 ${r.id}: 판·수를 되살릴 수 없음 (${String(r.text ?? '').slice(0, 60)})`)
    continue
  }
  writeFileSync(file, JSON.stringify(f))
  made++
  console.log(`퍼즐 ${r.id}: ${f.vote === 'down' ? '👎' : '👍'} ${f.comment.slice(0, 60)}`)
}
console.log(`새 퍼즐 ${made}개 → ${dir}`)
