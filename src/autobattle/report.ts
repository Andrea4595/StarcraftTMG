/**
 * 특이사항 찾기: 비슷한 비용의 유닛끼리 비교해 유별난 것만 뽑고, 유닛 자체의 문제인지
 * AI 운용 문제인지 나눠 적는다. 항목마다 대표 판(시드)을 달아 다시 볼 수 있게 한다.
 */
import type { BattleTrace } from './trace'
import { aggregate, unitGameStats, type UnitAggregate, type UnitGameStats } from './metrics'

export interface Notable {
  /** unit: 유닛 성능 / ai: AI가 유닛을 제대로 못 씀 */
  kind: 'unit' | 'ai'
  cardId: string
  ko: string
  /** 근거 수치 */
  detail: string
  score: number
  example?: { gameId: string; seed?: number; uid: string }
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0
}
const pct = (x: number) => `${Math.round(x * 100)}%`
const f2 = (x: number) => x.toFixed(2)
const ex = (s: UnitGameStats | undefined) => (s ? { gameId: s.gameId, seed: s.seed, uid: s.uid } : undefined)
const maxBy = <T>(xs: T[], f: (x: T) => number) => xs.reduce<T | undefined>((b, x) => (b === undefined || f(x) > f(b) ? x : b), undefined)

/** 비용이 2/3배~1.5배 안인 다른 유닛 */
const peersOf = (a: UnitAggregate, all: UnitAggregate[]) => all.filter((b) => b !== a && b.games.some((g) => g.weapons.length > 0) && b.avgCost >= a.avgCost / 1.5 && b.avgCost <= a.avgCost * 1.5)

export function findNotables(aggs: UnitAggregate[], minN = 5): Notable[] {
  const out: Notable[] = []
  // 비용 0인 소환물은 부른 유닛 몫으로 셌으니 따로 보지 않는다
  const eligible = aggs.filter((a) => a.n >= minN && a.avgCost > 0)
  const fights = (a: UnitAggregate) => a.games.some((g) => g.weapons.length > 0)
  for (const a of eligible) {
    const name = a.name.ko
    const peers = peersOf(a, eligible)
    const aiFlags: string[] = []
    const flag = (why: string, n: Notable) => {
      aiFlags.push(why)
      out.push(n)
    }

    // ── AI 운용 ──
    if (a.deployRate < 0.8)
      flag('전개', { kind: 'ai', cardId: a.cardId, ko: `${name}: AI가 전장에 안 내보낸 판이 많아요`, detail: `전개한 판 ${pct(a.deployRate)} (${a.n}판)`, score: (1 - a.deployRate) * 3, example: ex(a.games.find((g) => !g.deployed)) })
    for (const [id, ab] of Object.entries(a.abilities)) {
      if (ab.offeredIn >= 0.3 && ab.usedIn < 0.15)
        flag(id, { kind: 'ai', cardId: a.cardId, ko: `${name}: 쓸 수 있었는데도 '${id}'을(를) 거의 안 써요`, detail: `후보로 나온 판 ${pct(ab.offeredIn)}, 실제로 쓴 판 ${pct(ab.usedIn)}`, score: 1.5 + ab.offeredIn - ab.usedIn, example: ex(a.games.find((g) => (g.abilityOffered[id] ?? 0) > 0 && !(g.abilityUses[id] ?? 0))) })
      else if (ab.offeredIn === 0 && a.deployRate > 0.5)
        out.push({ kind: 'ai', cardId: a.cardId, ko: `${name}: '${id}'이(가) 한 번도 후보에 안 나왔어요 (엔진 미구현이거나 조건이 안 맞음)`, detail: `${a.n}판`, score: 0.8 })
    }
    for (const [id, r] of Object.entries(a.weapons))
      if (r < 0.1 && a.deployRate > 0.5 && Object.keys(a.weapons).length > 1)
        flag(id, { kind: 'ai', cardId: a.cardId, ko: `${name}: 무기 '${id}'을(를) 거의 안 써요`, detail: `쓴 판 ${pct(r)}`, score: 1 })
    if (a.holdRate >= 0.4)
      flag('사수', { kind: 'ai', cardId: a.cardId, ko: `${name}: 활성화의 ${pct(a.holdRate)}를 위치 사수로 보내요`, detail: `판당 처치 ${f2(a.killsPerGame)}기`, score: a.holdRate * 2.5, example: ex(maxBy(a.games, (g) => g.holds)) })

    // ── 유닛 성능 (비슷한 비용끼리) ──
    // 무기 없는 지원 유닛(의무관 등)은 처치로 비교하지 않는다
    if (peers.length >= 2 && fights(a)) {
      const base = median(peers.map((p) => p.efficiency))
      const ratio = (a.efficiency + 0.02) / (base + 0.02)
      const why = aiFlags.length ? ` · AI 운용 문제일 수 있음 (${aiFlags.join(', ')})` : ''
      if (ratio >= 1.8)
        out.push({ kind: 'unit', cardId: a.cardId, ko: `${name}: 비용 대비 아주 잘 싸워요`, detail: `없앤 광물/자기 비용 ${f2(a.efficiency)} (비슷한 비용 유닛 중간값 ${f2(base)}), 판당 처치 ${f2(a.killsPerGame)}기`, score: Math.log2(ratio) * 2, example: ex(maxBy(a.games, (g) => g.valueKilled)) })
      else if (ratio <= 0.55)
        out.push({ kind: aiFlags.length ? 'ai' : 'unit', cardId: a.cardId, ko: `${name}: 비용만큼 활약을 못 해요${why}`, detail: `없앤 광물/자기 비용 ${f2(a.efficiency)} (비슷한 비용 유닛 중간값 ${f2(base)}), 판당 처치 ${f2(a.killsPerGame)}기`, score: -Math.log2(ratio) * 2, example: ex(maxBy(a.games, (g) => -g.valueKilled + g.cost / 1000)) })
      const sBase = median(peers.map((p) => p.survival))
      if (Math.abs(a.survival - sBase) >= 0.35)
        out.push({ kind: 'unit', cardId: a.cardId, ko: `${name}: ${a.survival > sBase ? '유난히 오래 살아남아요' : '유난히 빨리 죽어요'}`, detail: `끝까지 살아남은 판 ${pct(a.survival)} (비슷한 비용 유닛 ${pct(sBase)})`, score: Math.abs(a.survival - sBase) * 3, example: ex(a.games.find((g) => g.survived !== a.survival < sBase)) })
    }
    const decided = a.games.filter((g) => g.won !== null).length
    const wr = a.winRate
    if (wr !== null && decided >= 8 && Math.abs(wr - 0.5) >= 0.17)
      out.push({ kind: 'unit', cardId: a.cardId, ko: `${name}: 넣은 쪽 승률 ${pct(wr)}`, detail: `승부 난 ${decided}판 기준`, score: Math.abs(wr - 0.5) * 5, example: ex(a.games.find((g) => g.won === wr > 0.5)) })
  }
  return out.sort((x, y) => y.score - x.score)
}

