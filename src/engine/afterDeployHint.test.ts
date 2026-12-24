import { describe, expect, it } from 'vitest'
import { zealot } from '../data/protoss/units/zealot'
import { marine } from '../data/terran/units/marine'
import { warpPrism } from '../data/protoss/tactical/warpPrism'
import { taldarim } from '../data/protoss/tactical/taldarim'
import { BATTLEFIELD_CARDS, MISSION_CARDS } from '../data/scenario'
import { activeOptions, afterDeployActives, formation, getUnit, newGame, type Game, type GameConfig } from '.'
import { applyCommand } from './commands'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const card = BATTLEFIELD_CARDS.find((c) => c.id === 'breakthrough')!.sides.standard
const config: GameConfig = {
  board: { w: card.width, h: card.height },
  markers: card.markers.map(([n, x, y]) => ({ n, x, y })),
  zones: card.zones.map((z) => ({ side: z.color === 'red' ? 'B' : 'A', poly: z.points })),
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.standard },
  players: { A: { name: 'P', race: 'Protoss' }, B: { name: 'T', race: 'Terran' } },
}

// 제보 2026-12-24: '전개하면서 카드를 못 쓴다' (전진 수정탑, 차원 분광기 등). 규칙상 전개 전에는 못 쓰고 전개 뒤에는 쓴다 (10.2, FAQ deployment-7)
describe('전개와 카드 능력', () => {
  const start = (): Game => ({ ...newGame(config, [{ side: 'A', card: zealot, models: 2 }, { side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 5 }], { A: [warpPrism, taldarim] }), phase: 'movement', active: 'A' }) as Game

  it('예비 병력에서는 카드 능력을 못 쓰고, 전개한 뒤에 쓸 수 있는 것으로 알려 준다', () => {
    const g = start()
    expect(activeOptions(g, 'A-Zealot').filter((o) => o.card)).toEqual([])
    const names = afterDeployActives(g, 'A-Zealot').map((x) => `${x.card?.ko}:${x.ability.name.ko}`)
    expect(names).toEqual(expect.arrayContaining(['차원 분광기:위상', '차원 분광기:차원로', '탈다림:전진 수정탑']))
  })

  it('진입 경계로 전개한 뒤에는 같은 활성화에 카드 능력을 쓸 수 있다', async () => {
    const g = start()
    const u = getUnit(g, 'A-Zealot')
    const g2 = await applyCommand({}, g, { t: 'deploy', side: 'A', unit: u.uid, models: formation(u, 3, 18, g.config.board), route: { kind: 'edge' } })
    const ids = activeOptions(g2, u.uid, true).map((o) => o.ability.id)
    expect(ids).toEqual(expect.arrayContaining(['Phase', 'Warp Conduit', 'Proxy Pylon']))
    expect(afterDeployActives(g2, u.uid)).toEqual([])
  })
})
