/**
 * 특이사항 찾기: 비슷한 비용의 유닛끼리 비교해 유별난 것만 뽑고, 유닛 자체의 문제인지
 * AI 운용 문제인지 나눠 적는다. 항목마다 대표 판(시드)을 달아 다시 볼 수 있게 한다.
 */
import type { BattleTrace } from './trace'
import { aggregate, unitGameStats, vpValue, type UnitAggregate, type UnitGameStats } from './metrics'

/** 견제가 본래 쓰임이라 '거의 안 써요'로 꼽지 않는 능력 */
const DETERRENTS = new Set(['Psi Lightning'])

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
const ROLE_KO: Record<string, string> = { support: '지원형', tank: '탱커', artillery: '포격형', skirmisher: '견제형', line: '전열' }
/** 비교 대상: 비슷한 비용이면서 같은 역할 (같은 역할이 3개 미만이면 비용만으로) */
const peersOf = (a: UnitAggregate, all: UnitAggregate[]) => {
  const cost = all.filter((b) => b !== a && b.avgCost >= a.avgCost / 1.5 && b.avgCost <= a.avgCost * 1.5)
  const same = cost.filter((b) => b.role === a.role)
  return same.length >= 3 ? same : cost
}
const roleKo = (a: UnitAggregate) => ROLE_KO[a.role ?? 'line'] ?? a.role ?? ''
const ROLE_PART_KO: Record<string, string> = { armour: '막은 피해', veteran: '베테랑', detect: '탐지', corvid: '코비드', decoy: '미끼', infest: '감염', fodder: '먹이', respawn: '부활', cp: '자원' }