export interface Report {
  games: number
  aggregates: UnitAggregate[]
  notables: Notable[]
  markdown: string
}

export function buildReport(traces: BattleTrace[], opts: { top?: number; minN?: number; title?: string } = {}): Report {
  const stats = traces.flatMap(unitGameStats)
  const aggs = aggregate(stats).sort((a, b) => b.efficiency - a.efficiency)
  const notables = findNotables(aggs, opts.minN ?? 5)
  const top = notables.slice(0, opts.top ?? 10)
  const wins = { A: traces.filter((t) => t.winner === 'A').length, B: traces.filter((t) => t.winner === 'B').length }
  const lines: string[] = []
  lines.push(`# ${opts.title ?? '자동 대전 리포트'}`, '')
  lines.push(`${traces.length}판 · 청색(A) ${wins.A}승 · 적색(B) ${wins.B}승 · 무승부 ${traces.length - wins.A - wins.B}`, '')
  const other = traces.reduce((n, t) => n + (t.lostOther ?? 0), 0)
  const viaAttack = traces.reduce((n, t) => n + t.attacks.reduce((k, a) => k + a.removed, 0), 0)
  if (other) lines.push(`※ 공격이 아닌 효과(폭풍·직접 피해 등)로 없어진 모형 ${other}기는 누가 했는지 몰라 처치 수에 안 들어가요 (공격으로 없앤 모형 ${viaAttack}기).`, '')
  lines.push('## 특이사항', '')
  top.forEach((x, i) => {
    const tag = x.kind === 'ai' ? '[AI 운용]' : '[유닛]'
    const rep = x.example ? ` — 대표 판 ${x.example.gameId}${x.example.seed !== undefined ? ` (시드 ${x.example.seed})` : ''}, ${x.example.uid}` : ''
    lines.push(`${i + 1}. ${tag} ${x.ko}  `, `   ${x.detail}${rep}`)
  })
  lines.push('', '## 유닛별 지표 (비용 대비 효율 순)', '')
  lines.push('| 유닛 | 표본 | 평균 비용 | 없앤 광물/비용 | 잃은 광물/비용 | 생존 | 승률 | 판당 처치 | 전개 |')
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const a of aggs.filter((x) => x.avgCost > 0))
    lines.push(`| ${a.name.ko} | ${a.n} | ${Math.round(a.avgCost)} | ${f2(a.efficiency)} | ${f2(a.lossRate)} | ${pct(a.survival)} | ${a.winRate === null ? '-' : pct(a.winRate)} | ${f2(a.killsPerGame)} | ${pct(a.deployRate)} |`)
  return { games: traces.length, aggregates: aggs, notables, markdown: lines.join('\n') }
}
