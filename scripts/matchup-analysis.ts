/**
 * 로스터 대결 분석 (사용자 2026-12-19): 두 로스터를 AI 대 AI로 여러 판 돌려 승률·승점·유닛별 기여·통한 운영을 한국어 리포트로 낸다.
 * 판마다 임무·전장·지형을 바꾸고, 같은 판을 진영을 바꿔 한 번 더 돌린다.
 *
 * 1) 두 로스터 대결
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/matchup-analysis.ts --mine <공유 링크|로스터.json> --opp <공유 링크|로스터.json> --out /tmp/mu
 *   --pairs N     임무·전장 조합 수 (판 수 = 2N, 기본 12)
 *   --look N      AI 한 수 앞 보기 후보 수 (기본 3, 0이면 끔: 빠르지만 덜 똑똑함)
 *   --jobs N      동시에 돌릴 프로세스 (기본 4)
 *   --missions a,b   이 임무만 (기본: 두 로스터가 고른 임무 카드, 없으면 전부)
 *   --fields a,b     이 전장만 (기본: 두 로스터가 고른 전장 카드, 없으면 전부)
 *   --seed N
 *
 * 2) 보유 모형으로 상대를 이길 로스터 찾기
 *   ... --owned owned.json --race terran --opp <링크> [--mine <지금 내 로스터, 후보에 넣음>] --out /tmp/mu
 *   --owned: 앱 보유 모형 창 '텍스트로 내려받기' 파일(.txt) 또는 owned.json
 *   owned.json: 앱 보유 모형과 같은 형식 { "counts": { "Marine": 12, ... } } 또는 { "Marine": 12, ... } (모형 종류 = 영문 기본 유닛 id)
 *   --candidates N  무작위 후보 로스터 수 (기본 12, 보유 모형·편성 규칙·광물 한도 안)
 *   --screen N      후보 거르기 판 조합 수 (기본 2, 한 수 앞 보기 끔)
 *   --top N         다시 제대로 돌릴 상위 후보 수 (기본 3, --pairs·--look으로)
 *
 * 결과: out/report.md (한국어), out/games/*.json (판 기록, auto-battle-one.ts로 다시 볼 수 있음), out/rosters/*.json
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Roster, Rule } from '../src/types'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../src/data/scenario'
import { RACE_DATA } from '../src/simulator/races'
import { rosterFromShareText } from '../src/simulator/rosterImport'
import { randomRoster } from '../src/autobattle/rosterGen'
import { seededRng, shuffle } from '../src/autobattle/rng'
import { runBattle, swapSides, type Matchup } from '../src/autobattle/runner'
import { matchupReport, summarize, type MatchupGame } from '../src/autobattle/matchupReport'
import { rosterModelShortages, type OwnedCounts } from '../src/roster/ownedModels'
import { parseOwnedModelsText } from '../src/roster/ownedModelsText'
import { rosterMineralTotal } from '../src/roster/rosterCalc'
import type { Side } from '../src/engine/types'

const arg = (k: string, d = '') => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}

interface GameJob {
  id: string
  seed: number
  matchup: Matchup
  mine: Side
  /** 후보 번호 (보유 모형 모드) */
  cand: number
}

/* ── 일꾼: 받은 판들을 차례로 ── */
if (process.argv.includes('--worker')) {
  const jobs = JSON.parse(readFileSync(arg('job'), 'utf8')) as GameJob[]
  const out = arg('out')
  for (const j of jobs) {
    try {
      const t = await runBattle(j.matchup, j.seed, j.id)
      writeFileSync(join(out, 'games', `${j.id}.json`), JSON.stringify({ trace: t, matchup: j.matchup, mine: j.mine, cand: j.cand }))
      process.stdout.write(`${j.id} ${t.vp[j.mine]}:${t.vp[j.mine === 'A' ? 'B' : 'A']}\n`)
    } catch (e) {
      process.stdout.write(`${j.id} ERROR ${(e as Error).message}\n`)
    }
  }
  process.exit(0)
}

const out = arg('out', 'matchup-out')
const jobsN = Number(arg('jobs', '4'))
const pairs = Number(arg('pairs', '12'))
const look = Number(arg('look', '3'))
const seed0 = Number(arg('seed', '1'))
mkdirSync(join(out, 'games'), { recursive: true })
mkdirSync(join(out, 'rosters'), { recursive: true })

