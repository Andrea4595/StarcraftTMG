/** 자동 대전 한 판 다시 보기: 저장된 games/<id>.json의 matchup과 시드로 다시 돌리며 로그를 찍는다
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/auto-battle-one.ts <games/sNNN.json> [seed]
 */
import { readFileSync } from 'node:fs'
import { runBattle } from '../src/autobattle/runner'

const file = process.argv[2]
const { matchup } = JSON.parse(readFileSync(file, 'utf8'))
const seed = Number(process.argv[3] ?? /s(\d+)/.exec(file)?.[1])
const t = await runBattle(matchup, seed, `replay-${seed}`, { log: (l) => process.stdout.write(l + '\n') })
process.stdout.write(`\nVP ${t.vp.A}:${t.vp.B} rounds ${t.rounds} finished ${t.finished}\n`)
