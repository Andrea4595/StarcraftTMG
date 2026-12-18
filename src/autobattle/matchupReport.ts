/**
 * 로스터 대결 분석 (사용자 2026-12-19): 정해진 두 로스터(내 것 X, 상대 Y)를 여러 판 AI 대 AI로 돌린 기록으로
 * 승률·승점, 유닛별 기여, 이긴 판과 진 판의 차이(전개 시점, 노린 적, 마커 운영)를 한국어 리포트로 만든다.
 * 판마다 X가 어느 쪽(A/B)이었는지(mine)를 같이 넘긴다: 진영을 바꾼 판이 섞여 있다.
 */
import type { Side } from '../engine/types'
import { BATTLEFIELD_CARDS, MISSION_CARDS } from '../data/scenario'
import type { BattleTrace } from './trace'
import { RACE_DATA } from '../simulator/races'
import { aggregate, unitGameStats, vpValue, roleValue, type UnitGameStats } from './metrics'

export interface MatchupGame {
  trace: BattleTrace
  /** 내 로스터(X)가 맡은 쪽 */
  mine: Side
}

const other = (s: Side): Side => (s === 'A' ? 'B' : 'A')
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0)
const sd = (xs: number[]) => {
  const m = mean(xs)
  return xs.length > 1 ? Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1)) : 0
}
const pct = (x: number) => `${Math.round(x * 100)}%`
const f1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1)
const KILL_VP = 'Enemy supply destroyed'

/** 승률의 95% 구간 (윌슨) */
export function wilson(wins: number, n: number): [number, number] {
  if (!n) return [0, 1]
  const z = 1.96
  const p = wins / n
  const d = 1 + (z * z) / n
  const c = p + (z * z) / (2 * n)
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)]
}

export type Outcome = 'win' | 'loss' | 'draw'
export const outcomeOf = (g: MatchupGame): Outcome => (g.trace.winner === null ? 'draw' : g.trace.winner === g.mine ? 'win' : 'loss')

/** 판의 승점을 킬(인구수 파괴)과 그 밖(임무·마커)으로 나눈다 */
export function vpSources(t: BattleTrace, side: Side): { kill: number; mission: number } {
  const log = (t.vpLog ?? []).filter((v) => v.side === side)
  const kill = sum(log.filter((v) => v.en.startsWith(KILL_VP)).map((v) => v.vp))
  return { kill, mission: t.vp[side] - kill }
}

/** 유닛 uid → 처음 전장에 나온 라운드 (전개 판단 기준, 처음부터 놓인 유닛은 1, 끝까지 안 나왔으면 없음) */
export function deployRounds(t: BattleTrace): Map<string, number> {
  const out = new Map<string, number>()
  for (const d of t.decisions) if (d.kind === 'deploy' && d.unit && !out.has(d.unit)) out.set(d.unit, d.round)
  for (const e of t.end) if (e.deployed && !out.has(e.uid)) out.set(e.uid, 1)
  return out
}

/** 유닛 uid → 전멸한 라운드 (공격·효과로 없앤 모형이 시작 모형 수에 닿은 때) */
export function wipeRounds(t: BattleTrace): Map<string, number> {
  const models = new Map(t.units.map((u) => [u.uid, u.models]))
  const removed = new Map<string, number>()
  const events = [...t.attacks.map((a) => ({ round: a.round, target: a.target, removed: a.removed })), ...(t.effects ?? []).filter((e) => e.kind === 'damage').map((e) => ({ round: e.round, target: e.target, removed: e.removed }))].sort(
    (a, b) => a.round - b.round,
  )
  const out = new Map<string, number>()
  for (const e of events) {
    const n = (removed.get(e.target) ?? 0) + e.removed
    removed.set(e.target, n)
    if (!out.has(e.target) && n >= (models.get(e.target) ?? Infinity)) out.set(e.target, e.round)
  }
  // 기록으로 다 설명되지 않아도 끝에 모형이 없으면 전멸
  for (const e of t.end) if (e.models === 0 && !out.has(e.uid) && t.units.some((u) => u.uid === e.uid && !u.parent && u.cost > 0)) out.set(e.uid, t.rounds)
  return out
}