async function loadRoster(src: string): Promise<Roster> {
  const text = existsSync(src) ? readFileSync(src, 'utf8') : src
  const t = text.trim()
  if (t.startsWith('{')) {
    const r = JSON.parse(t) as Roster
    if (!r.raceId || !Array.isArray(r.units)) throw new Error(`로스터 JSON이 아님: ${src}`)
    return r
  }
  const r = await rosterFromShareText(t)
  if (!r) throw new Error(`공유 링크를 읽지 못함: ${src.slice(0, 60)}`)
  return r
}

const ruleKo = (r?: Rule) => r?.ko || r?.en || ''

/** 로스터 한 줄 설명: 진영 카드, 유닛 (모형 수, 업그레이드), 전술 카드 */
function describe(r: Roster): string {
  const race = RACE_DATA.find((x) => x.id === r.raceId)!
  const faction = race.factionCards.find((c) => c.id === r.factionCardId)
  const units = r.units.flatMap((e) => {
    const u = race.units.find((x) => x.id === e.unitId)
    if (!u || e.summonedBy) return []
    const tier = u.squad[e.squadTierIndex]
    const ups = e.upgradeIndexes.map((i) => u.upgrades[i]).filter(Boolean).map((up) => ruleKo((up.ability as { name?: Rule }).name) || up.ability.id)
    return [`${ruleKo(u.name)} ${tier?.modelMax ?? '?'}${ups.length ? ` (${ups.join(', ')})` : ''}`]
  })
  const tac = r.tacticalCardIds.map((id) => ruleKo(race.tacticalCards.find((c) => c.id === id)?.name) || id)
  return `${faction ? `[${ruleKo(faction.name)}] ` : ''}${units.join(' · ')}${tac.length ? ` / 전술: ${tac.join(', ')}` : ''} (광물 ${rosterMineralTotal(race, r)})`
}

/** 판 조합: 임무·전장·지형 시드. 여러 후보가 같은 조합을 쓰게 (공정 비교) */
function scenarios(n: number, rosters: Roster[], seed: number) {
  const pickIds = (flag: string, fromRoster: (r: Roster) => string[] | undefined, all: string[]) => {
    const given = arg(flag).split(',').filter(Boolean)
    if (given.length) return given
    const chosen = [...new Set(rosters.flatMap((r) => fromRoster(r) ?? []))].filter((id) => all.includes(id))
    return chosen.length ? chosen : all
  }
  const missions = pickIds('missions', (r) => r.missionCardIds, MISSION_CARDS.map((m) => m.id))
  const fields = pickIds('fields', (r) => r.battlefieldCardIds, BATTLEFIELD_CARDS.map((b) => b.id))
  const rng = seededRng(seed * 7919)
  const ms = shuffle(rng, missions)
  const fs = shuffle(rng, fields)
  // 임무와 전장을 고루 섞는다 (같은 조합이 몰리지 않게)
  return Array.from({ length: n }, (_, k) => ({
    missionId: ms[k % ms.length],
    deploymentId: fs[(k + Math.floor(k / ms.length)) % fs.length],
    terrainSeed: Math.floor(rng() * 2 ** 31),
  }))
}

function gamesFor(cand: number, mine: Roster, opp: Roster, scs: ReturnType<typeof scenarios>, lookN: number, tag: string): GameJob[] {
  const scale = scaleForMineralCap(Math.max(mine.mineralCap, opp.mineralCap))
  const params = lookN > 0 ? { A: { look: lookN }, B: { look: lookN } } : undefined
  return scs.flatMap((sc, k) => {
    const m: Matchup = { rosters: { A: mine, B: opp }, ...sc, scale, aiParams: params }
    const seed = seed0 * 100000 + k * 2
    return [
      { id: `${tag}${k + 1}a`, seed, matchup: m, mine: 'A' as Side, cand },
      { id: `${tag}${k + 1}b`, seed: seed + 1, matchup: swapSides(m), mine: 'B' as Side, cand },
    ]
  })
}

