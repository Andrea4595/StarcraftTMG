import { afterEach, describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { hydralisk } from '../data/zerg/units/hydralisk'
import { MISSION_CARDS } from '../data/scenario'
import { aiOptions, exposure, getUnit, newGame, type Game } from '.'
import { setAiParams } from './aiParams'

/**
 * 사람이 이긴 판 분석 (2026-12-25): AI 전열 유닛이 공세 단계에 아직 쏘지 않은 적 사거리 안으로 질주했다가 먼저 맞았다.
 * 장면: 1라운드 공세 단계, 히드라리스크(전열형)가 아직 활성화하지 않은 해병 두 부대 앞. 마커는 멀리 뒤쪽.
 */
const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const place = (g: Game, uid: string, x: number, y: number): Game => ({ ...g, units: g.units.map((u) => (u.uid === uid ? { ...u, onField: true, models: u.models.map((m, i) => ({ ...m, x: x + i * 1.1, y })) } : u)) })
function scene(marinesActed: boolean): Game {
  let g = newGame(
    { board: { w: 54, h: 36 }, markers: [{ n: 1, x: 50, y: 34 }], mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } },
    [{ side: 'A', card: marine, models: 6 }, { side: 'A', card: marine, models: 6 }, { side: 'B', card: hydralisk, models: 2 }],
  )
  g = place(g, 'A-Marine', 22, 6)
  g = place(g, 'A-Marine-2', 28, 6)
  g = place(g, 'B-Hydralisk', 26, 22)
  g = { ...g, units: g.units.map((u) => (u.side === 'A' ? { ...u, activated: marinesActed } : u)) }
  return { ...g, phase: 'assault', turn: 'B', round: 1 }
}
/** 가중치가 가장 큰 이동 후보의 노출 (아직 쏠 수 있는 해병에게 받을 기대 손실) */
function topMoveRisk(g: Game): number {
  const moves = aiOptions(g, 'B').filter((o) => o.plan.kind === 'move')
  const top = moves.reduce((a, b) => (b.weight > a.weight ? b : a))
  if (top.plan.kind !== 'move') throw new Error()
  return exposure(g, getUnit(g, 'B-Hydralisk'), top.plan.models, false, false, true)
}

describe('공세 단계 질주 위험 (dashRisk)', () => {
  afterEach(() => setAiParams({}))

  it('아직 쏘지 않은 적 앞에서는 덜 노출되는 자리로 질주한다', () => {
    setAiParams({ B: { dashRisk: 0 } })
    const off = topMoveRisk(scene(false))
    setAiParams({ B: { dashRisk: 1 } })
    const on = topMoveRisk(scene(false))
    expect(off).toBeGreaterThan(0)
    expect(on).toBeLessThan(off)
  })

  it('적이 이미 활성화했으면 감점이 없다 (같은 자리)', () => {
    setAiParams({ B: { dashRisk: 0 } })
    const g = scene(true)
    const pick = (x: Game) => JSON.stringify(aiOptions(x, 'B').filter((o) => o.plan.kind === 'move').map((o) => [o.weight.toFixed(3)]))
    const off = pick(g)
    setAiParams({ B: { dashRisk: 1 } })
    expect(pick(g)).toBe(off)
  })
})