/** 능력 id → 카드에 적힌 한국어 이름 (없으면 id) */
function abilityName(cardId: string, id: string): string {
  for (const race of RACE_DATA) {
    const card = race.units.find((u) => u.id === cardId)
    if (!card) continue
    const ab = [...card.abilities, ...card.upgrades.map((u) => u.ability)].find((x) => x.id === id) as { name?: { ko?: string } } | undefined
    if (ab?.name?.ko) return ab.name.ko
  }
  return id
}

interface CardLine {
  cardId: string
  name: string
  /** 판당 기여 (광물) ÷ 비용 */
  contribution: number
  perGame: number
  cost: number
  kill: number
  marker: number
  other: number
  survival: number
  deployRate: number
  /** 이긴 판·진 판에서 판당 기여 (광물) */
  winContrib: number | null
  lossContrib: number | null
  /** 이긴 판·진 판 평균 첫 전개 라운드 */
  winDeploy: number | null
  lossDeploy: number | null
  /** 자주 쓴 능력 (쓴 판 비율) */
  abilities: { id: string; usedIn: number }[]
}

function cardLines(games: MatchupGame[], which: 'mine' | 'opp', k: number): CardLine[] {
  const stats: (UnitGameStats & { outcome: Outcome; deployRound?: number })[] = []
  for (const g of games) {
    const side = which === 'mine' ? g.mine : other(g.mine)
    const dep = deployRounds(g.trace)
    const real = new Set(g.trace.units.filter((u) => !u.parent && u.cost > 0).map((u) => u.uid))
    // 승패는 두 표 모두 내 쪽 기준
    const outcome = outcomeOf(g)
    for (const s of unitGameStats(g.trace)) if (s.side === side && real.has(s.uid)) stats.push({ ...s, outcome, deployRound: dep.get(s.uid) })
  }
  const contribOf = (s: UnitGameStats) => s.valueKilled + s.healValue + s.markerVP * k + s.blockMinerals + s.blockVP * k + roleValue(s, k)
  return aggregate(stats, k)
    .map((a) => {
      const g = stats.filter((s) => s.cardId === a.cardId)
      const by = (o: Outcome) => g.filter((s) => s.outcome === o)
      const avgOr = (xs: number[]) => (xs.length ? mean(xs) : null)
      return {
        cardId: a.cardId,
        name: a.name.ko,
        contribution: a.contribution,
        perGame: mean(g.map(contribOf)),
        cost: a.avgCost,
        kill: a.parts.kill,
        marker: a.parts.marker,
        other: a.parts.support + a.parts.block + a.parts.role,
        survival: a.survival,
        deployRate: a.deployRate,
        winContrib: avgOr(by('win').map(contribOf)),
        lossContrib: avgOr(by('loss').map(contribOf)),
        winDeploy: avgOr(by('win').flatMap((s) => (s.deployRound ? [s.deployRound] : []))),
        lossDeploy: avgOr(by('loss').flatMap((s) => (s.deployRound ? [s.deployRound] : []))),
        abilities: Object.entries(a.abilities)
          .filter(([, v]) => v.usedIn > 0)
          .map(([id, v]) => ({ id: abilityName(a.cardId, id), usedIn: v.usedIn }))
          .sort((x, y) => y.usedIn - x.usedIn),
      }
    })
    .sort((x, y) => y.perGame - x.perGame)
}