async function runAll(jobs: GameJob[], label: string): Promise<MatchupGame[]> {
  const t0 = Date.now()
  let done = 0
  // 오래 걸리는 판이 한쪽에 몰리지 않게 번갈아 나눈다
  const chunks = Array.from({ length: jobsN }, (_, w) => jobs.filter((_, i) => i % jobsN === w)).filter((c) => c.length)
  await Promise.all(
    chunks.map(
      (c, w) =>
        new Promise<void>((res) => {
          const f = join(out, `job-${label}-${w}.json`)
          writeFileSync(f, JSON.stringify(c))
          const p = spawn('npx', ['tsx', '--import', './scripts/ignore-css.mjs', 'scripts/matchup-analysis.ts', '--worker', '--job', f, '--out', out], { stdio: ['ignore', 'pipe', 'inherit'] })
          p.stdout.on('data', (d: Buffer) => {
            for (const l of String(d).split('\n').filter(Boolean)) {
              done++
              process.stdout.write(`[${label} ${done}/${jobs.length} ${Math.round((Date.now() - t0) / 1000)}s] ${l}\n`)
            }
          })
          p.on('close', () => res())
        }),
    ),
  )
  const want = new Set(jobs.map((j) => j.id))
  return readdirSync(join(out, 'games'))
    .filter((f) => want.has(f.replace(/\.json$/, '')))
    .map((f) => JSON.parse(readFileSync(join(out, 'games', f), 'utf8')) as { trace: MatchupGame['trace']; mine: Side })
    .map((d) => ({ trace: d.trace, mine: d.mine }))
}

const lookLine = look > 0 ? `AI: 한 수 앞 보기 켬 (후보 ${look}개)` : 'AI: 기본 (한 수 앞 보기 끔)'
const opp = await loadRoster(arg('opp'))
writeFileSync(join(out, 'rosters', 'opp.json'), JSON.stringify(opp, null, 1))
const ownedFile = arg('owned')

