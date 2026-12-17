import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zealot } from '../data/protoss/units/zealot'
import { sentry } from '../data/protoss/units/sentry'
import { highTemplar } from '../data/protoss/units/highTemplar'
import { stalker } from '../data/protoss/units/stalker'
import { nexus } from '../data/protoss/tactical/nexus'
import { gateway } from '../data/protoss/tactical/gateway'
import { forge } from '../data/protoss/tactical/forge'
import { MISSION_CARDS } from '../data/scenario'
import {
  activeOptions,
  advance,
  applyActive,
  checkMove,
  finishActivation,
  formation,
  getUnit,
  newGame,
  placeUnit,
  rollAttack,
  rollImpact,
  updateUnit,
  type Game,
  type GameConfig,
} from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 24, h: 24 },
  markers: [{ n: 5, x: 12, y: 12 }],
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'P', race: 'Protoss' } },
}
const up = (card: typeof zealot, id: string) => ({ ability: card.upgrades.find((u) => u.ability.id === id)!.ability })

function game(): Game {
  let g = newGame(config, [
    { side: 'A', card: marine, models: 5 },
    { side: 'B', card: zealot, models: 2, upgrades: [up(zealot, 'My Life for Aiur')] },
    { side: 'B', card: sentry, models: 1 },
    { side: 'B', card: highTemplar, models: 1, upgrades: [up(highTemplar, 'Psionic Storm')] },
    { side: 'B', card: stalker, models: 2 },
  ], { B: [nexus, gateway, forge] })
  const put = (uid: string, x: number, y: number) => {
    g = placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
  }
  put('A-Marine', 12, 20)
  put('B-Zealot', 12, 10)
  put('B-Sentry', 14, 8)
  put('B-High Templar', 6, 6)
  put('B-Stalker', 18, 6)
  return { ...g, phase: 'movement', turn: 'B' }
}
const opt = (g: Game, uid: string, id: string) => activeOptions(g, uid).find((o) => o.ability.id === id)

describe('프로토스 능력', () => {
  it('수호 방패: 4″ 안 아군을 노리는 원거리 공격 주사위 1개 적게', () => {
    let g = game()
    const w = getUnit(g, 'A-Marine').card.abilities.find((a) => a.kind === 'weapon' && a.stat.rng !== 'E')!
    const before = rollAttack(g, 'A-Marine', 'B-Zealot', w as never, 'ranged', () => 0.5).hitDice.length
    const o = opt(g, 'B-Sentry', 'Guardian Shield')
    expect(o).toBeTruthy()
    g = applyActive(g, o!)
    const after = rollAttack(g, 'A-Marine', 'B-Zealot', w as never, 'ranged', () => 0.5).hitDice.length
    expect(after).toBe(before - 1)
  })

  it('아이어를 위하여: 충격 주사위 모형마다 +1', () => {
    let g = game()
    g = placeUnit(g, 'B-Zealot', formation(getUnit(g, 'B-Zealot'), 12, 18.6, g.config.board))
    const imp = { name: { ko: 'x', en: 'x' }, x: 1, y: 4 }
    const r = rollImpact(g, 'B-Zealot', 'A-Marine', imp, () => 0.5)
    expect(r.perModel).toBe(2)
  })

  it('역장: 크기 2 이하는 지나가지 못한다', () => {
    let g = game()
    const o = opt(g, 'B-Sentry', 'Force Field')
    expect(o).toBeTruthy()
    g = applyActive(g, o!)
    const ff = g.tokens!.find((t) => t.kind === 'forceField')!
    // 마린을 역장 너머로 옮긴다
    const m = getUnit(g, 'A-Marine')
    const dy = ff.y - m.models[0].y
    const dx = ff.x - m.models[0].x
    const dest = formation(m, ff.x + dx * 0.3, ff.y + dy * 0.3, g.config.board)
    const chk = checkMove(g, m, dest)
    if (Math.hypot(dx, dy) < 6) expect(chk.ok).toBe(false)
  })

  it('사이오닉 폭풍: 이동 단계가 끝나면 덮인 유닛에 비살상 피해', () => {
    let g = game()
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 6, 14, g.config.board))
    const o = activeOptions(g, 'B-High Templar').find((x) => x.ability.id === 'Psionic Storm')
    expect(o).toBeTruthy()
    g = applyActive(g, o!)
    expect(g.tokens!.some((t) => t.kind === 'psionicStorm')).toBe(true)
    g = advance({ ...g, passed: ['A', 'B'] })
    expect(g.phase).toBe('assault')
    expect(g.log.some((l) => /Psionic Storm/.test(l.en))).toBe(true)
  })

  it('집행자의 의지: 표지가 붙은 적이 공세 단계에 활성화를 마치면 아군 둘을 잇달아', () => {
    let g: Game = { ...game(), phase: 'assault', turn: 'A', passed: [] }
    g = updateUnit(g, 'A-Marine', { flags: ['Executor:B'] })
    g = finishActivation(g, 'A-Marine')
    expect(g.turn).toBe('B')
    expect(g.bonusTurn).toBe('B')
    expect(getUnit(g, 'A-Marine').flags ?? []).not.toContain('Executor:B')
    g = finishActivation(g, 'B-Zealot')
    expect(g.turn).toBe('B')
    g = finishActivation(g, 'B-Sentry')
    expect(g.turn).toBe('A')
  })
})