/** 내 쪽이 노린 상대 카드별 피해 몫 (광물 가치 기준), 이긴 판·진 판 따로 */
function targetShares(games: MatchupGame[], o: Outcome): Map<string, { name: string; share: number; firstWipe: number }> {
  const out = new Map<string, { name: string; value: number; firstWipe: number }>()
  let total = 0
  for (const g of games.filter((x) => outcomeOf(x) === o)) {
    const t = g.trace
    const byUid = new Map(t.units.map((u) => [u.uid, u]))
    const val = (uid: string, removed: number, dmg: number) => {
      const u = byUid.get(uid)
      if (!u || u.cost <= 0) return 0
      // 모형을 못 없앤 피해도 조금 친다 (체력 가치)
      return (u.cost * removed) / Math.max(1, u.models) + (removed ? 0 : (u.cost * dmg) / Math.max(1, u.models * (u.hp ?? 1)))
    }
    const hits = [
      ...t.attacks.filter((a) => byUid.get(a.attacker)?.side === g.mine).map((a) => ({ target: a.target, v: val(a.target, a.removed, a.damage) })),
      ...(t.effects ?? []).filter((e) => e.kind === 'damage' && e.source && byUid.get(e.source)?.side === g.mine).map((e) => ({ target: e.target, v: val(e.target, e.removed, e.amount) })),
    ]
    for (const h of hits) {
      const u = byUid.get(h.target)
      if (!u || u.side === g.mine || h.v <= 0) continue
      const cur = out.get(u.cardId) ?? { name: u.name.ko, value: 0, firstWipe: 0 }
      cur.value += h.v
      total += h.v
      out.set(u.cardId, cur)
    }
    // 가장 먼저 전멸시킨 상대 유닛
    const wipes = [...wipeRounds(t)].filter(([uid]) => byUid.get(uid)?.side !== g.mine && !byUid.get(uid)?.parent).sort((a, b) => a[1] - b[1])
    if (wipes.length) {
      const u = byUid.get(wipes[0][0])!
      const cur = out.get(u.cardId) ?? { name: u.name.ko, value: 0, firstWipe: 0 }
      cur.firstWipe++
      out.set(u.cardId, cur)
    }
  }
  return new Map([...out].map(([id, v]) => [id, { name: v.name, share: total ? v.value / total : 0, firstWipe: v.firstWipe }]))
}

/** 라운드별 (내 마커 − 상대 마커) 평균 */
function markerEdge(games: MatchupGame[], o: Outcome, rounds: number): number[] {
  const gs = games.filter((x) => outcomeOf(x) === o)
  return Array.from({ length: rounds }, (_, i) =>
    mean(gs.map((g) => {
      const ms = (g.trace.markers ?? []).filter((m) => m.round === i + 1)
      return ms.filter((m) => m.after === g.mine).length - ms.filter((m) => m.after === other(g.mine)).length
    })),
  )
}

/** 라운드 끝 누적 승점 차 (나 − 상대) 평균 */
function vpEdgeByRound(games: MatchupGame[], o: Outcome, rounds: number): number[] {
  const gs = games.filter((x) => outcomeOf(x) === o)
  return Array.from({ length: rounds }, (_, i) =>
    mean(gs.map((g) => sum((g.trace.vpLog ?? []).filter((v) => v.round <= i + 1).map((v) => (v.side === g.mine ? v.vp : -v.vp))))),
  )
}

export interface MatchupSummary {
  games: number
  wins: number
  losses: number
  draws: number
  winRate: number
  ci: [number, number]
  /** 판당 (내 승점 − 상대 승점) 평균과 95% 구간 반폭 */
  margin: number
  marginCi: number
  vpMine: number
  vpOpp: number
}

export function summarize(games: MatchupGame[]): MatchupSummary {
  const wins = games.filter((g) => outcomeOf(g) === 'win').length
  const losses = games.filter((g) => outcomeOf(g) === 'loss').length
  const draws = games.length - wins - losses
  // 무승부는 반 승으로
  const score = wins + draws / 2
  const margins = games.map((g) => g.trace.vp[g.mine] - g.trace.vp[other(g.mine)])
  return {
    games: games.length,
    wins,
    losses,
    draws,
    winRate: games.length ? score / games.length : 0,
    ci: wilson(score, games.length),
    margin: mean(margins),
    marginCi: games.length > 1 ? (1.96 * sd(margins)) / Math.sqrt(games.length) : 0,
    vpMine: mean(games.map((g) => g.trace.vp[g.mine])),
    vpOpp: mean(games.map((g) => g.trace.vp[other(g.mine)])),
  }
}

const missionName = (id: string) => MISSION_CARDS.find((m) => m.id === id)?.name.ko ?? id
const deployName = (id?: string) => BATTLEFIELD_CARDS.find((m) => m.id === id)?.sides.standard.name.ko ?? id ?? '-'

