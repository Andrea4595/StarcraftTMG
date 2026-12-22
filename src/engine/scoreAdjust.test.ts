/** 득점 화면에서 +/−로 고친 승점이 'score' 명령에 담겨 반영되는지 (친구와 대전·다시 보기도 같은 명령을 돌린다) */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { newGame, type Game, type GameConfig } from '.'
import type { FlowHooks } from './flow'
import { applyCommand } from './commands'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function vpGame(): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: 'Terran' }, B: { name: 'B', race: 'Zerg' } },
  }
  return { ...newGame(config, [{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }]), phase: 'vp', turn: 'A' }
}
const h = {} as FlowHooks

describe('승점 직접 고치기', () => {
  it('고친 값이 없으면 계산한 승점 그대로', async () => {
    const g = await applyCommand(h, vpGame(), { t: 'score' })
    expect(g.vp).toEqual({ A: 0, B: 0 })
  })
  it('고친 값(gained)을 그대로 더하고 차이를 직접 입력으로 남긴다', async () => {
    const g = await applyCommand(h, vpGame(), { t: 'score', gained: { A: 2, B: 1 } })
    expect(g.vp).toEqual({ A: 2, B: 1 })
    expect(g.vpLog?.filter((e) => e.ko === '직접 입력').map((e) => [e.side, e.vp])).toEqual([['A', 2], ['B', 1]])
  })
})
