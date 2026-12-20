/** 은신 유닛은 충격 키워드에 면역 (11장 HIDDEN): 파괴적인 돌진도 굴림 창 없이 건너뛴다 */
import { describe, expect, it } from 'vitest'
import { roach } from '../data/zerg/units/roach'
import { marine } from '../data/terran/units/marine'
import { MISSION_CARDS } from '../data/scenario'
import { applyCommand, formation, getUnit, newGame, placeUnit, seeded, setEngineRng, type AttackRoll, type FlowHooks, type Game, type GameConfig } from '.'

const fl = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = { board: { w: 30, h: 30 }, markers: [], mission: { id: 'frontlines', name: fl.name, side: fl.sides.skirmish }, players: { A: { name: 'Z', race: 'Zerg' }, B: { name: 'T', race: 'Terran' } } }
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))

async function chargeInto(hidden: boolean) {
  let g = newGame(config, [{ side: 'A', card: roach, models: 1 }, { side: 'B', card: marine, models: 1 }], { A: [], B: [] })
  g = { ...put(put(g, 'A-Roach', 15, 17), 'B-Marine', 15, 15), phase: 'assault', turn: 'A', passed: [] }
  if (hidden) g = { ...g, units: g.units.map((u) => (u.uid === 'B-Marine' ? { ...u, statuses: [...(u.statuses ?? []), 'HIDDEN'] } : u)) }
  const shown: AttackRoll[] = []
  const h: FlowHooks = { ask: () => null, showAttack: async (_g, roll) => (shown.push(roll), roll) }
  const prev = setEngineRng(seeded(1))
  const x = await applyCommand(h, g, { t: 'charge', side: 'A', unit: 'A-Roach', target: 'B-Marine' })
  setEngineRng(prev)
  return { x, impacts: shown.filter((r) => r.kind === 'impact') }
}

describe('은신과 충격', () => {
  it('11 HIDDEN: 은신 대상은 파괴적인 돌진 충격 굴림을 하지 않는다', async () => {
    const { x, impacts } = await chargeInto(true)
    expect(impacts).toEqual([])
    expect(x.log.some((l) => l.ko.includes('은신 상태라'))).toBe(true)
  })
  it('은신이 아니면 충격을 굴린다', async () => {
    const { impacts } = await chargeInto(false)
    expect(impacts.length).toBe(1)
  })
})
