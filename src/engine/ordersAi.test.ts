import { describe, expect, it } from 'vitest'
import { jimRaynor } from '../data/terran/units/jimRaynor'
import { marine } from '../data/terran/units/marine'
import { zealot } from '../data/protoss/units/zealot'
import { MISSION_CARDS } from '../data/scenario'
import { activeOptions, formation, getUnit, newGame, placeUnit, type Game, type GameConfig, type UnitSetup } from '.'

// 사용자 2026-12-20: 레이너는 명령(2 CP, 활성화 마커 제거)으로 바이오닉을 한 번 더 움직여 중앙으로 보낸다
const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 15, y: 15 }],
    terrain: [],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'P', race: 'Protoss' } },
  }
  const cards = { A: Array.from({ length: 4 }, (_, i) => ({ key: 'pay' + i, card: { resource: 3, isUnique: false, cardAbilities: [], name: { ko: 'x', en: 'x' } } as never, ready: true })), B: [] }
  return { ...newGame(config, units), phase: 'movement', turn: 'A', cards }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const act = (g: Game, uid: string) => ({ ...g, units: g.units.map((u) => (u.uid === uid ? { ...u, activated: true } : u)) })
const removeMarker = (g: Game) => activeOptions(g, 'A-Jim Raynor').find((o) => o.ability.id === 'Orders' && /Activation Marker/.test(o.summary.en))

describe('명령: 활성화 마커 제거 (사용자 2026-12-20)', () => {
  const units: UnitSetup[] = [
    { side: 'A', card: jimRaynor, models: 1 },
    { side: 'A', card: marine, models: 4 },
    { side: 'B', card: zealot, models: 2 },
  ]
  it('마커에서 먼 해병을 한 번 더 움직이는 값이 이미 마커 위 해병보다 크다', () => {
    let far = put(put(put(setup(units), 'A-Jim Raynor', 8, 25), 'A-Marine', 10, 25), 'B-Zealot', 15, 2)
    far = act(far, 'A-Marine')
    let near = put(put(put(setup(units), 'A-Jim Raynor', 14, 20), 'A-Marine', 15, 16), 'B-Zealot', 15, 2)
    near = act(near, 'A-Marine')
    const wf = removeMarker(far)!.weight
    const wn = removeMarker(near)?.weight ?? 0
    expect(wf).toBeGreaterThan(wn)
    expect(wf).toBeGreaterThan(0.3)
  })
})
