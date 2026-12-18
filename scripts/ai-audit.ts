/**
 * AI 판단 감사: 규칙상 쓸 수 있는 능력(단계 맞음·비용 됨·안 씀)인데 엔진이 선택지를 하나도 내놓지 않은 상태를 센다.
 * 처리기가 AI 판단(위협·쓸모) 때문에 []를 돌려주면 사람도 그 능력을 못 쓴다 → 규칙 정확도 문제.
 * 숫자가 높은 능력은 처리기를 열어 '규칙상 불가'인지 'AI 조건'인지 사람이 본다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-audit.ts --n 12 [--suite scripts/bench/v1.json] [--out FILE.md]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { runBattle, type Matchup } from '../src/autobattle/runner'
import { activeOptions, blockedActives } from '../src/engine/abilities'
import { CARD_ACTIVES } from '../src/engine/cards'
import { resourcesReady } from '../src/engine/reactions'
import { alive } from '../src/engine/geometry'
import type { Game } from '../src/engine/types'

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}
const n = Number(arg('n', '12'))
const suiteFile = arg('suite', 'scripts/bench/v1.json')
const out = arg('out', '')
const suite = existsSync(suiteFile) ? (JSON.parse(readFileSync(suiteFile, 'utf8')) as { matchups: { seed: number; matchup: Matchup }[] }) : { matchups: [] }

type Row = { offered: number; empty: number; units: Set<string>; sample?: string }
const rows = new Map<string, Row>()
const row = (k: string) => rows.get(k) ?? (rows.set(k, { offered: 0, empty: 0, units: new Set() }), rows.get(k)!)
const PH: Record<string, string> = { movement: 'Movement', assault: 'Assault', combat: 'Combat' }

function audit(g: Game, id: string) {
  const phase = PH[g.phase]
  if (!phase || !g.turn) return
  for (const u of g.units) {
    if (u.side !== g.turn || !u.onField || u.activated || !alive(u)) continue
    // 유닛 능력: 처리기가 빈 목록을 돌려준 것 (blockedActives 'other')
    for (const b of blockedActives(g, u.uid))
      if (b.why === 'other') {
        const r = row(b.ability.id)
        r.empty++
        r.units.add(u.card.name.en)
        r.sample ??= `${id} R${g.round} ${g.phase} ${u.uid}`
      }
    const opts = activeOptions(g, u.uid)
    for (const id2 of new Set(opts.filter((o) => !o.card).map((o) => o.ability.id))) row(id2).offered++
    // 카드 능력: 준비된 카드의 이 단계 활성 능력인데 이 유닛에 선택지가 없는 것
    for (const c of g.cards?.[u.side] ?? []) {
      if (!c.ready) continue
      for (const a of c.card.cardAbilities) {
        if (a.type !== 'Active' || !CARD_ACTIVES[a.id] || !(a.phase === 'Any' || a.phase === phase)) continue
        const cost = typeof a.cost === 'number' ? a.cost : 0
        if (cost > resourcesReady(g, u.side, c.key)) continue
        if (/Once per Game/i.test(a.rule.en) && (g.onceUsed ?? []).includes(`${u.side}:${a.id}`)) continue
        const r = row(`card:${a.id}`)
        if (opts.some((o) => o.card === c.key && o.ability.id === a.id)) r.offered++
        else {
          r.empty++
          r.units.add(u.card.name.en)
          r.sample ??= `${id} R${g.round} ${g.phase} ${u.uid}`
        }
      }
    }
  }
}

const main = async () => {
  const picks = suite.matchups.slice(0, n)
  let k = 0
  for (const { seed, matchup } of picks) {
    const id = `a${seed}`
    let last = ''
    await runBattle(matchup, seed * 2, id, {
      onGame: (g) => {
        const key = `${g.round}:${g.phase}:${g.turn}:${g.units.filter((u) => u.activated).length}`
        if (key === last) return
        last = key
        audit(g, id)
      },
    })
    console.error(`${++k}/${picks.length}`)
  }
  const list = [...rows].filter(([, r]) => r.empty).sort((a, b) => b[1].empty / (b[1].empty + b[1].offered) - a[1].empty / (a[1].empty + a[1].offered) || b[1].empty - a[1].empty)
  const lines = [
    `# AI 판단 감사 (${picks.length}판, ${suiteFile})`,
    '',
    '쓸 수 있는 상태(단계·비용·미사용)에서 선택지가 없던 비율. 높으면 처리기 조건이 규칙인지 AI 판단인지 본다.',
    '',
    '| 능력 | 없음 | 있음 | 없음 비율 | 유닛 | 예시 |',
    '|---|---|---|---|---|---|',
    ...list.map(([k2, r]) => `| ${k2} | ${r.empty} | ${r.offered} | ${Math.round((100 * r.empty) / (r.empty + r.offered))}% | ${[...r.units].slice(0, 3).join(', ')} | ${r.sample ?? ''} |`),
  ]
  if (out) writeFileSync(out, lines.join('\n') + '\n')
  console.log(lines.join('\n'))
}
void main()