if (!ownedFile) {
  /* ── 1) 두 로스터 대결 ── */
  const mine = await loadRoster(arg('mine'))
  writeFileSync(join(out, 'rosters', 'mine.json'), JSON.stringify(mine, null, 1))
  const scs = scenarios(pairs, [mine, opp], seed0)
  const games = await runAll(gamesFor(0, mine, opp, scs, look, 'g'), 'match')
  const md = matchupReport(games, {
    mineName: mine.name || '내 로스터',
    oppName: opp.name || '상대',
    setup: [`내 로스터: ${describe(mine)}`, `상대: ${describe(opp)}`, `${games.length}판 (임무·전장·지형 조합 ${pairs}개 × 진영 바꿔 2판), ${lookLine}`],
  })
  writeFileSync(join(out, 'report.md'), md)
  process.stdout.write(`\n→ ${out}/report.md\n`)
} else {
  /* ── 2) 보유 모형으로 후보 로스터 찾기 ── */
  // 앱 보유 모형 창의 '텍스트로 내려받기' 파일(.txt)이나 JSON 파일을 읽는다
  const ownedText = readFileSync(ownedFile, 'utf8')
  const counts: OwnedCounts = ownedFile.endsWith('.txt')
    ? parseOwnedModelsText(ownedText)
    : (() => {
        const raw = JSON.parse(ownedText) as { counts?: OwnedCounts } & OwnedCounts
        return (raw.counts && typeof raw.counts === 'object' ? raw.counts : raw) as OwnedCounts
      })()
  const base = arg('mine') ? await loadRoster(arg('mine')) : null
  const race = RACE_DATA.find((r) => r.id === (arg('race') || base?.raceId))
  if (!race) throw new Error('--race terran|zerg|protoss 필요')
  const mineralCap = base?.mineralCap ?? opp.mineralCap
  const fits = (r: Roster) => rosterModelShortages(race, r, counts).length === 0
  const rng = seededRng(seed0 * 31337)
  const sig = (r: Roster) => [r.factionCardId, ...r.units.map((e) => `${e.unitId}:${e.squadTierIndex}:${e.upgradeIndexes.join('.')}`).sort(), ...[...r.tacticalCardIds].sort()].join('|')
  const cands: Roster[] = []
  if (base) {
    cands.push({ ...base, name: `지금 로스터 (${base.name})` })
    const short = rosterModelShortages(race, base, counts)
    if (short.length) process.stdout.write(`주의: 지금 로스터는 보유 모형보다 많이 씀: ${short.map((x) => `${x.kind.name.ko} ${x.need}/${x.owned}`).join(', ')}\n`)
  }
  const seen = new Set(cands.map(sig))
  const nCand = Number(arg('candidates', '12'))
  for (let tries = 0; cands.length < nCand + (base ? 1 : 0) && tries < nCand * 20; tries++) {
    const r = randomRoster(race, rng, { mineralCap, fits })
    // 광물을 너무 남긴 후보는 뺀다 (한도의 90% 이상)
    if (rosterMineralTotal(race, r) < mineralCap * 0.9 || seen.has(sig(r))) continue
    seen.add(sig(r))
    cands.push({ ...r, name: `후보 ${cands.length + (base ? 0 : 1)}` })
  }
  if (!cands.length) throw new Error('보유 모형으로 광물 한도 90% 이상 채운 로스터를 만들지 못함')
  cands.forEach((r, i) => writeFileSync(join(out, 'rosters', `cand-${i}.json`), JSON.stringify(r, null, 1)))
  process.stdout.write(`후보 ${cands.length}개\n${cands.map((r, i) => `  ${i}: ${describe(r)}`).join('\n')}\n`)

  // 1단계: 모두 짧게 (한 수 앞 보기 끔)
  const screenN = Number(arg('screen', '2'))
  const scs1 = scenarios(screenN, [opp], seed0 + 1)
  const screenGames = await runAll(cands.flatMap((r, i) => gamesFor(i, r, opp, scs1, 0, `c${i}s`)), 'screen')
  const byCand = (games: MatchupGame[], ids: string[]) => games.filter((g) => ids.some((p) => g.trace.id.startsWith(p)))
  const screened = cands
    .map((r, i) => ({ i, r, s: summarize(byCand(screenGames, [`c${i}s`])) }))
    .sort((a, b) => b.s.margin - a.s.margin)
  // 2단계: 상위 후보를 제대로
  const topN = Math.min(Number(arg('top', '3')), screened.length)
  const top = screened.slice(0, topN)
  if (base && !top.some((x) => x.i === 0)) top.push(screened.find((x) => x.i === 0)!)
  const scs2 = scenarios(pairs, [opp], seed0)
  const finalGames = await runAll(top.flatMap((x) => gamesFor(x.i, x.r, opp, scs2, look, `c${x.i}f`)), 'final')
  const finals = top.map((x) => ({ ...x, games: byCand(finalGames, [`c${x.i}f`]) })).map((x) => ({ ...x, f: summarize(x.games) })).sort((a, b) => b.f.margin - a.f.margin)

  const L: string[] = [`# 보유 모형으로 ${opp.name || '상대'} 상대하기`, '']
  L.push(`- 상대: ${describe(opp)}`, `- 보유 모형 안에서 편성 규칙·광물 한도(${mineralCap})를 지키는 후보 ${cands.length}개${base ? ' (지금 로스터 포함)' : ''}`)
  L.push(`- 1단계: 후보마다 ${screenGames.length / cands.length}판 (기본 AI) → 상위 ${topN}개${base && top.length > topN ? ' + 지금 로스터' : ''}를 2단계에서 ${pairs * 2}판씩 (${lookLine})`, '')
  L.push('## 순위', '', '| 순위 | 후보 | 승-패-무 | 승률 | 승점 차 |', '|---|---|---|---|---|')
  finals.forEach((x, n) => L.push(`| ${n + 1} | ${x.r.name} | ${x.f.wins}-${x.f.losses}-${x.f.draws} | ${Math.round(x.f.winRate * 100)}% (${Math.round(x.f.ci[0] * 100)}–${Math.round(x.f.ci[1] * 100)}%) | ${x.f.margin >= 0 ? '+' : ''}${x.f.margin.toFixed(1)} ± ${x.f.marginCi.toFixed(1)} |`))
  L.push('')
  for (const x of finals) L.push(`- **${x.r.name}**: ${describe(x.r)}`)
  L.push('', '### 1단계 (짧게 돌린 결과)', '', '| 후보 | 승-패-무 | 승점 차 |', '|---|---|---|')
  for (const x of screened) L.push(`| ${x.r.name} | ${x.s.wins}-${x.s.losses}-${x.s.draws} | ${x.s.margin >= 0 ? '+' : ''}${x.s.margin.toFixed(1)} |`)
  L.push('')
  finals.forEach((x, n) => {
    L.push(`# ${n + 1}위 ${x.r.name}`, '')
    L.push(matchupReport(x.games, { mineName: x.r.name, oppName: opp.name || '상대', setup: [describe(x.r)], brief: n > 0, title: '' }), '')
  })
  writeFileSync(join(out, 'report.md'), L.join('\n'))
  process.stdout.write(`\n→ ${out}/report.md\n`)
}
