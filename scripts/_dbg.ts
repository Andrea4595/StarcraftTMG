import { readFileSync } from 'node:fs'
import { runBattle } from '../src/autobattle/runner'
const s = JSON.parse(readFileSync('/tmp/hazard.json', 'utf8'))
const { seed, matchup } = s.matchups[Number(process.argv[2])]
const t = await runBattle({ ...matchup, aiParams: { A: { look: 0 }, B: { look: 0 } } }, seed * 2, 'dbg', {
  onDecision: (g, side, plan) => { if (plan.kind === 'ability' && /Bile|Bombard/.test(plan.option.ability.id)) console.log('DEC', g.round, g.phase, side, plan.unit, plan.option.ability.id, plan.option.summary?.en) },
  log: (l) => { if (/Bile|bile|Bombard/.test(l)) console.log('LOG', l) },
})
console.log('ATT', t.attacks.filter((a) => /Bile/.test(a.weapon ?? '')).map((a) => [a.round, a.attacker, a.weapon, a.damage]))
console.log('EFF', (t.effects ?? []).filter((e) => /Ravager|Bile/.test((e.via ?? e.source) ?? '')).slice(0, 10))
