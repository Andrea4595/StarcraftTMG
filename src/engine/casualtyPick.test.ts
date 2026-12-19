/**
 * 사상자는 방어자가 고른다 (8.7.4 5단계, 8.7.5). 사람이 고를 여지가 있을 때만 묻고, 고른 답은 선택 기록에 { k }로 남아 다시 돌릴 수 있다.
 */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { applyAttack, autoCasualties, casualtyChoice, casualtyOptions, formation, getUnit, newGame, placeUnit, type Game, type GameConfig, type UnitSetup } from '.'
import type { FlowHooks } from './flow'
import { applyCommand, replayChoices, type ChoiceEntry } from './commands'
import { seeded, setEngineRng } from './rng'
import type { AttackRoll } from './types'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: 'Terran' }, B: { name: 'B', race: 'Zerg' } },
  }
  return { ...newGame(config, units), phase: 'assault', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const roll = (_g: Game, removed: number, extra: Partial<AttackRoll> = {}) => ({ attacker: 'A-Marine', target: 'B-Zergling', kind: 'ranged', removed, totalDamage: removed, newMarker: 0, priorMarker: 0, ...extra }) as AttackRoll

describe('사상자 고르기 (8.7.4·8.7.5)', () => {
  it('8.7.4 교전 중이 아니면 보이는 모형 중 아무것이나 고를 수 있다', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }])
    g = put(put(g, 'A-Marine', 15, 24), 'B-Zergling', 15, 10)
    const ids = getUnit(g, 'B-Zergling').models.map((m) => m.id)
    expect(casualtyOptions(g, roll(g, 2), [])).toEqual(ids)
    expect(casualtyOptions(g, roll(g, 2, { visible: [ids[1], ids[2]] }), [])).toEqual([ids[1], ids[2]])
    expect(casualtyChoice(g, roll(g, 2))).toBe(true)
    // 보이는 모형 둘을 둘 다 빼야 하면 고를 게 없다
    expect(casualtyChoice(g, roll(g, 2, { visible: [ids[1], ids[2]] }))).toBe(false)
    // 다 죽으면 고를 게 없다
    expect(casualtyChoice(g, roll(g, 4))).toBe(false)
  })

  it('8.7.4 고른 모형이 빠지고, 규칙에 맞지 않으면 자동으로 뺀다', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }])
    g = put(put(g, 'A-Marine', 15, 24), 'B-Zergling', 15, 10)
    const ids = getUnit(g, 'B-Zergling').models.map((m) => m.id)
    const picked = [ids[0], ids[3]]
    expect(getUnit(applyAttack(g, roll(g, 2), picked), 'B-Zergling').models.map((m) => m.id)).toEqual([ids[1], ids[2]])
    // 보이지 않는 모형을 고르면 무시하고 자동
    const r = roll(g, 1, { visible: [ids[1]] })
    expect(getUnit(applyAttack(g, r, [ids[0]]), 'B-Zergling').models.map((m) => m.id)).toEqual(ids.filter((id) => id !== ids[1]))
    expect(autoCasualties(g, r)).toEqual([ids[1]])
  })

  it('8.7.5 교전 중이면 교전 범위 밖 모형부터', () => {
    let g = setup([{ side: 'A', card: marine, models: 1 }, { side: 'B', card: zergling, models: 4 }])
    g = put(g, 'A-Marine', 15, 15)
    const mar = getUnit(g, 'A-Marine').models[0]
    const zb = getUnit(g, 'B-Zergling')
    // 첫 모형만 해병에 베이스 접촉, 나머지는 멀리
    const touch = mar.y - getUnit(g, 'A-Marine').base.b - zb.base.b
    g = placeUnit(g, 'B-Zergling', [
      { ...zb.models[0], x: mar.x, y: touch },
      { ...zb.models[1], x: mar.x - 1.2, y: touch - 1.5 },
      { ...zb.models[2], x: mar.x, y: touch - 2.4 },
      { ...zb.models[3], x: mar.x + 1.2, y: touch - 1.5 },
    ])
    const ids = zb.models.map((m) => m.id)
    const opts = casualtyOptions(g, roll(g, 1, { attacker: 'A-Marine' }), [])
    expect(opts).not.toContain(ids[0])
    // 셋을 다 빼면 마지막은 교전 중인 모형 하나만 남는다
    expect(casualtyOptions(g, roll(g, 4), [ids[1], ids[2], ids[3]])).toEqual([ids[0]])
  })

  it('사람에게 묻고 답을 기록에 남기며, 다시 돌리면 같은 모형이 빠진다', async () => {
    let g = setup([{ side: 'A', card: marine, models: 6 }, { side: 'B', card: zergling, models: 6 }])
    g = put(put(g, 'A-Marine', 15, 22), 'B-Zergling', 15, 14)
    const ids = getUnit(g, 'B-Zergling').models.map((m) => m.id)
    const entries: ChoiceEntry[] = []
    let asked = 0
    const wanted = (r: AttackRoll) => ids.slice(ids.length - r.removed)
    const h: FlowHooks = {
      onChoice: (e) => entries.push(e),
      pickCasualties: (side, q) => {
        asked++
        expect(side).toBe('B')
        return wanted(q.roll)
      },
    }
    let after: Game | null = null
    for (let seed = 1; seed < 40 && !asked; seed++) {
      entries.length = 0
      setEngineRng(seeded(seed))
      const w = getUnit(g, 'A-Marine').card.abilities.find((a) => a.kind === 'weapon')!
      if (w.kind !== 'weapon') continue
      after = await applyCommand(h, g, { t: 'attack', side: 'A', unit: 'A-Marine', target: 'B-Zergling', weapon: w.id, kind: 'ranged' })
      if (asked) {
        const k = entries.find((e) => 'k' in e)
        expect(k && 'k' in k && k.k.side).toBe('B')
        const left = getUnit(after, 'B-Zergling').models.map((m) => m.id)
        expect(left).toEqual(ids.filter((id) => !(k as { k: { ids: number[] } }).k.ids.includes(id)))
        setEngineRng(seeded(seed))
        const again = await replayChoices(g, entries)
        expect(getUnit(again, 'B-Zergling').models.map((m) => m.id)).toEqual(left)
      }
    }
    expect(asked).toBe(1)
  })
})
