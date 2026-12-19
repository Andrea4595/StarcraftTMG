import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { roach } from '../data/zerg/units/roach'
import { MISSION_CARDS } from '../data/scenario'
import { aiOptions, getUnit, newGame, partnerNeed, prefersRanged, type Game } from '.'
import { alarak } from '../data/protoss/units/alarak'

const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const place = (g: Game, uid: string, x: number, y: number): Game => ({ ...g, units: g.units.map((u) => (u.uid === uid ? { ...u, onField: true, models: u.models.map((m, i) => ({ ...m, x: x + i * 1.1, y })) } : u)) })
function setup(): Game {
  let g = newGame(
    { board: { w: 54, h: 36 }, markers: [{ n: 5, x: 50, y: 34 }], mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } },
    [{ side: 'A', card: marine, models: 5 }, { side: 'B', card: zergling, models: 6 }, { side: 'B', card: roach, models: 2 }],
  )
  g = place(g, 'A-Marine', 10, 10)
  g = place(g, 'B-Zergling', 6, 16)
  g = place(g, 'B-Roach', 14, 16)
  return { ...g, phase: 'assault', turn: 'A' }
}

describe('AI 운용', () => {
  it('해병은 원거리형, 저글링은 근접형', () => {
    const g = setup()
    expect(prefersRanged(getUnit(g, 'A-Marine'))).toBe(true)
    expect(prefersRanged(getUnit(g, 'B-Zergling'))).toBe(false)
  })

  it('해병은 사격할 수 있으면 돌격 가중치가 아주 낮고, 경장갑(저글링)을 먼저 쏜다', () => {
    const g = setup()
    const opts = aiOptions(g, 'A')
    const w = (pred: (o: (typeof opts)[number]) => boolean) => opts.filter(pred).reduce((n, o) => n + o.weight, 0)
    const shootLing = w((o) => o.plan.kind === 'shoot' && o.plan.target === 'B-Zergling')
    const shootRoach = w((o) => o.plan.kind === 'shoot' && o.plan.target === 'B-Roach')
    const charge = w((o) => o.plan.kind === 'charge')
    expect(shootLing).toBeGreaterThan(shootRoach * 3)
    expect(charge).toBeLessThan((shootLing + shootRoach) * 0.1)
  })
})

describe('대형 배치', () => {
  it('이동할 때 맨 앞 모형을 대표로 속도만큼 보내고, 나머지는 진출 방향 끝에 둔다', () => {
    let g = newGame(
      { board: { w: 54, h: 36 }, markers: [{ n: 5, x: 27, y: 4 }], mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } },
      [{ side: 'A', card: marine, models: 6 }, { side: 'B', card: zergling, models: 6 }],
    )
    g = place(g, 'A-Marine', 22, 32)
    g = place(g, 'B-Zergling', 5, 3)
    g = { ...g, phase: 'movement', turn: 'A' }
    const before = Math.min(...getUnit(g, 'A-Marine').models.map((m) => m.y))
    const moves = aiOptions(g, 'A').filter((o) => o.plan.kind === 'move')
    const best = Math.max(...moves.map((o) => (o.plan.kind === 'move' ? before - Math.min(...o.plan.models.map((m) => m.y)) : 0)))
    // 속도 4″ + 대형 거리 일부만큼 더 나아간다
    expect(best).toBeGreaterThan(5.5)
    const mv = moves.find((o) => o.plan.kind === 'move' && before - Math.min(...o.plan.models.map((m) => m.y)) === best)!
    if (mv.plan.kind !== 'move') throw new Error()
    // 대표 모형(첫 모형)은 속도 이하로
    const lead = mv.plan.models[0]
    const from = getUnit(g, 'A-Marine').models.find((m) => m.id === lead.id)!
    expect(Math.hypot(lead.x - from.x, lead.y - from.y)).toBeLessThanOrEqual(4 + 1e-6)
  })
})

describe('아군 대상 능력', () => {
  it('알라라크는 8″ 안 다른 아군 생체 유닛이 있어야 능력을 쓴다 (곁에 머물 이유)', () => {
    const u = { card: alarak } as Parameters<typeof partnerNeed>[0]
    expect(partnerNeed(u)).toEqual({ tag: 'Biological', range: 8 })
    expect(partnerNeed({ card: marine } as Parameters<typeof partnerNeed>[0])).toBeNull()
  })
})
