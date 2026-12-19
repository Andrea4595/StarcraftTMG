import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { marauder } from '../data/terran/units/marauder'
import { zergling } from '../data/zerg/units/zergling'
import { roach } from '../data/zerg/units/roach'
import { BATTLEFIELD_CARDS, MISSION_CARDS } from '../data/scenario'
import { newGame, playGame, seeded, setDecisionRng, setEngineRng, type AttackEvent, type Game, type GameConfig } from '.'

const mission = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const card = BATTLEFIELD_CARDS.find((c) => c.id === 'breakthrough')!.sides.standard
const config: GameConfig = {
  board: { w: card.width, h: card.height },
  markers: card.markers.map(([n, x, y]) => ({ n, x, y })),
  zones: card.zones.map((z) => ({ side: z.color === 'red' ? 'B' : 'A', poly: z.points })),
  mission: { id: 'frontlines', name: mission.name, side: mission.sides.standard },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
}

async function run(seed: number): Promise<{ game: Game; attacks: AttackEvent[] }> {
  const prev = setEngineRng(seeded(seed))
  const prevD = setDecisionRng(seeded(seed + 1))
  try {
    const attacks: AttackEvent[] = []
    const g0 = newGame(config, [
      { side: 'A', card: marine, models: 6 },
      { side: 'A', card: marauder, models: 2 },
      { side: 'B', card: zergling, models: 8 },
      { side: 'B', card: roach, models: 2 },
    ])
    const game = await playGame({ onAttack: (e) => attacks.push(e) }, g0)
    return { game, attacks }
  } finally {
    setEngineRng(prev)
    setDecisionRng(prevD)
  }
}

describe('게임 흐름 (화면 없이)', () => {
  it('AI 대 AI 한 판이 끝까지 가고, 같은 시드면 똑같이 재생된다', async () => {
    const a = await run(42)
    expect(a.game.phase).toBe('gameOver')
    expect(a.attacks.length).toBeGreaterThan(0)
    const b = await run(42)
    expect(b.game.vp).toEqual(a.game.vp)
    expect(b.game.log.map((l) => l.en)).toEqual(a.game.log.map((l) => l.en))
    expect(b.attacks).toEqual(a.attacks)
  }, 60000)
})