export interface MatchupReportOptions {
  title?: string
  mineName: string
  oppName: string
  /** 설정 설명 줄 (AI 한 수 앞 보기 등) */
  setup?: string[]
  /** 짧게: 후보 비교용 (유닛 표와 전략 분석만) */
  brief?: boolean
}

export function matchupReport(games: MatchupGame[], opts: MatchupReportOptions): string {
  const L: string[] = []
  const s = summarize(games)
  const rounds = Math.max(1, ...games.map((g) => g.trace.rounds))
  const allStats = games.flatMap((g) => unitGameStats(g.trace))
  const k = vpValue(allStats)
  if (!opts.brief && opts.title !== '') L.push(`# ${opts.title ?? `로스터 대결 분석: ${opts.mineName} vs ${opts.oppName}`}`, '')
  for (const x of opts.setup ?? []) L.push(`- ${x}`)
  if (opts.setup?.length) L.push('')

  L.push('## 결과', '')
  L.push(`**${opts.mineName}** 기준 ${s.games}판: ${s.wins}승 ${s.losses}패 ${s.draws}무, 승률 **${pct(s.winRate)}** (95% 구간 ${pct(s.ci[0])}–${pct(s.ci[1])}, 무승부는 반 승).`)
  L.push(`평균 승점 ${f1(s.vpMine)} : ${f1(s.vpOpp)}, 판당 차 ${s.margin >= 0 ? '+' : ''}${f1(s.margin)} ± ${f1(s.marginCi)}.`)
  const verdict =
    s.ci[0] > 0.5 ? `${opts.mineName} 쪽이 유리하다고 볼 만하다.` : s.ci[1] < 0.5 ? `${opts.oppName} 쪽이 유리하다고 볼 만하다.` : '이 판 수로는 어느 쪽이 확실히 유리하다고 말하기 어렵다 (구간이 50%를 걸친다).'
  L.push(verdict, '')
  const src = (side: 'mine' | 'opp') => {
    const xs = games.map((g) => vpSources(g.trace, side === 'mine' ? g.mine : other(g.mine)))
    return { kill: mean(xs.map((x) => x.kill)), mission: mean(xs.map((x) => x.mission)) }
  }
  const sm = src('mine')
  const so = src('opp')
  L.push(`승점 출처 (판당): ${opts.mineName} 킬 ${f1(sm.kill)} · 임무 ${f1(sm.mission)} / ${opts.oppName} 킬 ${f1(so.kill)} · 임무 ${f1(so.mission)}`, '')

  // 임무·전개별
  const byKey = (key: (g: MatchupGame) => string) => {
    const m = new Map<string, MatchupGame[]>()
    for (const g of games) m.set(key(g), [...(m.get(key(g)) ?? []), g])
    return [...m].sort((a, b) => b[1].length - a[1].length)
  }
  if (!opts.brief) {
    L.push('### 임무별', '', '| 임무 | 판 | 승-패-무 | 승점 차 |', '|---|---|---|---|')
    for (const [id, gs] of byKey((g) => g.trace.missionId)) {
      const x = summarize(gs)
      L.push(`| ${missionName(id)} | ${gs.length} | ${x.wins}-${x.losses}-${x.draws} | ${x.margin >= 0 ? '+' : ''}${f1(x.margin)} |`)
    }
    L.push('')
    L.push('### 전장(전개)별', '', '| 전장 | 판 | 승-패-무 | 승점 차 |', '|---|---|---|---|')
    for (const [id, gs] of byKey((g) => g.trace.deploymentId ?? '-')) {
      const x = summarize(gs)
      L.push(`| ${deployName(id)} | ${gs.length} | ${x.wins}-${x.losses}-${x.draws} | ${x.margin >= 0 ? '+' : ''}${f1(x.margin)} |`)
    }
    L.push('')
  }

  // 유닛별 기여
  const unitTable = (which: 'mine' | 'opp', name: string) => {
    const lines = cardLines(games, which, k)
    L.push(`### ${name}`, '', `| 유닛 | 비용 | 판당 기여 (비용 대비) | 킬 · 점령 · 그 밖 | 생존 | 기여: 내가 이긴 판 / 진 판 | 전개 라운드: 내가 이긴 판 / 진 판 |`, '|---|---|---|---|---|---|---|')
    for (const c of lines)
      L.push(
        `| ${c.name} | ${Math.round(c.cost)} | ${Math.round(c.perGame)} (${f1(c.contribution)}) | ${Math.round(c.kill)} · ${Math.round(c.marker)} · ${Math.round(c.other)} | ${pct(c.survival)} | ${c.winContrib === null ? '-' : Math.round(c.winContrib)} / ${c.lossContrib === null ? '-' : Math.round(c.lossContrib)} | ${c.winDeploy === null ? '-' : f1(c.winDeploy)} / ${c.lossDeploy === null ? '-' : f1(c.lossDeploy)} |`,
      )
    L.push('')
    return lines
  }
  L.push('## 유닛별 기여', '', `기여는 광물로 잰다: 없앤 적 가치 + 마커 승점 몫(승점 1 = ${Math.round(k)} 광물) + 치유·차단·막은 피해 등. 비용 대비 1.0이면 제값.`, '')
  const mineLines = unitTable('mine', opts.mineName)
  const oppLines = unitTable('opp', opts.oppName)

  // 무엇이 통했나
  const wins = games.filter((g) => outcomeOf(g) === 'win')
  const losses = games.filter((g) => outcomeOf(g) === 'loss')
  L.push('## 무엇이 통했나', '')
  const notes: string[] = []
  if (wins.length && losses.length) {
    // 이긴 판에서 특히 잘한 유닛
    const swing = mineLines.filter((c) => c.winContrib !== null && c.lossContrib !== null).map((c) => ({ c, d: c.winContrib! - c.lossContrib! })).sort((a, b) => b.d - a.d)
    if (swing[0] && swing[0].d > 0) notes.push(`이긴 판의 열쇠는 **${swing[0].c.name}**: 이긴 판 기여 ${Math.round(swing[0].c.winContrib!)} vs 진 판 ${Math.round(swing[0].c.lossContrib!)}.${swing[1] && swing[1].d > 0 ? ` 다음은 ${swing[1].c.name} (${Math.round(swing[1].c.winContrib!)} vs ${Math.round(swing[1].c.lossContrib!)}).` : ''}`)
    // 전개 시점 차이
    const dep = mineLines
      .filter((c) => c.winDeploy !== null && c.lossDeploy !== null && Math.abs(c.winDeploy! - c.lossDeploy!) >= 0.5)
      .sort((a, b) => Math.abs(b.winDeploy! - b.lossDeploy!) - Math.abs(a.winDeploy! - a.lossDeploy!))
    for (const c of dep.slice(0, 3)) notes.push(`${c.name}: 이긴 판에서 평균 ${f1(c.winDeploy!)}라운드, 진 판에서 ${f1(c.lossDeploy!)}라운드에 전개 → ${c.winDeploy! < c.lossDeploy! ? '일찍' : '늦게'} 내는 쪽이 나았다.`)
    // 상대 위협
    const threat = oppLines.filter((c) => c.winContrib !== null && c.lossContrib !== null).map((c) => ({ c, d: c.lossContrib! - c.winContrib! })).sort((a, b) => b.d - a.d)
    if (threat[0] && threat[0].d > 0) notes.push(`가장 조심할 상대 유닛은 **${threat[0].c.name}**: 내가 진 판에서 기여 ${Math.round(threat[0].c.lossContrib!)}, 이긴 판에서 ${Math.round(threat[0].c.winContrib!)}.`)
  }
  if (mineLines[0]) notes.push(`판당 기여가 가장 큰 내 유닛은 ${mineLines[0].name} (${Math.round(mineLines[0].perGame)}, 비용의 ${f1(mineLines[0].contribution)}배)${oppLines[0] ? `, 상대는 ${oppLines[0].name} (${Math.round(oppLines[0].perGame)})` : ''}.`)
  if (!losses.length || !wins.length) notes.push(`${!losses.length ? '진 판' : '이긴 판'}이 없어 이긴 판과 진 판을 비교하지 못했다.`)
  for (const n of notes) L.push(`- ${n}`)
  if (notes.length) L.push('')

  if (wins.length || losses.length) {
    const tw = targetShares(games, 'win')
    const tl = targetShares(games, 'loss')
    const ids = [...new Set([...tw.keys(), ...tl.keys()])].sort((a, b) => (tw.get(b)?.share ?? 0) + (tl.get(b)?.share ?? 0) - (tw.get(a)?.share ?? 0) - (tl.get(a)?.share ?? 0))
    L.push('### 어느 적을 노렸나', '', `내 쪽이 준 피해(광물 가치) 중 몫, 그리고 가장 먼저 전멸시킨 횟수 (이긴 판 ${wins.length} / 진 판 ${losses.length}).`, '')
    L.push('| 상대 유닛 | 이긴 판 피해 몫 | 진 판 피해 몫 | 먼저 전멸 (이긴 / 진) |', '|---|---|---|---|')
    for (const id of ids) {
      const a = tw.get(id)
      const b = tl.get(id)
      L.push(`| ${(a ?? b)!.name} | ${a ? pct(a.share) : '-'} | ${b ? pct(b.share) : '-'} | ${a?.firstWipe ?? 0} / ${b?.firstWipe ?? 0} |`)
    }
    L.push('')
    const mw = markerEdge(games, 'win', rounds)
    const ml = markerEdge(games, 'loss', rounds)
    const vw = vpEdgeByRound(games, 'win', rounds)
    const vl = vpEdgeByRound(games, 'loss', rounds)
    L.push('### 라운드별 흐름', '', '마커 차 = 득점 때 내가 가진 마커 수 − 상대 마커 수, 승점 차 = 그 라운드까지 누적.', '')
    L.push(`| | ${Array.from({ length: rounds }, (_, i) => `R${i + 1}`).join(' | ')} |`, `|---|${'---|'.repeat(rounds)}`)
    const row = (label: string, xs: number[]) => L.push(`| ${label} | ${xs.map((x) => `${x >= 0 ? '+' : ''}${f1(x)}`).join(' | ')} |`)
    if (wins.length) row('이긴 판 마커 차', mw)
    if (losses.length) row('진 판 마커 차', ml)
    if (wins.length) row('이긴 판 승점 차', vw)
    if (losses.length) row('진 판 승점 차', vl)
    L.push('')
    // 언제 갈렸나: 이긴 판과 진 판의 승점 차가 처음으로 2점 넘게 벌어진 라운드
    if (wins.length && losses.length) {
      const split = vw.findIndex((x, i) => x - vl[i] >= 2)
      if (split >= 0) L.push(`- 이긴 판과 진 판은 **${split + 1}라운드**부터 승점 차가 2점 넘게 벌어졌다: 그 라운드까지의 운영이 승부처.`, '')
    }
  }

  // 자주 쓴 능력
  const used = mineLines.filter((c) => c.abilities.length)
  if (used.length && !opts.brief) {
    L.push('### 쓴 능력 (쓴 판 비율)', '')
    for (const c of used) L.push(`- ${c.name}: ${c.abilities.slice(0, 4).map((a) => `${a.id} ${pct(a.usedIn)}`).join(', ')}`)
    L.push('')
  }

  if (!opts.brief) {
    const best = [...wins].sort((a, b) => b.trace.vp[b.mine] - b.trace.vp[other(b.mine)] - (a.trace.vp[a.mine] - a.trace.vp[other(a.mine)]))[0]
    const worst = [...losses].sort((a, b) => a.trace.vp[a.mine] - a.trace.vp[other(a.mine)] - (b.trace.vp[b.mine] - b.trace.vp[other(b.mine)]))[0]
    L.push('## 다시 볼 판', '')
    if (best) L.push(`- 가장 크게 이긴 판: ${best.trace.id} (${missionName(best.trace.missionId)}, ${best.trace.vp[best.mine]}:${best.trace.vp[other(best.mine)]})`)
    if (worst) L.push(`- 가장 크게 진 판: ${worst.trace.id} (${missionName(worst.trace.missionId)}, ${worst.trace.vp[worst.mine]}:${worst.trace.vp[other(worst.mine)]})`)
    L.push('', '판은 AI 대 AI라서 사람의 운영과 다를 수 있다. 숫자는 이 AI가 두 로스터를 다룰 때의 경향으로 본다.')
  }
  return L.join('\n')
}
