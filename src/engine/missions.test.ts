import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { taldarimPylon } from '../data/protoss/units/taldarimPylon'
import { MISSION_CARDS } from '../data/scenario'
import { afterMissionScore, currentSupply, placeDroppedRelic, relicDropProblem, snapRelicDrop, relicPickups, getUnit, markerLive, missionActions, missionRoundStart, missionScore, newGame, quarterTally, relicUpkeep, type Game, type GameConfig } from '.'

const markers = [[1, 18, 6], [2, 36, 6], [3, 36, 30], [4, 18, 30], [5, 27, 18]].map(([n, x, y]) => ({ n, x, y }))
function make(id: string): Game {
  const card = MISSION_CARDS.find((m) => m.id === id)!
  const config: GameConfig = {
    board: { w: 54, h: 36 },
    markers,
    mission: { id, name: card.name, side: card.sides.standard },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
  }
  return newGame(config, [{ side: 'A', card: marine, models: 5 }, { side: 'B', card: zergling, models: 6 }])
}
/** 유닛을 (x, y)부터 가로로 늘어놓는다 */
function place(g: Game, uid: string, x: number, y: number): Game {
  return { ...g, units: g.units.map((u) => (u.uid === uid ? { ...u, onField: true, models: u.models.map((m, i) => ({ ...m, x: x + i * 1.1, y })) } : u)) }
}

const getUnitSupply = (g: Game, uid: string) => currentSupply(getUnit(g, uid))

