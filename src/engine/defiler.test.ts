import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { defiler } from '../data/zerg/units/defiler'
import { hatchery } from '../data/zerg/tactical/hatchery'
import { lair } from '../data/zerg/tactical/lair'
import { MISSION_CARDS } from '../data/scenario'
import { blockedNotes, gate } from './flow'
import { instantBlocked, spentBlocked } from './reactions'
import { activeOptions, applyActive, formation, getUnit, newGame, placeUnit, reactionOptions, weaponsFor, type Game, type GameConfig } from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 24, h: 24 },
  markers: [{ n: 5, x: 12, y: 12 }],
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
}
const plague = { ability: defiler.upgrades.find((u) => u.ability.id === 'Plague')!.ability }

function game(): Game {
  let g = newGame(config, [
    { side: 'A', card: marine, models: 5 },
    { side: 'B', card: zergling, models: 12 },
    { side: 'B', card: defiler, models: 1, upgrades: [plague] },
  ], { B: [hatchery, lair] })
  const put = (uid: string, x: number, y: number) => {
    g = placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
  }
  put('A-Marine', 12, 18)
  put('B-Zergling', 12, 9)
  put('B-Defiler', 12, 6)
  return { ...g, phase: 'movement', turn: 'B' }
}

describe('파멸충', () => {
  it('암흑 구름: 토큰 근처 아군이 사격 대상이면 반응 (흡수로 비용)', () => {
    let g = game()
    const o = activeOptions(g, 'B-Defiler').find((x) => x.ability.id === 'Gestate Dark Swarm')!
    g = applyActive(g, o)
    g = { ...g, phase: 'assault', turn: 'A' }
    const w = weaponsFor(getUnit(g, 'A-Marine'), 'Assault')[0]
    const opts = reactionOptions(g, 'B', { kind: 'targeted', attack: 'ranged', attacker: 'A-Marine', target: 'B-Zergling', weapon: w })
        expect(opts.some((x) => x.ability.id === 'Dark Swarm')).toBe(true)
    const eat = opts.find((x) => x.effect.consume)!
    expect(eat.cost).toBe(0)
    expect(eat.weight).toBeGreaterThan(opts.find((x) => !x.effect.consume)!.weight)
  })
  it('암흑 구름: 반응 불가(INSTANT) 무기면 묻지 않고, 못 쓴 반응을 공격 안내·기록에 남긴다', async () => {
    let g = game()
    g = applyActive(g, activeOptions(g, 'B-Defiler').find((x) => x.ability.id === 'Gestate Dark Swarm')!)
    g = { ...g, phase: 'assault', turn: 'A' }
    const w0 = weaponsFor(getUnit(g, 'A-Marine'), 'Assault')[0]
    const weapon = { ...w0, stat: { ...w0.stat, keyword: [...(w0.stat.keyword ?? []), { name: 'INSTANT' as const }] } }
    const trig = { kind: 'targeted' as const, attack: 'ranged' as const, attacker: 'A-Marine', target: 'B-Zergling', weapon }
    expect(reactionOptions(g, 'B', trig)).toEqual([])
    expect(instantBlocked(g, 'B', trig).map((o) => o.ability.id)).toEqual(['Dark Swarm'])
    let asked = 0
    const r = await gate({ ask: () => (asked++, null) }, g, trig)
    expect(asked).toBe(0)
    expect(blockedNotes(r.blocked, 'target').map((n) => n.name.ko)).toEqual(['암흑 구름'])
    expect(r.game.log.at(-1)?.ko).toContain('반응 불가 무기라 파멸충 암흑 구름 못 씀')
  })
  it('10.4 반응 제한: 이번 활성화에 이미 반응을 썼으면 묻지 않고, 못 쓴 반응을 안내·기록에 남긴다', async () => {
    let g = game()
    g = applyActive(g, activeOptions(g, 'B-Defiler').find((x) => x.ability.id === 'Gestate Dark Swarm')!)
    g = { ...g, phase: 'assault', turn: 'A' }
    g = { ...g, reactedAt: { ...g.reactedAt, B: g.actSeq ?? 0 } }
    const weapon = weaponsFor(getUnit(g, 'A-Marine'), 'Assault')[0]
    const trig = { kind: 'targeted' as const, attack: 'ranged' as const, attacker: 'A-Marine', target: 'B-Zergling', weapon }
    expect(reactionOptions(g, 'B', trig).filter((o) => o.ability.type === 'Reaction')).toEqual([])
    expect(spentBlocked(g, 'B', trig).map((o) => o.ability.id)).toEqual(['Dark Swarm'])
    let asked = 0
    const r = await gate({ ask: () => (asked++, null) }, g, trig)
    expect(asked).toBe(0)
    expect(blockedNotes(r.spent, 'target', 'spent').map((n) => [n.name.ko, n.why])).toEqual([['암흑 구름', 'spent']])
    expect(r.game.log.at(-1)?.ko).toContain('이번 활성화에 반응을 이미 써서 파멸충 암흑 구름 못 씀')
  })
  it('암흑 구름 배양: 근접 아군이 사격 유닛에게 다가갈 길목에', () => {
    const g = game()
    const o = activeOptions(g, 'B-Defiler').find((x) => x.ability.id === 'Gestate Dark Swarm')!
    expect(o.summary.ko).toContain('길목')
    const t = applyActive(g, o).tokens!.find((x) => x.kind === 'darkSwarm')!
    // 저글링(y 9)에서 해병(y 18) 쪽으로
    expect(t.y).toBeGreaterThan(9)
  })
  it('역병: 사거리 안 적이 있으면 후보, 흡수 우선', () => {
    let g = game()
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 14, g.config.board))
    g = { ...g, phase: 'assault', turn: 'B' }
    const ops = activeOptions(g, 'B-Defiler').filter((x) => x.ability.id === 'Plague')
        expect(ops.length).toBeGreaterThan(0)
    // 값싼 먹이(저글링)가 있으면 흡수 쪽이 더 낫다
    const best = [...ops].sort((a, b) => b.weight - a.weight)[0]
    expect(best.costNote?.en).toContain('Consume')
  })
})
