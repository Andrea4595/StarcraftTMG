/**
 * AI 대상 선택 감사 (사용자 2026-12-20): 사격·근접 공격을 고를 때마다 같은 유닛의 다른 공격 선택지(대상·무기)를
 * 실제 엔진 굴림(rollAttack + applyAttack)으로 여러 번 굴려, 빼앗는 광물 가치를 비교한다.
 *   1. 후회: 고른 공격의 실제 가치가 가장 좋은 대안보다 크게 낮은 결정 (중장갑 불곰을 친 저글링 같은 사례)
 *   2. 추정 오차: AI의 expectedDamage와 실제 평균 피해가 크게 다른 무기→대상 짝 (AI가 모르는 방어 규칙)
 * 가치 = 없앤 모형 × 모형 1기 점수 + 남은 모형에 준 피해 × (점수 ÷ 체력) × 0.5 (안 죽은 모형은 아직 싸운다).
 * 반응·튀는 피해·위협 제거는 셈하지 않는다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-target-audit.ts --n 12 [--from 0] [--k 40] [--look 3] [--json OUT.json]
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-target-audit.ts --report A.json,B.json --out FILE.md
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { runBattle, type Matchup } from '../src/autobattle/runner'
import { applyAttack, rollAttack } from '../src/engine/attack'
import { expectedDamage, type AiOption, type AiPlan } from '../src/engine/ai'
import { setDamageListener } from '../src/engine/damageLog'
import { seeded, setEngineRng } from '../src/engine/rng'
import { boardEval } from '../src/engine/flow'
import type { ActiveOption } from '../src/engine/abilities'
import { setReactionProbe } from '../src/engine/reactions'
import { modelPts } from '../src/engine/zerg'
import type { Game, Unit, WeaponProfile } from '../src/engine/types'

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}

type Cand = { target: string; weapon: string; weight: number; est: number; dmg: number; value: number; raw?: number }
type AbDec = { game: string; round: number; phase: string; card: string; ability: string; chosen: number; cands: { target: string; weight: number; value: number }[] }
type ReDec = { game: string; round: number; used: string; usedW: number; blocked: { ability: string; w: number }[] }
type Dec = { game: string; round: number; phase: string; unit: string; card: string; chosen: number; cands: Cand[] }

const hpOf = (u: Unit | undefined) => (u ? u.models.length * u.card.stat.hp - u.damage + (u.shielded ? (u.card.stat.shld ?? 0) : 0) : 0)
const ptsPerHp = (u: Unit) => modelPts(u) / Math.max(1, u.card.stat.hp + (u.card.stat.shld ?? 0))

function simulate(g: Game, plan: Extract<AiPlan, { kind: 'shoot' | 'melee' }>, k: number): { dmg: number; value: number; raw: number } {
  const t0 = g.units.find((u) => u.uid === plan.target)!
  const before = hpOf(t0)
  const kind = plan.kind === 'shoot' ? 'ranged' : 'melee'
  let dmg = 0
  let value = 0
  let raw = 0
  const per = ptsPerHp(t0)
  for (let i = 0; i < k; i++) {
    const rng = seeded(1000 + i)
    try {
      const roll = rollAttack(g, plan.unit, plan.target, plan.weapon, kind, rng, plan.kind === 'melee' && plan.models ? { only: plan.models } : {})
      raw += roll.totalDamage
      const after = applyAttack(g, roll)
      const t1 = after.units.find((u) => u.uid === plan.target && u.models.length)
      const d = before - hpOf(t1)
      const removed = t0.models.length - (t1?.models.length ?? 0)
      dmg += d
      value += removed * modelPts(t0) + Math.max(0, d - removed * (t0.card.stat.hp + (t0.card.stat.shld ?? 0))) * per * 0.5
    } catch {
      return { dmg: 0, value: 0, raw: 0 }
    }
  }
  return { dmg: dmg / k, value: value / k, raw: raw / k }
}

/** 능력 효과 직후 판세 변화 (한 수 앞 보기와 같은 판세 점수), 주사위 시드 k개 평균 */
function abilityValue(g: Game, o: ActiveOption, side: 'A' | 'B', k: number): number {
  const base = boardEval(g, side)
  let sum = 0
  for (let i = 0; i < k; i++) {
    const prev = setEngineRng(seeded(2000 + i))
    try {
      sum += boardEval(o.apply(g), side) - base
    } catch {
      return 0
    } finally {
      setEngineRng(prev)
    }
  }
  return sum / k
}

