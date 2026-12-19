/** 자동 대전 한 판 다시 보기: 저장된 games/<id>.json의 matchup과 시드로 다시 돌리며 로그를 찍는다
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/auto-battle-one.ts <games/sNNN.json> [seed]
 *   --focus <uid>            그 유닛이 고를 수 있던 행동과 가중치(고를 확률)를 판단마다 찍는다
 *   --force <uid>:<능력 id>   같은 시드로 한 번 더 돌리되, 그 유닛이 그 능력을 고를 수 있으면 늘 고르게 해서
 *                            원래 판과 승점·그 유닛 기여를 나란히 보여 준다 (이상한 케이스 반사실 실험)
 *   --quiet                  판 로그는 빼고 결과만
 */
import { readFileSync } from 'node:fs'
import { runBattle } from '../src/autobattle/runner'
import { unitGameStats, vpValue } from '../src/autobattle/metrics'
import type { AiPlan } from '../src/engine'
import type { BattleTrace } from '../src/autobattle/trace'

const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const positional = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && all[i - 1].startsWith('--') && all[i - 1] !== '--quiet'))
const file = positional[0]
const { matchup } = JSON.parse(readFileSync(file, 'utf8'))
const seed = Number(positional[1] ?? /s(\d+)/.exec(file)?.[1])
const force = arg('force')
const focus = arg('focus') ?? force?.split(':')[0]
const quiet = process.argv.includes('--quiet')
const log = quiet ? undefined : (l: string) => process.stdout.write(l + '\n')

const summary = (label: string, t: BattleTrace) => {
  const k = vpValue(unitGameStats(t))
  const s = focus ? unitGameStats(t).find((x) => x.uid === focus) : undefined
  const unit = s
    ? ` · ${focus}: 킬 ${Math.round(s.valueKilled)} 지원 ${Math.round(s.healValue)} 점령 ${Math.round(s.markerVP * k)} 차단 ${Math.round(s.blockMinerals + s.blockVP * k)} 잃은 광물 ${Math.round(s.valueLost)}/${s.cost} ${s.survived ? '생존' : '전멸'} 능력 ${JSON.stringify(s.abilityUses)}`
    : ''
  process.stdout.write(`${label}: VP ${t.vp.A}:${t.vp.B} (${t.winner ?? '무승부'}) R${t.rounds}${unit}\n`)
}

const base = await runBattle(matchup, seed, `replay-${seed}`, { log, focus })
process.stdout.write('\n')
summary('원래 판', base)
if (force) {
  const [uid, ability] = force.split(':')
  const forced = await runBattle(matchup, seed, `forced-${seed}`, {
    focus,
    log: quiet ? undefined : (l) => process.stdout.write(`[강제] ${l}\n`),
    override: (_g, _side, plan, options) => {
      const o = options.find((x) => x.plan.kind === 'ability' && (x.plan as Extract<AiPlan, { kind: 'ability' }>).option.unit === uid && (x.plan as Extract<AiPlan, { kind: 'ability' }>).option.ability.id === ability)
      return o && plan !== o.plan ? o.plan : null
    },
  })
  summary(`${ability} 강제`, forced)
}
