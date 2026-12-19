/**
 * 실제 게임 기록(engine-logs/*.json)을 지금 엔진으로 다시 돌려, 기록된 로그와 처음 어긋나는 곳을 찾는다.
 * 엔진 규칙을 고친 뒤 실제 판이 어떻게 달라지는지 (또는 기록이 더는 맞지 않는지) 본다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/replay-logs.ts DIR [--out FILE.md]
 *
 * 기록에 setup.replay(로스터 압축)가 있으면 카드까지 똑같이 만든다. 없으면(2026-12-18 전 기록) 유닛·업그레이드만으로
 * 비슷하게 만든다 (전술 카드 없음 → 카드 능력·자원을 쓴 판은 거기서 어긋난다: '근사'로 표시).
 *
 * 2026-12-19 전 기록의 config는 끝 상태라 거대 유닛이 밀어 버린 지형이 빠져 있다: 지형 시드로 다시 만들어
 * 기록의 지형을 모두 포함하면 그것으로 시작한다.
 *
 *   --since ISO   이 시각 뒤에 바뀐 기록만
 *   --json FILE   판마다 결과 (밤 점검이 기록의 커밋으로 다시 돌려 볼 때 쓴다)
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newGame, replayChoices, seeded, setDecisionRng, setEngineRng, type ChoiceEntry, type Game, type Side, type UnitSetup } from '../src/engine'
import { RACE_DATA } from '../src/simulator/races'
import { terrainLayout } from '../src/engine/terrain'
import { importRoster } from '../src/simulator/rosterImport'
import type { Roster, TacticalCard, UnitCard } from '../src/types'
import type { GameRecord } from '../src/simulator/gameRecord'

const dir = process.argv[2]
const outI = process.argv.indexOf('--out')
const out = outI >= 0 ? process.argv[outI + 1] : ''
const opt = (k: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : ''
}
const since = opt('since')
const jsonOut = opt('json')
const files = (function walk(d: string): string[] {
  return readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : f.endsWith('.json') ? [join(d, f)] : []))
})(dir)

const unitCards = new Map<string, UnitCard>(RACE_DATA.flatMap((r) => r.units.map((u) => [u.id, u] as [string, UnitCard])))

function build(rec: GameRecord): { units: UnitSetup[]; cards: Partial<Record<Side, TacticalCard[]>>; approx: boolean } | null {
  const rp = rec.setup.replay
  if (rp) {
    const units: UnitSetup[] = []
    const cards: Partial<Record<Side, TacticalCard[]>> = {}
    for (const side of rp.order.length ? rp.order : (['A', 'B'] as Side[])) {
      const imp = importRoster(JSON.parse(rp.rosters[side]) as Roster, side)
      if (!imp) return null
      units.push(...imp.units)
      cards[side] = imp.cards
    }
    return { units, cards, approx: false }
  }
  const units: UnitSetup[] = []
  for (const u of rec.setup.units) {
    const card = unitCards.get(u.card)
    if (!card) return null
    units.push({ side: u.side, card, models: u.models, upgrades: u.upgrades.map((id) => card.upgrades.find((x) => x.ability.id === id)).filter((x): x is NonNullable<typeof x> => !!x).map((x) => ({ ability: x.ability })) })
  }
  return { units, cards: {}, approx: true }
}

/** 끝 상태 config에서 시작 지형 되살리기 (밀려난 크기 0·1 지형) */
function startConfig(rec: GameRecord): GameRecord['config'] {
  if (rec.initialConfig || !rec.config.terrain?.length) return rec.config
  const c = rec.config
  const lay = terrainLayout(c.board, c.markers, rec.setup.terrainSeed, c.terrainTheme, c.zones)
  const key = (t: { id: string; kind: string; size: number }) => `${t.id}|${t.kind}|${t.size}`
  const made = new Set(lay.terrain.map(key))
  return c.terrain.every((t) => made.has(key(t))) ? { ...c, terrain: lay.terrain } : c
}

type Result = { id: string; file: string; commit?: string; exact: boolean; ok: boolean; err?: string; line?: number; diff?: string }

const main = async () => {
  const results: Result[] = []
  const rows: string[] = []
  let same = 0
  let tried = 0
  for (const f of files.sort()) {
    const rec = JSON.parse(readFileSync(f, 'utf8')) as GameRecord
    if (since && rec.updatedAt < since) continue
    const entries = (rec.choices?.entries ?? []) as ChoiceEntry[]
    if (entries.length < 3) continue
    const b = build(rec)
    if (!b) {
      rows.push(`| ${rec.id} | - | 만들 수 없음 (카드 없음) | |`)
      continue
    }
    tried++
    setEngineRng(seeded(rec.choices!.seed))
    setDecisionRng(() => {
      throw new Error('AI decision used during replay')
    })
    const g0 = newGame(startConfig(rec), b.units, b.cards)
    let g: Game | null = null
    let err = ''
    try {
      g = await replayChoices(g0, entries)
    } catch (e) {
      err = (e as Error).message
    }
    // 오류가 나도 거기까지의 로그를 보고 싶지만 replayChoices는 상태를 돌려주지 않는다: 로그 비교는 끝까지 돈 판만
    const logA = rec.log
    const logB = g?.log ?? []
    const i = logA.findIndex((l, k) => logB[k]?.en !== l.en)
    const diff = i >= 0 && g ? `줄 ${i}: 기록 "${logA[i].en}" / 지금 "${logB[i]?.en ?? '(없음)'}"` : ''
    if (!err && i < 0) same++
    results.push({ id: rec.id, file: f, commit: rec.app.commit, exact: !b.approx, ok: !err && i < 0, ...(err ? { err } : {}), ...(i >= 0 && g ? { line: i, diff } : {}) })
    const where = `${rec.startedAt.slice(0, 16)} ${rec.setup.rosters.A ?? ''} vs ${rec.setup.rosters.B ?? ''}`
    rows.push(`| ${rec.id} | ${b.approx ? '근사' : '정확'} | ${err ? `오류: ${err}` : i < 0 ? '같음' : diff} | ${where} |`)
    console.error(`${rec.id} ${err || (i < 0 ? 'same' : diff)}`)
  }
  const md = [`# 실제 기록 다시 돌리기 (${tried}판, 같음 ${same})`, '', '| 기록 | 만들기 | 결과 (처음 어긋난 곳) | 판 |', '|---|---|---|---|', ...rows].join('\n')
  if (out) writeFileSync(out, md + '\n')
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify(results, null, 1))
  console.log(md)
}
void main()
