import { describe, expect, it } from 'vitest'
import { zealot } from '../data/protoss/units/zealot'
import { marine } from '../data/terran/units/marine'
import { warpGate } from '../data/protoss/tactical/warpGate'
import { MISSION_CARDS } from '../data/scenario'
import { deploymentPresets } from '../simulator/SetupScreen'
import { checkDeploy, deployRoutes, flankEdges, formation, freeEdges, getUnit, newGame, placeUnit, type Game } from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!

/** 전장 카드로 판을 차리고 프로토스(A)가 차원 관문을 든다. 테란 해병은 판 한가운데 */
function onCard(id: string, scale: 'skirmish' | 'standard'): Game {
  const p = deploymentPresets(scale).find((d) => d.id === `deploy:${id}`)!
  let g = newGame(
    { board: p.board, markers: p.markers, zones: p.zones, mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides[scale] }, players: { A: { name: 'P', race: 'Protoss' }, B: { name: 'T', race: 'Terran' } } },
    [
      { side: 'A', card: zealot, models: 2 },
      { side: 'B', card: marine, models: 5 },
    ],
    { A: [warpGate] },
  )
  g = placeUnit(g, 'B-Marine', formation(getUnit(g, 'B-Marine'), p.board.w / 2, p.board.h / 2, g.config.board))
  return { ...g, phase: 'movement', turn: 'A' }
}
const flankRoutes = (g: Game) => deployRoutes(g, getUnit(g, 'A-Zealot')).filter((r) => r.kind === 'flank')

describe('차원 관문 등: 어느 플레이어의 진입 경계도 아닌 판 가장자리 (커뮤니티 제보 2026-12-27)', () => {
  it('좌우가 진입 경계인 돌파구: 위·아래 경계로만 전개', () => {
    const g = onCard('breakthrough', 'standard')
    expect(flankEdges(g).sort()).toEqual(['B', 'T'])
    expect(flankRoutes(g).map((r) => r.kind === 'flank' && r.edge).sort()).toEqual(['B', 'T'])
    const u = getUnit(g, 'A-Zealot')
    const top = flankRoutes(g).find((r) => r.kind === 'flank' && r.edge === 'T')!
    expect(checkDeploy(g, u, formation(u, 27, 2, g.config.board), top).ok).toBe(true)
  })
  it('위아래가 진입 경계인 버려진 야영지: 좌우 경계로만', () => {
    const g = onCard('gauntlet', 'skirmish')
    expect(flankEdges(g).sort()).toEqual(['L', 'R'])
  })
  it('변 일부만 진입 경계면 나머지 조각에서만 들어온다 (아크로폴리스 위쪽 변: 0~18″ 적색, 36~54″ 청색 진입 경계)', () => {
    const g = onCard('acropolis', 'standard')
    expect(freeEdges(g, 'T').map((s) => [s.a.x, s.b.x])).toEqual([[18, 36]])
    const u = getUnit(g, 'A-Zealot')
    const top = flankRoutes(g).find((r) => r.kind === 'flank' && r.edge === 'T')!
    expect(checkDeploy(g, u, formation(u, 27, 2, g.config.board), top).ok).toBe(true)
    expect(checkDeploy(g, u, formation(u, 45, 2, g.config.board), top).ok).toBe(false)
    expect(checkDeploy(g, u, formation(u, 5, 2, g.config.board), top).ok).toBe(false)
  })
})
