/**
 * 함께 있을 때 강해지는 유닛 짝 찾기 (사용자 2026-12-20 콤보 3단계): 지난 자동 대전 기록(games/*.json)에서
 * 같은 쪽 로스터에 Y가 있을 때 X의 기여도(광물당)가 Y가 없을 때보다 얼마나 높은지, 그리고 둘이 함께 있는 쪽의 승점 차를 본다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/combo-mine.ts DIR [DIR...] [--min 8] [--out f.md]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { unitGameStats, vpValue, roleValue, type UnitGameStats } from '../src/autobattle/metrics'
import type { BattleTrace } from '../src/autobattle/trace'

const args = process.argv.slice(2)
const opt = (k: string, d: string) => {
  const i = args.indexOf(`--${k}`)
  return i >= 0 ? args[i + 1] : d
}
const dirs = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
const MIN = Number(opt('min', '8'))
const all: UnitGameStats[] = []
const margin = new Map<string, number>() // gameId|side → VP 차
for (const d of dirs)
  for (const f of readdirSync(d).filter((x) => x.endsWith('.json'))) {
    const t = JSON.parse(readFileSync(join(d, f), 'utf8')).trace as BattleTrace
    const id = `${d}/${t.id}`
    const st = unitGameStats(t).map((s) => ({ ...s, gameId: id }))
    all.push(...st)
    const vp = (t as unknown as { finalVp?: Record<string, number>; vp?: Record<string, number> }).finalVp ?? (t as unknown as { vp?: Record<string, number> }).vp
    if (vp) for (const s of ['A', 'B']) margin.set(`${id}|${s}`, (vp[s] ?? 0) - (vp[s === 'A' ? 'B' : 'A'] ?? 0))
  }
const k = vpValue(all)
const contrib = (s: UnitGameStats) => (s.valueKilled + s.healValue + s.markerVP * k + s.blockMinerals + s.blockVP * k + roleValue(s, k)) / Math.max(1, s.cost)
// 쪽마다 있는 유닛 종류
const kinds = new Map<string, Set<string>>()
for (const s of all) {
  const key = `${s.gameId}|${s.side}`
  if (!kinds.has(key)) kinds.set(key, new Set())
  kinds.get(key)!.add(s.cardId)
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN)
const sd = (xs: number[]) => {
  const m = mean(xs)
  return xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)) : 0
}
const byCard = new Map<string, UnitGameStats[]>()
for (const s of all) byCard.set(s.cardId, [...(byCard.get(s.cardId) ?? []), s])
const name = (id: string) => byCard.get(id)?.[0].name.ko ?? id
interface Row { x: string; y: string; nWith: number; nWithout: number; withC: number; withoutC: number; lift: number; z: number; marginWith: number }
const rows: Row[] = []
for (const [x, xs] of byCard)
  for (const y of byCard.keys()) {
    if (x === y) continue
    const w = xs.filter((s) => kinds.get(`${s.gameId}|${s.side}`)!.has(y)).map(contrib)
    const wo = xs.filter((s) => !kinds.get(`${s.gameId}|${s.side}`)!.has(y)).map(contrib)
    if (w.length < MIN || wo.length < MIN) continue
    const lift = mean(w) - mean(wo)
    const se = Math.sqrt(sd(w) ** 2 / w.length + sd(wo) ** 2 / wo.length) || 1
    const games = xs.filter((s) => kinds.get(`${s.gameId}|${s.side}`)!.has(y)).map((s) => margin.get(`${s.gameId}|${s.side}`)).filter((v): v is number => v !== undefined)
    rows.push({ x, y, nWith: w.length, nWithout: wo.length, withC: mean(w), withoutC: mean(wo), lift, z: lift / se, marginWith: mean(games) })
  }
rows.sort((a, b) => b.z - a.z)
const f2 = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '-')
const lines = [
  `# 함께 있을 때 강해지는 유닛 짝 (${new Set(all.map((s) => s.gameId)).size}판)`,
  '',
  `X의 광물당 기여도: Y가 같은 로스터에 있을 때 vs 없을 때. z = 차이 ÷ 표준오차 (2 넘으면 우연일 가능성 낮음). 표본 ${MIN}개 이상인 짝만.`,
  '',
  '| X | 함께 Y | 함께 (n) | 없이 (n) | 차이 | z | 함께일 때 승점 차 |',
  '|---|---|---|---|---|---|---|',
  ...rows.slice(0, 25).map((r) => `| ${name(r.x)} | ${name(r.y)} | ${f2(r.withC)} (${r.nWith}) | ${f2(r.withoutC)} (${r.nWithout}) | ${f2(r.lift)} | ${f2(r.z)} | ${f2(r.marginWith)} |`),
  '',
  `짝 ${rows.length}개 중 z > 2: ${rows.filter((r) => r.z > 2).length}개, z < −2: ${rows.filter((r) => r.z < -2).length}개 (우연이면 각각 약 ${(rows.length * 0.023).toFixed(0)}개)`,
]
writeFileSync(opt('out', '/dev/stdout'), lines.join('\n') + '\n')
