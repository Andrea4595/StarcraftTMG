/**
 * 견제 계획 (사람이 읽는 초안): 내 로스터와 상대 로스터를 보고
 * 어느 내 유닛이 어느 적을 맡을지, 함께 붙일 짝, 먹이·미끼·막이 역할을 적는다 (src/engine/counterPlan.ts).
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/counter-plan.ts --mine <공유 링크|로스터.json|파일> --opp <...> [--out plan.md]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { Roster } from '../src/types'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../src/data/scenario'
import { rosterFromShareText } from '../src/simulator/rosterImport'
import { matchupGame } from '../src/autobattle/runner'
import { counterPlan, counterPlanText } from '../src/engine/counterPlan'

const arg = (k: string) => {
  const i = process.argv.indexOf(k)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function loadRoster(src: string): Promise<Roster> {
  const t = (existsSync(src) ? readFileSync(src, 'utf8') : src).trim()
  if (t.startsWith('{')) return JSON.parse(t) as Roster
  const r = await rosterFromShareText(t)
  if (!r) throw new Error(`공유 링크를 읽지 못함: ${src.slice(0, 60)}`)
  return r
}

const mine = await loadRoster(arg('--mine') ?? '')
const opp = await loadRoster(arg('--opp') ?? '')
const g = matchupGame({
  rosters: { A: mine, B: opp },
  missionId: MISSION_CARDS[0].id,
  deploymentId: BATTLEFIELD_CARDS[0].id,
  scale: scaleForMineralCap(Math.max(mine.mineralCap, opp.mineralCap)),
})
const text = [
  counterPlanText(g, counterPlan(g, 'A'), `${mine.name} → ${opp.name}`),
  counterPlanText(g, counterPlan(g, 'B'), `${opp.name} → ${mine.name}`),
].join('\n\n')
const out = arg('--out')
if (out) writeFileSync(out, text)
console.log(text)
