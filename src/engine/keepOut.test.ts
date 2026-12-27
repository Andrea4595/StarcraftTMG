import { describe, expect, it } from 'vitest'
import { zealot } from '../data/protoss/units/zealot'
import { marine } from '../data/terran/units/marine'
import { MISSION_CARDS } from '../data/scenario'
import { deploymentPresets } from '../simulator/SetupScreen'
import { baseDist, formation, getUnit, newGame, pickProblem, placeUnit, snapPick, type Game, type SummonPick } from '.'

/** 적 10″ 밖 표지·수정탑 자리 (사용자 제보 2026-12-27: 금지 구역 깊숙이 누르면 아무 데도 안 놓였다) */
function game(): Game {
  const fr = MISSION_CARDS.find((m) => m.id === 'frontlines')!
  const p = deploymentPresets('skirmish').find((d) => d.id === 'deploy:gauntlet')!
  let g = newGame({ board: p.board, markers: p.markers, zones: p.zones, mission: { id: 'frontlines', name: fr.name, side: fr.sides.skirmish }, players: { A: { name: 'P', race: 'Protoss' }, B: { name: 'T', race: 'Terran' } } }, [
    { side: 'A', card: zealot, models: 2 },
    { side: 'B', card: marine, models: 5 },
  ])
  g = placeUnit(g, 'B-Marine', formation(getUnit(g, 'B-Marine'), 18, 18, g.config.board))
  return g
}
const pick: SummonPick = { token: { r: 0.5, name: { ko: '표지', en: 'Indicator' } }, awayFrom: 10, apply: (g) => ({ ...g }) }

describe('적 X″ 밖에 놓기: 금지 구역 안을 누르면 가장 가까운 바깥으로', () => {
  it('해병 바로 옆을 눌러도 10″ 밖 자리로 당긴다', () => {
    const g = game()
    const at = snapPick(g, 'A', pick, { x: 19, y: 20 })
    expect(at).not.toBeNull()
    expect(pickProblem(g, 'A', pick, at!)).toBeNull()
    // 누른 쪽(아래)으로 나간다: 금지 구역 바로 바깥
    expect(at!.y).toBeGreaterThan(18)
    const m = getUnit(g, 'B-Marine')
    const near = Math.min(...m.models.map((n) => baseDist(n, m.base, { x: at!.x, y: at!.y, rot: 0 }, { a: 0.5, b: 0.5 })))
    expect(near).toBeGreaterThan(10)
    expect(near).toBeLessThan(10.6)
  })
  it('밖을 누르면 그 자리 그대로', () => {
    const g = game()
    expect(snapPick(g, 'A', pick, { x: 3, y: 3 })).toEqual({ x: 3, y: 3 })
  })
})