async function collect() {
  const suiteFile = arg('suite', 'scripts/bench/v1.json')
  const suite = JSON.parse(readFileSync(suiteFile, 'utf8')) as { matchups: { seed: number; matchup: Matchup }[] }
  const from = Number(arg('from', '0'))
  const n = Number(arg('n', '12'))
  const k = Number(arg('k', '40'))
  // 한 수 앞 보기 (앱 기본 3). 0이면 가중치 추첨만 (빠르다)
  const look = Number(arg('look', '0'))
  const decs: Dec[] = []
  const abs: AbDec[] = []
  const res: ReDec[] = []
  let done = 0
  for (const { seed, matchup } of suite.matchups.slice(from, from + n)) {
    const id = `a${seed}`
    const m: Matchup = { ...matchup, aiParams: { A: { ...matchup.aiParams?.A, look }, B: { ...matchup.aiParams?.B, look } } }
    // 반응: 활성화마다 쓴 반응과, 그 뒤 이미 써서 못 쓴 반응 (10.4 활성화당 하나)
    const acts = new Map<string, ReDec>()
    setReactionProbe((kind, g, side, opts) => {
      const key = `${g.round}:${g.actSeq ?? 0}:${side}`
      if (kind === 'used') {
        if (!acts.has(key)) acts.set(key, { game: id, round: g.round, used: opts[0].ability.id, usedW: opts[0].weight, blocked: [] })
        return
      }
      const a = acts.get(key)
      if (!a) return
      for (const o of opts) if (!a.blocked.some((b) => b.ability === o.ability.id && Math.abs(b.w - o.weight) < 1e-9)) a.blocked.push({ ability: o.ability.id, w: o.weight })
    })
    await runBattle(m, seed * 2, id, {
      onDecision: (g: Game, side, plan: AiPlan, options: AiOption[]) => {
        if (plan.kind === 'ability') {
          const o = plan.option
          const same = options.flatMap((x) => (x.plan.kind === 'ability' && x.plan.option.unit === o.unit && x.plan.option.ability.id === o.ability.id ? [x.plan.option] : []))
          if (same.length < 2 || !o.target) return
          const prev = setDamageListener(null)
          try {
            const cands = same.map((x) => ({ target: x.target ? (g.units.find((u) => u.uid === x.target)?.card.name.en ?? x.target) : x.summary.en.slice(0, 30), weight: x.weight, value: abilityValue(g, x, side, 8) }))
            const chosen = same.findIndex((x) => x.id === o.id)
            if (chosen >= 0) abs.push({ game: id, round: g.round, phase: g.phase, card: g.units.find((u) => u.uid === o.unit)?.card.name.en ?? o.unit, ability: o.ability.id, chosen, cands })
          } finally {
            setDamageListener(prev)
          }
          return
        }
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
            return { target: tgt.card.name.en, weapon: o.plan.weapon.id, weight: o.weight, est, dmg: s.dmg, value: s.value, raw: s.raw }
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
    setReactionProbe(null)
    res.push(...acts.values())
    console.error(`${++done}/${n} decisions ${decs.length}`)
  }
  const out = arg('json', '')
  if (out) {
    writeFileSync(out, JSON.stringify(decs))
    writeFileSync(out.replace(/\.json$/, '.abilities.json'), JSON.stringify(abs))
    writeFileSync(out.replace(/\.json$/, '.reactions.json'), JSON.stringify(res))
  }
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
  // 과잉 공격: 굴린 피해 중 대상 남은 체력을 넘어 버려진 몫 (고른 공격)
  const waste = new Map<string, { n: number; raw: number; dmg: number; better: number }>()
  let wRaw = 0
  let wDmg = 0
  for (const d of decs) {
    const c = d.cands[d.chosen]
    if (c.raw == null) continue
    wRaw += c.raw
    wDmg += c.dmg
    const key = `${d.card} ${c.weapon} → ${c.target}`
    const e = waste.get(key) ?? { n: 0, raw: 0, dmg: 0, better: 0 }
    e.n++
    e.raw += c.raw
    e.dmg += c.dmg
    // 덜 버리면서 가치가 같거나 큰 대안이 있었나
    if (d.cands.some((o) => o !== c && o.value >= c.value * 0.95 && (o.raw ?? 0) - o.dmg < (c.raw - c.dmg) * 0.5)) e.better++
    waste.set(key, e)
  }
  const wasteRows = [...waste].filter(([, e]) => e.raw > 0 && (e.raw - e.dmg) / e.raw >= 0.35).sort((a, b) => b[1].raw - b[1].dmg - (a[1].raw - a[1].dmg))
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
    '',
    `## 과잉 공격 (고른 공격의 굴린 피해 중 남은 체력을 넘어 버려진 몫, 전체 ${Math.round((100 * (wRaw - wDmg)) / Math.max(1, wRaw))}%)`,
    '',
    '| 무기 → 대상 | 횟수 | 버린 몫 | 덜 버리는 같은 가치 대안 |',
    '|---|---|---|---|',
    ...wasteRows.slice(0, 30).map(([k2, e]) => `| ${k2} | ${e.n} | ${Math.round((100 * (e.raw - e.dmg)) / e.raw)}% | ${e.better} |`),
  ]
  // 능력 대상: 고른 대상의 효과 직후 판세 변화가 최선보다 1 이상 낮은 결정
  const abs = arg('report', '')
    .split(',')
    .map((f) => f.replace(/\.json$/, '.abilities.json'))
    .filter((f) => existsSync(f))
    .flatMap((f) => JSON.parse(readFileSync(f, 'utf8')) as AbDec[])
  const ab = new Map<string, { n: number; bad: number; lost: number; sample: string }>()
  for (const d of abs) {
    const c = d.cands[d.chosen]
    const best = d.cands.reduce((a, b) => (b.value > a.value ? b : a))
    const e = ab.get(d.ability) ?? { n: 0, bad: 0, lost: 0, sample: '' }
    e.n++
    if (best.value - c.value >= 1) {
      e.bad++
      e.lost += best.value - c.value
      e.sample ||= `${d.game} R${d.round} ${d.card}: ${c.target} (${c.value.toFixed(1)}) 대신 ${best.target} (${best.value.toFixed(1)})`
    }
    ab.set(d.ability, e)
  }
  lines.push(
    '',
    `## 능력 대상 (대상이 둘 이상인 능력 결정 ${abs.length}개, 효과 직후 판세 점수 비교: 위치·지속 효과는 안 보임)`,
    '',
    '| 능력 | 결정 | 최선보다 1 이상 낮음 | 잃은 판세 | 예시 |',
    '|---|---|---|---|---|',
    ...[...ab].sort((a, b) => b[1].lost - a[1].lost).map(([k2, e]) => `| ${k2} | ${e.n} | ${e.bad} | ${e.lost.toFixed(1)} | ${e.sample} |`),
  )
  // 반응: 먼저 쓴 반응보다 가중치가 훨씬 큰 반응을 그 뒤 같은 활성화에 못 쓴 경우
  const res = arg('report', '')
    .split(',')
    .map((f) => f.replace(/\.json$/, '.reactions.json'))
    .filter((f) => existsSync(f))
    .flatMap((f) => JSON.parse(readFileSync(f, 'utf8')) as ReDec[])
  const re = new Map<string, { n: number; lost: number }>()
  const usedN = new Map<string, number>()
  let bad = 0
  for (const r of res) {
    usedN.set(r.used, (usedN.get(r.used) ?? 0) + 1)
    const b = r.blocked.reduce<{ ability: string; w: number } | null>((a, x) => (!a || x.w > a.w ? x : a), null)
    if (!b || b.w < 1.5 * r.usedW + 0.5) continue
    bad++
    const key = `${r.used} → 못 쓴 ${b.ability}`
    const e = re.get(key) ?? { n: 0, lost: 0 }
    e.n++
    e.lost += b.w - r.usedW
    re.set(key, e)
  }
  lines.push(
    '',
    `## 반응 (활성화마다 하나, 10.4): 쓴 반응 ${res.length}번 중 ${bad}번은 그 뒤 더 값진 반응(가중치 1.5배+0.5 이상)을 못 썼다`,
    '',
    '| 먼저 쓴 반응 → 못 쓴 반응 | 횟수 | 가중치 차 합 |',
    '|---|---|---|',
    ...[...re].sort((a, b) => b[1].lost - a[1].lost).map(([k2, e]) => `| ${k2} | ${e.n} | ${e.lost.toFixed(1)} |`),
    '',
    `쓴 반응 횟수: ${[...usedN].sort((a, b) => b[1] - a[1]).map(([k2, n2]) => `${k2} ${n2}`).join(', ')}`,
  )
  const out = arg('out', '')
  if (out) writeFileSync(out, lines.join('\n') + '\n')
  console.log(lines.join('\n'))
}

if (arg('report', '')) report()
else void collect()
