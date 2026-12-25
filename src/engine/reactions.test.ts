import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { medic } from '../data/terran/units/medic'
import { marauder } from '../data/terran/units/marauder'
import { zergling } from '../data/zerg/units/zergling'
import { roach } from '../data/zerg/units/roach'
import { engineeringBay } from '../data/terran/tactical/engineeringBay'
import { academy } from '../data/terran/tactical/academy'
import { raynorsRaiders } from '../data/terran/tactical/raynorsRaiders'
import { MISSION_CARDS } from '../data/scenario'
import type { WeaponProfile } from '../types'
import {
  chooseCards,
  hasPayChoice,
  formation,
  getUnit,
  newGame,
  nextRound,
  placeUnit,
  reactionOptions,
  rerollWith,
  rollAttack,
  speedOf,
  applyReaction,
  mergeMods,
  aiReaction,
  type Game,
  type GameConfig,
} from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 24, h: 16 },
  markers: [{ n: 5, x: 12, y: 8 }],
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
}

const gun = (keyword: { name: string; suffix?: string }[] = []): WeaponProfile => ({
  kind: 'weapon',
  id: 'g',
  name: { en: 'G', ko: '총' },
  phase: 'Assault',
  stat: { rng: 12, tgt: 'Ground', roa: 3, hit: '3+', surge: [], sDie: '-', dmg: 1, keyword },
})

function game(): Game {
  let g = newGame(
    config,
    [
      { side: 'A', card: marine, models: 4 },
      { side: 'A', card: medic, models: 2 },
      { side: 'A', card: marauder, models: 2 },
      { side: 'B', card: zergling, models: 6 },
      { side: 'B', card: roach, models: 2 },
    ],
    { A: [raynorsRaiders, engineeringBay, academy] },
  )
  const put = (uid: string, x: number, y: number) => {
    g = placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
  }
  put('A-Marine', 8, 12)
  put('A-Medic', 8, 14)
  put('A-Marauder', 14, 12)
  put('B-Roach', 8, 4)
  put('B-Zergling', 14, 6)
  return { ...g, phase: 'assault', turn: 'B' }
}

