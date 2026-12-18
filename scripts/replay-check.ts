/**
 * 같은 판 재현 검사를 여러 판: npx tsx --import ./scripts/ignore-css.mjs scripts/replay-check.ts --games 12 --seed 1
 * 판마다 무작위 로스터·임무·전개·지형으로 AI 대 AI를 돌린 뒤, 선택 기록만으로 다시 돌려 끝 상태를 비교한다.
 */
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../src/data/scenario'
import { randomRoster } from '../src/autobattle/rosterGen'
import { pick, seededRng } from '../src/autobattle/rng'
import { checkReplay } from '../src/autobattle/replayCheck'
import type { Matchup } from '../src/autobattle/runner'
import { RACE_DATA } from '../src/simulator/races'

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}
const games = Number(arg('games', '6'))
const seed0 = Number(arg('seed', '1'))
const mineral = Number(arg('mineral', '1000'))
const rng = seededRng(seed0)
let bad = 0
for (let k = 0; k < games; k++) {
  const a = pick(rng, RACE_DATA)
  const b = pick(rng, RACE_DATA)
  const m: Matchup = {
    rosters: { A: randomRoster(a, rng, { mineralCap: mineral }), B: randomRoster(b, rng, { mineralCap: mineral }) },
    missionId: pick(rng, MISSION_CARDS).id,
    deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
    scale: scaleForMineralCap(mineral),
    terrainSeed: Math.floor(rng() * 2 ** 31),
  }
  const seed = seed0 * 1000 + k
  const t0 = Date.now()
  const r = await checkReplay(m, seed)
  if (!r.ok) bad++
  const cmds = r.entries.filter((e) => 'c' in e).length
  process.stdout.write(`${r.ok ? 'OK  ' : 'FAIL'} s${seed} ${a.id} vs ${b.id} ${m.missionId}: ${cmds} commands, ${r.entries.length - cmds} reactions, R${r.rounds}, ${((Date.now() - t0) / 1000).toFixed(0)}s${r.problem ? ` — ${r.problem}` : ''}\n`)
}
process.stdout.write(`${games - bad}/${games} reproduced\n`)
process.exit(bad ? 1 : 0)
