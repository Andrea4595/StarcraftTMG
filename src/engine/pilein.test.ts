import { it, expect } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { newGame, placeUnit, formation, getUnit, chargePlacement, checkPileInLead, pileInPlacement, pileInMovable, type GameConfig, type Game } from '.'
const fl = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = { board: { w: 24, h: 16 }, markers: [], mission: { id: 'frontlines', name: fl.name, side: fl.sides.skirmish }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } }
const place = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
/** 돌격당한 해병이 여러 자리·여러 대표 모형으로 대열 정비해 볼 때, 대표 모형이 적법하면 나머지 모형 자리도 늘 찾아야 한다 */
it('대열 정비: 적법한 대표 모형 자리면 나머지 모형도 놓인다 (8.8.1)', () => {
  const out: string[] = []
  let tries = 0, fails = 0
  for (const zx of [8, 10, 12, 14, 16]) for (const zy of [3, 4, 5]) {
    let g = newGame(config, [{ side: 'A', card: marine, models: 6 }, { side: 'B', card: zergling, models: 12 }])
    g = place(g, 'A-Marine', 12, 11); g = place(g, 'B-Zergling', zx, zy)
    const ms = chargePlacement(g, getUnit(g, 'B-Zergling'), getUnit(g, 'A-Marine'), 10)
    if (!ms) continue
    g = placeUnit(g, 'B-Zergling', ms)
    const m = getUnit(g, 'A-Marine')
    for (const lead of m.models) {
      if (!pileInMovable(g, m, lead)) continue
      const u = { ...m, models: [lead, ...m.models.filter((x) => x.id !== lead.id)] }
      const z = getUnit(g, 'B-Zergling').models
      const near = z.reduce((a, b) => (Math.hypot(b.x - lead.x, b.y - lead.y) < Math.hypot(a.x - lead.x, a.y - lead.y) ? b : a))
      for (let k = 1; k > 0; k -= 0.05) {
        const to = { ...lead, x: lead.x + (near.x - lead.x) * 0.5 * k, y: lead.y + (near.y - lead.y) * 0.5 * k }
        if (!checkPileInLead(g, u, to).ok) continue
        tries++
        const r = pileInPlacement(g, u, to)
        if (!r) { fails++; if (out.length < 3) out.push(`${zx},${zy} lead${lead.id} `) }
        break
      }
    }
  }
  expect(tries).toBeGreaterThan(10)
  expect(`${fails} ${out.join(' ; ')}`).toBe('0 ')
})
