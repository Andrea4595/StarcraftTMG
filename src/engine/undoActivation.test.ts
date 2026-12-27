/**
 * 활성화 중 무르기 (사용자 2026-12-27): 화면은 명령 전 판으로 돌아가고 기록을 자른다.
 * 주사위를 굴리지 않은 명령만 무르므로 시드 흐름이 그대로여야 하고, 굴린 명령은 판의 주사위 수(rngDraws)로 알아본다.
 */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { formation, getUnit, newGame, placeUnit, type Game, type GameConfig, type UnitSetup } from '.'
import type { FlowHooks } from './flow'
import { applyCommand, replayChoices, type ChoiceEntry } from './commands'
import { counted, engineRng, rngDraws, seeded, setEngineRng } from './rng'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: 'Terran' }, B: { name: 'B', race: 'Zerg' } },
  }
  return newGame(config, units)
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))

describe('활성화 중 무르기', () => {
  it('이동은 주사위를 안 굴리고, 무른 뒤 다른 자리로 옮긴 기록도 같은 주사위로 다시 나온다', async () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }])
    g = { ...put(put(g, 'A-Marine', 15, 24), 'B-Zergling', 15, 4), phase: 'movement', turn: 'A' }
    const entries: ChoiceEntry[] = []
    const h: FlowHooks = { onChoice: (e) => entries.push(e) }
    setEngineRng(counted(seeded(7)))
    const d0 = rngDraws()
    const shift = (dy: number) => getUnit(g, 'A-Marine').models.map((m) => ({ ...m, y: m.y - dy }))
    await applyCommand(h, g, { t: 'move', side: 'A', unit: 'A-Marine', models: shift(4), how: 'move' })
    expect(rngDraws()).toBe(d0)
    // 무르기: 기록을 자르고 같은 판에서 다른 자리로
    entries.length = 0
    let g2 = await applyCommand(h, g, { t: 'move', side: 'A', unit: 'A-Marine', models: shift(2), how: 'move' })
    g2 = await applyCommand(h, g2, { t: 'end', side: 'A', unit: 'A-Marine' })
    expect(entries.length).toBe(2)
    setEngineRng(counted(seeded(7)))
    const again = await replayChoices(g, entries)
    expect(getUnit(again, 'A-Marine').models).toEqual(getUnit(g2, 'A-Marine').models)
  })

  it('사격은 판의 주사위를 굴리니 무르지 못하는 지점이 된다', async () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }])
    g = { ...put(put(g, 'A-Marine', 15, 24), 'B-Zergling', 15, 18), phase: 'assault', turn: 'A' }
    setEngineRng(counted(seeded(3)))
    const d0 = rngDraws()
    const w = getUnit(g, 'A-Marine').card.abilities.find((a) => a.kind === 'weapon')!
    await applyCommand({}, g, { t: 'attack', side: 'A', unit: 'A-Marine', target: 'B-Zergling', weapon: w.kind === 'weapon' ? w.id : '', kind: 'ranged' })
    expect(rngDraws()).toBeGreaterThan(d0)
  })

  it('AI 가늠처럼 잠깐 바꿔 끼운 무작위는 세지 않는다', () => {
    setEngineRng(counted(seeded(1)))
    const d0 = rngDraws()
    engineRng()
    expect(rngDraws()).toBe(d0 + 1)
    const prev = setEngineRng(seeded(1))
    for (let i = 0; i < 5; i++) engineRng()
    setEngineRng(prev)
    expect(rngDraws()).toBe(d0 + 1)
  })
})
