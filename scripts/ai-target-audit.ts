/**
 * AI 대상 선택 감사 (사용자 2026-12-20): 사격·근접 공격을 고를 때마다 같은 유닛의 다른 공격 선택지(대상·무기)를
 * 실제 엔진 굴림(rollAttack + applyAttack)으로 여러 번 굴려, 빼앗는 광물 가치를 비교한다.
 *   1. 후회: 고른 공격의 실제 가치가 가장 좋은 대안보다 크게 낮은 결정 (중장갑 불곰을 친 저글링 같은 사례)
 *   2. 추정 오차: AI의 expectedDamage와 실제 평균 피해가 크게 다른 무기→대상 짝 (AI가 모르는 방어 규칙)
 * 가치 = 없앤 모형 × 모형 1기 점수 + 남은 모형에 준 피해 × (점수 ÷ 체력) × 0.5 (안 죽은 모형은 아직 싸운다).
 * 반응·튀는 피해·위협 제거는 셈하지 않는다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-target-audit.ts --n 12 [--from 0] [--k 40] [--json OUT.json]
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-target-audit.ts --report A.json,B.json --out FILE.md
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { runBattle, type Matchup } from '../src/autobattle/runner'
import { applyAttack, rollAttack } from '../src/engine/attack'
import { expectedDamage, type AiOption, type AiPlan } from '../src/engine/ai'
import { setDamageListener } from '../src/engine/damageLog'
import { seeded } from '../src/engine/rng'
import { modelPts } from '../src/engine/zerg'
import type { Game, Unit, WeaponProfile } from '../src/engine/types'

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}

type Cand = { target: string; weapon: string; weight: number; est: number; dmg: number; value: number }
type Dec = { game: string; round: number; phase: string; unit: string; card: string; chosen: number; cands: Cand[] }

const hpOf = (u: Unit | undefined) => (u ? u.models.length * u.card.stat.hp - u.damage + (u.shielded ? (u.card.stat.shld ?? 0) : 0) : 0)
const ptsPerHp = (u: Unit) => modelPts(u) / Math.max(1, u.card.stat.hp + (u.card.stat.shld ?? 0))

function simulate(g: Game, plan: Extract<AiPlan, { kind: 'shoot' | 'melee' }>, k: number): { dmg: number; value: number } {
  const t0 = g.units.find((u) => u.uid === plan.target)!
  const before = hpOf(t0)
  const kind = plan.kind === 'shoot' ? 'ranged' : 'melee'
  let dmg = 0
  let value = 0
  const per = ptsPerHp(t0)
  for (let i = 0; i < k; i++) {
    const rng = seeded(1000 + i)
    try {
      const roll = rollAttack(g, plan.unit, plan.target, plan.weapon, kind, rng, plan.kind === 'melee' && plan.models ? { only: plan.models } : {})
      const after = applyAttack(g, roll)
      const t1 = after.units.find((u) => u.uid === plan.target && u.models.length)
      const d = before - hpOf(t1)
      const removed = t0.models.length - (t1?.models.length ?? 0)
      dmg += d
      value += removed * modelPts(t0) + Math.max(0, d - removed * (t0.card.stat.hp + (t0.card.stat.shld ?? 0))) * per * 0.5
    } catch {
      return { dmg: 0, value: 0 }
    }
  }
  return { dmg: dmg / k, value: value / k }
}

async function collect() {
  const suiteFile = arg('suite', 'scripts/bench/v1.json')
  const suite = JSON.parse(readFileSync(suiteFile, 'utf8')) as { matchups: { seed: number; matchup: Matchup }[] }
  const from = Number(arg('from', '0'))
  const n = Number(arg('n', '12'))
  const k = Number(arg('k', '40'))
  const decs: Dec[] = []
  let done = 0
  for (const { seed, matchup } of suite.matchups.slice(from, from + n)) {
    const id = `a${seed}`
    const m: Matchup = { ...matchup, aiParams: { A: { ...matchup.aiParams?.A, look: 0 }, B: { ...matchup.aiParams?.B, look: 0 } } }
    await runBattle(m, seed * 2, id, {
      onDecision: (g: Game, _side, plan: AiPlan, options: AiOption[]) => {
        if (plan.kind !== 'shoot' && plan.kind !== 'melee') return
        const same = options.filter((o): o is AiOption & { plan: Extract<AiPlan, { kind: 'shoot' | 'melee' }> } => o.plan.kind === plan.kind && o.plan.unit === plan.unit)
        if (same.length < 2) return
        const prev = setDamageListener(null)
        try {
          const cands: Cand[] = same.map((o) => {
            const att = g.units.find((u) => u.uid === o.plan.unit)!
            const tgt = g.units.find((u) => u.uid === o.plan.target)!
            const est = expectedDamage(g, att, tgt, o.plan.weapon as WeaponProfile, plan.kind === 'shoot' ? 'ranged' : 'melee', o.plan.kind === 'melee' ? o.plan.models?.length : undefined)
            const s = simulate(g, o.plan, k)
            return { target: tgt.card.name.en, weapon: o.plan.weapon.id, weight: o.weight, est, dmg: s.dmg, value: s.value }
          })
          const chosen = same.findIndex((o) => o.plan.target === plan.target && o.plan.weapon.id === plan.weapon.id)
          if (chosen < 0) return
          const u = g.units.find((x) => x.uid === plan.unit)!
          decs.push({ game: id, round: g.round, phase: g.phase, unit: plan.unit, card: u.card.name.en, chosen, cands })
        } finally {
          setDamageListener(prev)
        }
      },
    })
    console.error(`${++done}/${n} decisions ${decs.length}`)
  }
  const out = arg('json', '')
  if (out) writeFileSync(out, JSON.stringify(decs))
}

function report() {
  const decs = arg('report', '')
    .split(',')
    .filter((f) => existsSync(f))
    .flatMap((f) => JSON.parse(readFileSync(f, 'utf8')) as Dec[])
  const regrets = decs
    .map((d) => {
      const c = d.cands[d.chosen]
      const best = d.cands.reduce((a, b) => (b.value > a.value ? b : a))
      return { d, c, best, lost: best.value - c.value }
    })
    .filter((r) => r.lost >= 8 && r.c.value < 0.6 * r.best.value)
    .sort((a, b) => b.lost - a.lost)
  // 같은 공격 유닛 → 고른 대상 / 더 나은 대상 짝으로 묶기
  const groups = new Map<string, { n: number; lost: number; sample: string }>()
  for (const r of regrets) {
    const key = `${r.d.card} | ${r.c.weapon} → ${r.c.target} | 대신 ${r.best.weapon} → ${r.best.target}`
    const gr = groups.get(key) ?? { n: 0, lost: 0, sample: `${r.d.game} R${r.d.round} ${r.d.phase} ${r.d.unit}` }
    gr.n++
    gr.lost += r.lost
    groups.set(key, gr)
  }
  // 추정 오차: 무기 → 대상 카드
  const est = new Map<string, { n: number; est: number; dmg: number }>()
  for (const d of decs)
    for (const c of d.cands) {
      const key = `${d.card} ${c.weapon} → ${c.target}`
      const e = est.get(key) ?? { n: 0, est: 0, dmg: 0 }
      e.n++
      e.est += c.est
      e.dmg += c.dmg
      est.set(key, e)
    }
  const off = [...est]
    .filter(([, e]) => e.n >= 3 && Math.abs(e.est - e.dmg) / e.n >= 0.5 && (e.est > 1.4 * e.dmg || e.dmg > 1.4 * e.est))
    .sort((a, b) => Math.abs(b[1].est - b[1].dmg) / b[1].n - Math.abs(a[1].est - a[1].dmg) / a[1].n)
  const sumLost = regrets.reduce((s, r) => s + r.lost, 0)
  const lines = [
    `# AI 대상 선택 감사 (${new Set(decs.map((d) => d.game)).size}판, 대안이 있던 공격 결정 ${decs.length}개)`,
    '',
    `후회 결정 (고른 공격 가치 < 최선의 60%, 차이 8점 이상): ${regrets.length}개 (${Math.round((100 * regrets.length) / Math.max(1, decs.length))}%), 잃은 가치 합 ${Math.round(sumLost)}점.`,
    '가치 = 실제 엔진 굴림 평균으로 없앤 모형 점수 + 남은 모형 피해의 절반 가치. 위협 제거(먼저 쳐서 반격 줄이기)는 빠져 있으니 일부 후회는 의도된 선택일 수 있다.',
    '',
    '## 후회 묶음',
    '',
    '| 공격 유닛 · 고른 것 · 더 나은 것 | 횟수 | 잃은 가치 | 예시 |',
    '|---|---|---|---|',
    ...[...groups].sort((a, b) => b[1].lost - a[1].lost).slice(0, 40).map(([k2, g]) => `| ${k2} | ${g.n} | ${Math.round(g.lost)} | ${g.sample} |`),
    '',
    '## AI 피해 추정이 실제와 다른 짝 (3회 이상, 차이 0.5 이상, 1.4배 이상)',
    '',
    '| 무기 → 대상 | 횟수 | AI 추정 평균 | 실제 평균 |',
    '|---|---|---|---|',
    ...off.slice(0, 40).map(([k2, e]) => `| ${k2} | ${e.n} | ${(e.est / e.n).toFixed(2)} | ${(e.dmg / e.n).toFixed(2)} |`),
  ]
  const out = arg('out', '')
  if (out) writeFileSync(out, lines.join('\n') + '\n')
  console.log(lines.join('\n'))
}

if (arg('report', '')) report()
else void collect()