describe('반응형 능력 (10.4)', () => {
  it('방어 굴림 직전: 보병 방어구(강인함 1)는 같은 주사위로 다시 계산해 실패 1개를 막는다', () => {
    const g = game()
    const roll = rollAttack(g, 'B-Roach', 'A-Marine', gun(), 'ranged', () => 0.05) // 모두 1: 명중 0
    expect(roll.hits).toBe(0)
    const roll2 = rollAttack(g, 'B-Roach', 'A-Marine', gun(), 'ranged', (() => { const f = [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05]; let i = 0; return () => f[i++ % f.length] })())
    expect(roll2.hits).toBe(6)
    expect(roll2.damageDice).toBe(6)
    const opts = reactionOptions(g, 'A', { kind: 'beforeArmour', roll: roll2 })
    const armor = opts.find((o) => o.ability.id === 'Infantry Armor')!
    expect(armor).toBeTruthy()
    const g2 = applyReaction(g, armor)
    expect(g2.cards!.A.find((c) => c.card.id === engineeringBay.id)!.ready).toBe(false)
    const again = rerollWith(g2, roll2, mergeMods(roll2.mods, armor.effect.mods))
    expect(again.hitDice).toEqual(roll2.hitDice)
    expect(again.defDice).toEqual(roll2.defDice)
    expect(again.toughIdx).toEqual([0])
    expect(again.damageDice).toBe(5)
    // 활성화마다 한 번: 같은 활성화에는 더 반응할 수 없다
    expect(reactionOptions(g2, 'A', { kind: 'damage', roll: again })).toEqual([])
  })
  it('사관학교 고급 훈련 과정: 의무관(지원) 생명 유지도 비용 -1, 사관학교는 소모하지 않는다 (커뮤니티 제보 2026-12-25)', () => {
    const g = game()
    const f = [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05]
    let i = 0
    const roll = rollAttack(g, 'B-Roach', 'A-Marine', gun(), 'ranged', () => f[i++ % f.length])
    const life = reactionOptions(g, 'A', { kind: 'damage', roll }).find((o) => o.ability.id === 'Life Support')!
    expect(life.cost).toBe(0)
    const g2 = applyReaction(g, life)
    expect(g2.cards!.A.every((c) => c.ready)).toBe(true)
    expect(g2.onceUsed).toContain(`A:Advanced Training:${g.round}`)
  })
  it('피해를 받을 때: 생명 유지는 4″ 안 의무관 모형 수만큼 최종 피해를 줄이고 CP 카드를 소모한다', () => {
    // 고급 훈련 과정은 이번 라운드에 이미 썼다
    const g0 = game()
    const g = { ...g0, onceUsed: [...(g0.onceUsed ?? []), `A:Advanced Training:${g0.round}`] }
    const f = [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05]
    let i = 0
    const roll = rollAttack(g, 'B-Roach', 'A-Marine', gun(), 'ranged', () => f[i++ % f.length])
    const life = reactionOptions(g, 'A', { kind: 'damage', roll }).find((o) => o.ability.id === 'Life Support')!
    expect(life.effect.mods?.reduce).toBe(2)
    const g2 = applyReaction(g, life)
    expect(g2.cards!.A.filter((c) => !c.ready)).toHaveLength(1)
    const again = rerollWith(g2, roll, mergeMods(roll.mods, life.effect.mods))
    expect(again.reduced).toBe(2)
    expect(again.totalDamage).toBe(roll.totalDamage - 2)
    // 이름별 라운드당 한 번, 정리 단계에 초기화
    expect(getUnit(g2, 'A-Medic').reactionsUsed).toEqual(['Life Support'])
    const next = nextRound({ ...g2, phase: 'vp', vp: { A: 1, B: 0 } }, () => 0.5).game
    expect(getUnit(next, 'A-Medic').reactionsUsed).toBeUndefined()
    expect(next.cards!.A.every((c) => c.ready)).toBe(true)
  })
  it('반응 불가 무기에는 공격받는 쪽이 반응할 수 없다', () => {
    const g = game()
    const roll = rollAttack(g, 'B-Roach', 'A-Marine', gun([{ name: 'INSTANT' }]), 'ranged', () => 0.9)
    expect(reactionOptions(g, 'A', { kind: 'damage', roll })).toEqual([])
  })
  it('비용은 남는 자원이 가장 적게 카드를 골라 낸다', () => {
    const g = game()
    const pick = chooseCards(g, 'A', 1)!
    expect(pick.reduce((n, c) => n + c.card.resource, 0)).toBeGreaterThanOrEqual(1)
    expect(chooseCards(g, 'A', 99)).toBeNull()
  })
  it('낼 카드가 딱 한 장 남아도 사람에게 어느 카드를 소모할지 묻는다', () => {
    const g = game()
    const ready = g.cards!.A.filter((c) => c.ready && c.card.resource > 0)
    // 마지막 한 장만 준비 상태로 남긴다
    const last = { ...g, cards: { ...g.cards!, A: g.cards!.A.map((c) => (c.key === ready[0].key ? c : { ...c, ready: false })) } }
    expect(chooseCards(last, 'A', 1)).toHaveLength(1)
    expect(hasPayChoice(last, 'A', 1)).toBe(true)
    expect(hasPayChoice(last, 'A', 0)).toBe(false)
    expect(hasPayChoice(last, 'A', 99)).toBe(false)
  })
  it('돌격 선언: 진탕탄은 돌격하는 적에 속도(2) 약화', () => {
    const g = game()
    const opts = reactionOptions(g, 'A', { kind: 'chargeDeclared', unit: 'B-Zergling', target: 'A-Marauder' })
    const shells = opts.find((o) => o.ability.id === 'Concussive Shells')!
    const before = speedOf(getUnit(g, 'B-Zergling'))
    const g2 = applyReaction(g, shells)
    expect(speedOf(getUnit(g2, 'B-Zergling'))).toBe(before - 2)
  })
  it('자동 상대는 이득이 없는 반응을 고르지 않는다', () => {
    const g = game()
    const opts = reactionOptions(g, 'A', { kind: 'chargeDeclared', unit: 'B-Zergling', target: 'A-Marauder' }).map((o) => ({ ...o, weight: 0 }))
    expect(aiReaction(opts, () => 0)).toBeNull()
  })
})