export function findNotables(aggs: UnitAggregate[], minN = 5): Notable[] {
  const out: Notable[] = []
  // 비용 0인 소환물은 부른 유닛 몫으로 셌으니 따로 보지 않는다
  const eligible = aggs.filter((a) => a.n >= minN && a.avgCost > 0)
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
      // 견제가 본래 쓰임인 능력: 안 쓰게 만드는 것 자체가 효과 (사이오닉 번개는 방벽 곁에서 버틴 적에게 내리는 징벌, 사용자 2026-12-18)
      if (DETERRENTS.has(id)) continue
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
    // 기여도(킬 + 지원 + 점령)로 비교한다
    const parts = (x: UnitAggregate) => `판당 킬 ${Math.round(x.parts.kill)} · 지원 ${Math.round(x.parts.support)} · 점령 ${Math.round(x.parts.marker)}${x.parts.block ? ` · 차단 ${Math.round(x.parts.block)}` : ''}${x.parts.role >= 1 ? ` · 역할 ${Math.round(x.parts.role)} (${Object.entries(x.roleParts).filter(([, v]) => v >= 1).map(([k, v]) => `${ROLE_PART_KO[k] ?? k} ${Math.round(v)}`).join(', ')})` : ''} [${roleKo(x)}]`
    const contribOf = (g: UnitGameStats) => g.valueKilled + g.healValue + g.blockMinerals
    if (peers.length >= 2) {
      const base = median(peers.map((p) => p.contribution))
      const ratio = (a.contribution + 0.02) / (base + 0.02)
      const why = aiFlags.length ? ` · AI 운용 문제일 수 있음 (${aiFlags.join(', ')})` : ''
      if (ratio >= 1.8)
        out.push({ kind: 'unit', cardId: a.cardId, ko: `${name}: 비용 대비 기여도가 아주 높아요`, detail: `기여도/비용 ${f2(a.contribution)} (비슷한 비용 유닛 중간값 ${f2(base)}), ${parts(a)}`, score: Math.log2(ratio) * 2, example: ex(maxBy(a.games, contribOf)) })
      else if (ratio <= 0.55)
        out.push({ kind: aiFlags.length ? 'ai' : 'unit', cardId: a.cardId, ko: `${name}: 비용만큼 기여를 못 해요${why}`, detail: `기여도/비용 ${f2(a.contribution)} (비슷한 비용 유닛 중간값 ${f2(base)}), ${parts(a)}`, score: -Math.log2(ratio) * 2, example: ex(maxBy(a.games, (g) => -contribOf(g) + g.cost / 1000)) })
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

/**
 * 전술 카드 활용 (사용자 요청 2026-12-17): 라운드마다 카드 자원을 최대한 다 쓰는 게 좋은 운용이다.
 * 종족별로 라운드 끝에 남긴 자원 비율과 다 쓴 라운드 비율.
 */
export function cardUsage(traces: BattleTrace[]): { race: string; rounds: number; total: number; unused: number; spentAll: number }[] {
  const by = new Map<string, { race: string; rounds: number; total: number; unused: number; spentAll: number }>()
  for (const t of traces)
    for (const c of t.cardRounds ?? []) {
      const race = t.races[c.side]
      const x = by.get(race) ?? { race, rounds: 0, total: 0, unused: 0, spentAll: 0 }
      x.rounds++
      x.total += c.total
      x.unused += c.unused
      if (c.unused === 0) x.spentAll++
      by.set(race, x)
    }
  return [...by.values()].sort((a, b) => b.unused / b.total - a.unused / a.total)
}

export function buildReport(traces: BattleTrace[], opts: { top?: number; minN?: number; title?: string } = {}): Report {
  const stats = traces.flatMap(unitGameStats)
  const k = vpValue(stats)
  const aggs = aggregate(stats, k).sort((a, b) => b.contribution - a.contribution)
  const notables = findNotables(aggs, opts.minN ?? 5)
  const cards = cardUsage(traces)
  for (const c of cards) {
    const waste = c.unused / Math.max(1, c.total)
    if (c.rounds >= 5 && waste >= 0.25)
      notables.push({ kind: 'ai', cardId: `cards:${c.race}`, ko: `${c.race}: 전술 카드 자원을 라운드마다 ${pct(waste)} 남겨요`, detail: `${c.rounds}라운드 중 다 쓴 라운드 ${pct(c.spentAll / c.rounds)}`, score: waste * 4 })
  }
  notables.sort((a, b) => b.score - a.score)
  const top = notables.slice(0, opts.top ?? 10)
  const wins = { A: traces.filter((t) => t.winner === 'A').length, B: traces.filter((t) => t.winner === 'B').length }
  const lines: string[] = []
  lines.push(`# ${opts.title ?? '자동 대전 리포트'}`, '')
  lines.push(`${traces.length}판 · 청색(A) ${wins.A}승 · 적색(B) ${wins.B}승 · 무승부 ${traces.length - wins.A - wins.B}`, '')
  const other = traces.reduce((n, t) => n + (t.lostOther ?? 0), 0)
  const viaAttack = traces.reduce((n, t) => n + t.attacks.reduce((k, a) => k + a.removed, 0), 0)
  const fx = traces.reduce((n, t) => n + (t.effects ?? []).filter((e) => e.kind === 'damage').reduce((k2, e) => k2 + e.removed, 0), 0)
  const unknown = traces.reduce((n, t) => n + (t.effects ?? []).filter((e) => e.kind === 'damage' && !e.source).reduce((k2, e) => k2 + e.removed, 0), 0)
  lines.push(`기여도 = 킬(없앤 광물) + 지원(치유한 체력의 광물 가치) + 점령(마커 승점 × ${Math.round(k)}광물) + 차단(역장·자동 포탑·담즙 폭탄이 막은 적 돌격의 기대 피해, 막은 마커 진입 승점 0.5) + 역할(막아낸 피해는 탱커만 다 쳐줌, 탐지·미끼·감염 도움·먹이·부활·코비드). 비교는 비슷한 비용의 같은 역할끼리. 승점 1점 = 킬 승점 1점을 얻는 데 든 평균 광물 가치.`, '')
  lines.push(`공격으로 없앤 모형 ${viaAttack}기, 공격 아닌 효과(폭풍·전이 등)로 ${fx}기${unknown ? ` (그중 출처 모름 ${unknown}기)` : ''}${other ? `, 기록 밖 손실 ${other}기` : ''}.`, '')
  if (cards.length) {
    const all = cards.reduce((n, c) => ({ total: n.total + c.total, unused: n.unused + c.unused, rounds: n.rounds + c.rounds, spentAll: n.spentAll + c.spentAll }), { total: 0, unused: 0, rounds: 0, spentAll: 0 })
    lines.push(`전술 카드 활용: 라운드 끝에 남긴 자원 ${pct(all.unused / Math.max(1, all.total))} (다 쓴 라운드 ${pct(all.spentAll / Math.max(1, all.rounds))}). ${cards.map((c) => `${c.race} ${pct(c.unused / Math.max(1, c.total))}`).join(' · ')}`, '')
  }
  const creep = traces.flatMap((t) => t.creepRounds ?? [])
  if (creep.length) {
    const avg = (f: (c: (typeof creep)[number]) => number) => creep.reduce((n, c) => n + f(c), 0) / creep.length
    lines.push(`점막 (저그, 라운드 끝 평균): 전장 ${pct(avg((c) => c.coverage))} 덮음, 점막 종양 ${avg((c) => c.tumors).toFixed(1)}개, 지상 저그 유닛 ${pct(avg((c) => c.onCreep))}가 점막 위.`, '')
  }
  lines.push('## 특이사항', '')
  top.forEach((x, i) => {
    const tag = x.kind === 'ai' ? '[AI 운용]' : '[유닛]'
    const rep = x.example ? ` — 대표 판 ${x.example.gameId}${x.example.seed !== undefined ? ` (시드 ${x.example.seed})` : ''}, ${x.example.uid}` : ''
    lines.push(`${i + 1}. ${tag} ${x.ko}  `, `   ${x.detail}${rep}`)
  })
  lines.push('', '## 유닛별 지표 (기여도/비용 순)', '')
  lines.push('| 유닛 | 표본 | 평균 비용 | 기여도/비용 | 판당 킬 | 판당 지원 | 판당 점령 | 판당 차단 | 판당 역할 | 역할 | 잃은 광물/비용 | 생존 | 승률 |')
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|')
  for (const a of aggs.filter((x) => x.avgCost > 0))
    lines.push(`| ${a.name.ko} | ${a.n} | ${Math.round(a.avgCost)} | ${f2(a.contribution)} | ${Math.round(a.parts.kill)} | ${Math.round(a.parts.support)} | ${Math.round(a.parts.marker)} | ${Math.round(a.parts.block)} | ${Math.round(a.parts.role)} | ${roleKo(a)} | ${f2(a.lossRate)} | ${pct(a.survival)} | ${a.winRate === null ? '-' : pct(a.winRate)} |`)
  const sums = aggs.filter((x) => x.avgCost === 0 && x.ownKillPerGame > 0)
  if (sums.length) {
    lines.push('', '## 소환물 (비용 0, 기여는 부른 유닛에도 들어감)', '')
    lines.push('| 소환물 | 표본 | 판당 직접 없앤 광물 |', '|---|---:|---:|')
    for (const a of sums.sort((x, y) => y.ownKillPerGame - x.ownKillPerGame)) lines.push(`| ${a.name.ko} | ${a.n} | ${Math.round(a.ownKillPerGame)} |`)
  }
  const blocks = traces.flatMap((t) => t.blocks ?? [])
  if (blocks.length) {
    const ch = blocks.filter((b) => b.kind === 'charge')
    const de = blocks.filter((b) => b.kind === 'deter')
    lines.push('', `차단 ${blocks.length}건: 돌격 ${ch.length}건 (기대 피해 ${Math.round(ch.reduce((n, b) => n + b.minerals, 0))}광물), 마커 진입 ${blocks.length - ch.length - de.length}건, 사이오닉 번개 견제 ${de.length}건 (포기시킨 공격 ${Math.round(de.reduce((n, b) => n + b.minerals, 0))}광물).`)
  }
  return { games: traces.length, aggregates: aggs, notables, markdown: lines.join('\n') }
}
