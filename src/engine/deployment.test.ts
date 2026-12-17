import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { BATTLEFIELD_CARDS, MISSION_CARDS } from '../data/scenario'
import { checkDeploy, entryDepth, entryEdges, formation, getUnit, newGame, type GameConfig } from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const card = BATTLEFIELD_CARDS.find((c) => c.id === 'breakthrough')!.sides.standard
const config: GameConfig = {
  board: { w: card.width, h: card.height },
  markers: card.markers.map(([n, x, y]) => ({ n, x, y })),
  zones: card.zones.map((z) => ({ side: z.color === 'red' ? 'B' : 'A', poly: z.points })),
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.standard },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
}

describe('전개 카드', () => {
  it('영향권이 닿는 판 가장자리가 진입 경계 (돌파구: 청색 왼쪽, 적색 오른쪽)', () => {
    const g = newGame(config, [{ side: 'A', card: marine, models: 5 }, { side: 'B', card: zergling, models: 6 }])
    const a = entryEdges(g, 'A')
    expect(a).toHaveLength(1)
    expect(a[0].a.x).toBe(0)
    expect(a[0].n.x).toBe(1)
    const m = getUnit(g, 'A-Marine')
    const models = formation(m, 3, 18, g.config.board)
    expect(entryDepth(g, 'A', models[0], m.base)).toBeLessThanOrEqual(4)
    expect(checkDeploy(g, m, models)).toEqual({ ok: true })
    // 위쪽 가장자리는 이 카드에서 진입 경계가 아니다
    const top = formation(m, 27, 3, g.config.board)
    expect(checkDeploy(g, m, top).ok).toBe(false)
  })
})
