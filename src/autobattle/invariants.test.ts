import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { eligibleUnits, finishActivation, getUnit, newGame, type Game } from '../engine'
import { invariantChecker } from './invariants'

const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const place = (g: Game, uid: string, x: number, y: number, gap = 1.4): Game => ({ ...g, units: g.units.map((u) => (u.uid === uid ? { ...u, onField: true, models: u.models.map((m, i) => ({ ...m, x: x + i * gap, y })) } : u)) })
const make = () => {
  const g = newGame(
    { board: { w: 54, h: 36 }, markers: [{ n: 5, x: 27, y: 18 }], mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } },
    [{ side: 'A', card: marine, models: 3 }, { side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 6 }],
  )
  return { ...place(place(place(g, 'A-Marine', 10, 10), 'A-Marine-2', 10, 20), 'B-Zergling', 30, 16, 1.6), phase: 'assault' } as Game
}

describe('불변식 검사기', () => {
  it('정상 배치는 위반 없음', () => {
    expect(invariantChecker()(make())).toEqual([])
  })
  it('베이스 겹침과 판 밖을 찾는다', () => {
    const g = place(place(make(), 'A-Marine', 10, 10, 0.2), 'A-Marine-2', -0.2, 20)
    const kinds = invariantChecker()(g).map((v) => v.kind)
    expect(kinds).toContain('overlap')
    expect(kinds).toContain('offBoard')
  })
  it('움직인 뒤 대형이 깨지면 찾고, 같은 위반은 한 번만 센다', () => {
    const chk = invariantChecker()
    const g = make()
    chk(g)
    const moved = place(g, 'A-Marine', 10, 10, 5)
    expect(chk(moved).map((v) => v.kind)).toEqual(['coherency'])
    expect(chk(moved)).toEqual([])
  })
  it('활성화 마커를 치운 뒤 다시 활성화하는 것은 위반이 아니다 (명령)', () => {
    const chk = invariantChecker()
    let g = make()
    chk(g)
    g = finishActivation(g, 'A-Marine')
    chk(g)
    const again = { ...g, units: g.units.map((u) => (u.uid === 'A-Marine' ? { ...u, activated: false } : u)) }
    chk(again)
    expect(chk(finishActivation(again, 'A-Marine'))).toEqual([])
  })
})

describe('카사르 디 템플라리: 곧바로 한 번 더 행동', () => {
  it('forcedNext 유닛만 활성화할 수 있고, 마치면 비살상 피해를 입고 풀린다', () => {
    let g = make()
    g = finishActivation(g, 'A-Marine')
    g = { ...g, units: g.units.map((u) => (u.uid === 'A-Marine' ? { ...u, activated: false } : u)), forcedNext: { uid: 'A-Marine', nonLethal: 1 }, turn: 'A' }
    expect(eligibleUnits(g, 'A').map((u) => u.uid)).toEqual(['A-Marine'])
    const before = getUnit(g, 'A-Marine').damage
    g = finishActivation(g, 'A-Marine')
    expect(g.forcedNext).toBeUndefined()
    expect(getUnit(g, 'A-Marine').damage).toBe(before + 1)
    expect(eligibleUnits(g, 'A').map((u) => u.uid)).toEqual(['A-Marine-2'])
  })
})