describe('임무 규칙', () => {
  it('보급품 투하: 라운드 시작에 마커를 활성화하고, 점령하면 활성화 라운드만큼 득점 후 제거', () => {
    let g = make('supply-drop')
    expect(markerLive(g, 1)).toBe(false)
    g = missionRoundStart({ ...g, round: 1 }, () => 0)
    expect(g.mission?.activated).toEqual({ 1: 1 })
    expect(markerLive(g, 1)).toBe(true)
    g = { ...place(g, 'A-Marine', 17, 7), markerControl: { 1: 'A' } }
    expect(missionScore(g, 'A')!.reduce((n, l) => n + l.vp, 0)).toBe(1)
    g = afterMissionScore(g)
    expect(g.config.markers.some((m) => m.n === 1)).toBe(false)
    // 마커가 빠져도 표준 교전은 2–4라운드에 계속 활성화
    g = missionRoundStart({ ...g, round: 2 }, () => 0)
    expect(g.mission?.activated?.[2]).toBe(2)
  })

  it('하늘에서 내리는 불: 파괴 공작으로 중립 마커 수준을 올리면 그만큼 득점', () => {
    let g = make('fire-from-the-sky')
    g = { ...place(g, 'A-Marine', 26, 19), markerControl: { 5: 'A' }, phase: 'assault', round: 2 }
    const up = missionActions(g, getUnit(g, 'A-Marine')).find((a) => a.id === 'sab+:5')!
    g = up.apply(g)
    expect(g.mission?.sabotage?.[5]).toBe(2)
    expect(missionScore(g, 'A')!.find((l) => l.ko.includes('마커 5'))!.vp).toBe(2)
  })

  it('자원 채취: 수확 행동은 그 라운드 승점 1', () => {
    let g = make('gather-resources')
    g = { ...place(g, 'A-Marine', 26, 19), markerControl: { 5: 'A' }, phase: 'assault', round: 1 }
    const h = missionActions(g, getUnit(g, 'A-Marine')).find((a) => a.id === 'harvest:5')!
    g = h.apply(g)
    expect(missionScore(g, 'A')!.reduce((n, l) => n + l.vp, 0)).toBe(1)
    expect(afterMissionScore(g).mission?.bonus).toBeUndefined()
  })

  it('분할 정복: 4분면마다 인구수가 많으면 1점', () => {
    let g = make('divide-and-conquer')
    g = place(g, 'A-Marine', 3, 3)
    g = place(g, 'B-Zergling', 40, 30)
    const a = missionScore(g, 'A')!
    expect(a).toHaveLength(1)
    expect(a[0].vp).toBe(1)
  })

  it('분할 정복: 마커를 점령한 유닛은 +1, 선에 걸친 유닛은 어느 4분면에도 안 센다', () => {
    let g = make('divide-and-conquer')
    // 마커 1 (18, 6) 곁 해병 5기 = 인구수 + 1, 저글링은 같은 4분면 아래쪽
    g = { ...place(g, 'A-Marine', 15, 7), markerControl: { 1: 'A' } }
    g = place(g, 'B-Zergling', 4, 14)
    const q = quarterTally(g)[0]
    const marine = getUnitSupply(g, 'A-Marine')
    expect(q.total.A).toBe(marine + 1)
    expect(q.units.find((u) => u.unit.uid === 'A-Marine')?.marker).toBe(1)
    // 마커를 상대가 점령하고 있으면 +1은 없다
    expect(quarterTally({ ...g, markerControl: { 1: 'B' } })[0].total.A).toBe(marine)
    // 가운데 세로선(27)에 걸치면 어느 쪽에도 안 센다
    g = place(g, 'A-Marine', 25, 10)
    expect(quarterTally(g).reduce((n, x) => n + x.total.A, 0)).toBe(0)
  })

  it('유물 사냥: 상대 색 마커를 집어 들고 따라 옮기다가 유닛이 사라지면 떨어뜨림', () => {
    let g = make('relic-hunt')
    // 마커 1은 적색(B) 마커라 청색(A)에게는 상대 색
    g = { ...place(g, 'A-Marine', 17, 7), markerControl: { 1: 'A' }, round: 2 }
    g = afterMissionScore(g)
    expect(g.mission?.carried?.[1]?.uid).toBe('A-Marine')
    expect(markerLive(g, 1)).toBe(false)
    g = relicUpkeep(place(g, 'A-Marine', 10, 10))
    expect(g.config.markers.find((m) => m.n === 1)).toMatchObject({ x: 10, y: 10 })
    g = relicUpkeep({ ...g, units: g.units.map((u) => (u.uid === 'A-Marine' ? { ...u, models: [] } : u)) })
    expect(g.mission?.carried?.[1]).toBeUndefined()
  })

  it('유물 사냥: 5라운드 끝에 든 유닛이 영향권에 완전히 들어가야 득점, 떨어진 마커는 막힌 지형 밖', () => {
    let g = make('relic-hunt')
    g = { ...place(g, 'A-Marine', 17, 7), markerControl: { 1: 'A' }, round: 2 }
    g = afterMissionScore(g)
    // A 영향권 = 아래쪽 6″ 띠 (y ≥ 30). 중심만 안이고 베이스가 걸친 자리 → 득점 없음
    const half = place({ ...g, round: 5 }, 'A-Marine', 10, 30.2)
    expect(missionScore(half, 'A')!.some((l) => l.vp === 4)).toBe(false)
    const whole = place({ ...g, round: 5 }, 'A-Marine', 10, 32)
    expect(missionScore(whole, 'A')!.some((l) => l.vp === 4)).toBe(true)
    // 모형 바로 위(상대 쪽)에 건물이 있으면 그 안에 놓지 않는다
    const wall = { id: 'w', kind: 'building' as const, size: 3, poly: [{ x: 8, y: 17 }, { x: 14, y: 17 }, { x: 14, y: 19.9 }, { x: 8, y: 19.9 }] }
    let d = place(g, 'A-Marine', 10, 20)
    d = { ...d, config: { ...d.config, terrain: [wall] } }
    d = relicUpkeep({ ...d, units: d.units.map((u) => (u.uid === 'A-Marine' ? { ...u, onField: false } : u)) })
    const mk = d.config.markers.find((m) => m.n === 1)!
    expect(Math.hypot(mk.x - 10, mk.y - 20)).toBeLessThanOrEqual(2)
    expect(mk.y >= 19.9 || mk.x < 8 || mk.x > 14).toBe(true)
  })

  it('유물 사냥: 구조물(탈다림 수정탑)은 유물을 들 수 없다', () => {
    const card = MISSION_CARDS.find((m) => m.id === 'relic-hunt')!
    let g = newGame({ ...make('relic-hunt').config, mission: { id: 'relic-hunt', name: card.name, side: card.sides.standard } }, [{ side: 'A', card: taldarimPylon, models: 1 }, { side: 'A', card: marine, models: 5 }, { side: 'B', card: zergling, models: 6 }])
    const pylon = g.units.find((u) => u.card.id === taldarimPylon.id)!.uid
    g = { ...place(place(g, pylon, 18, 8), 'A-Marine', 17, 6), markerControl: { 1: 'A' }, round: 2 }
    expect(relicPickups(g)[0].units.map((u) => u.uid)).toEqual(['A-Marine'])
    g = { ...g, units: g.units.map((u) => (u.uid === 'A-Marine' ? { ...u, onField: false } : u)) }
    expect(relicPickups(g)).toEqual([])
    expect(afterMissionScore(g, { 1: pylon }).mission?.carried?.[1]).toBeUndefined()
  })

  it('유물 사냥: 집을 유닛을 고르거나 안 들 수 있고, 떨어진 마커는 상대가 2″ 안에 옮긴다', () => {
    let g = make('relic-hunt')
    g = { ...place(g, 'A-Marine', 17, 7), markerControl: { 1: 'A' }, round: 2 }
    expect(relicPickups(g).map((p) => p.n)).toEqual([1])
    expect(afterMissionScore(g, { 1: null }).mission?.carried?.[1]).toBeUndefined()
    g = afterMissionScore(g, { 1: 'A-Marine' })
    expect(g.mission?.carried?.[1]?.uid).toBe('A-Marine')
    g = relicUpkeep(place(g, 'A-Marine', 10, 20))
    g = relicUpkeep({ ...g, units: g.units.map((u) => (u.uid === 'A-Marine' ? { ...u, onField: false } : u)) })
    const d = g.mission!.dropped![0]
    expect(d).toMatchObject({ n: 1, by: 'B' })
    expect(relicDropProblem(g, d, { x: 10, y: 25 })).not.toBeNull()
    expect(relicDropProblem(g, d, { x: 11, y: 21 })).toBeNull()
    // 2″ 밖을 가리키면 유닛 쪽 2″ 끝으로 당겨진다
    expect(snapRelicDrop(g, d, { x: 11, y: 21 })).toEqual({ x: 11, y: 21 })
    const snap = snapRelicDrop(g, d, { x: 10, y: 30 })!
    expect(relicDropProblem(g, d, snap)).toBeNull()
    expect(snap.x).toBeCloseTo(d.near.x)
    expect(snap.y).toBeGreaterThan(d.near.y)
    g = placeDroppedRelic(g, 1, { x: 11, y: 21 })
    expect(g.config.markers.find((m) => m.n === 1)).toMatchObject({ x: 11, y: 21 })
    expect(g.mission?.dropped).toBeUndefined()
  })
})
