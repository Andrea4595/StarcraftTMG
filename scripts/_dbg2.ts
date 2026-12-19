import { readFileSync } from 'node:fs'
import { runBattle } from '../src/autobattle/runner'
import { getUnit, unitDist } from '../src/engine'
const s = JSON.parse(readFileSync('/tmp/hazard.json', 'utf8'))
const { seed, matchup } = s.matchups[Number(process.argv[2])]
const t = await runBattle({ ...matchup, aiParams: { A: { look: 0 }, B: { look: 0 } } }, seed * 2, 'dbg', {
  onDecision: (g, side, plan) => {
    if (plan.kind === 'ability' && plan.option.ability.id === 'Griffin Support') console.log('DEC', g.round, side, plan.option.summary?.en, plan.option.weight.toFixed(2))
  },
  log: (l) => { if (/Nice Day|Sabotage|좋은 하루/.test(l) && !/decide/.test(l)) console.log('LOG', l) },
})
void t; void getUnit; void unitDist
