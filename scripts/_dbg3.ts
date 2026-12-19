import { readFileSync } from 'node:fs'
import { runBattle } from '../src/autobattle/runner'
const s = JSON.parse(readFileSync('/tmp/hazard.json', 'utf8'))
const on = Number(process.argv[3])
const out: Record<string, number> = {}
for (const k of process.argv[2].split(',').map(Number)) {
  const { seed, matchup } = s.matchups[k]
  await runBattle({ ...matchup, aiParams: { A: { look: 0, stuckAim: on }, B: { look: 0, stuckAim: on } } }, seed * 2, 'dbg', {
    onDecision: (g, side, plan) => {
      if (plan.kind === 'ability' && /Bile|Bombard|Griffin/.test(plan.option.ability.id)) out['use ' + plan.option.ability.id] = (out['use ' + plan.option.ability.id] ?? 0) + 1
      if (plan.kind !== 'ability' && g.phase === 'movement') {
        const u = g.units.find((x) => x.uid === (plan as { unit?: string }).unit)
        if (u && /Ravager|Bile Launcher/.test(u.card.id)) out[`other ${u.card.id} ${plan.kind}`] = (out[`other ${u.card.id} ${plan.kind}`] ?? 0) + 1
      }
    },
  })
}
console.log(on, JSON.stringify(out))
