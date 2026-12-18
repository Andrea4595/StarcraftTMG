/**
 * 규칙서 절차표: 3~8장 절차 중 다른 테스트 이름에 절 번호가 없던 것을 절 번호로 하나씩 확인한다.
 * scripts/rules-procedure.ts가 테스트 이름의 절 번호를 세어 절차표를 만든다.
 */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { raven } from '../data/terran/units/raven'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { addMod } from './abilities'
import { rollAttack } from './attack'
import { advance, checkDeploy, checkMove, disengagePenaltyApplies, finishActivation, getUnit, newGame, nextRound, pass, placeUnit, rollOff, startFirstRound } from './game'
import { siegeTank } from '../data/terran/units/siegeTank'
import { adept } from '../data/protoss/units/adept'
import { pathClear } from './terrain'
import { engagedWith, formation } from './geometry'
import { seeded } from './rng'
import { modelSees, type Terrain } from './terrain'
import { sizeOf } from './abilities'
import type { Game, GameConfig } from './types'
import type { UnitSetup } from './game'
import type { WeaponProfile } from '../types'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const rifle = marine.abilities.find((a) => a.kind === 'weapon' && a.id === 'C-14 Rifle') as WeaponProfile
const wall = (x0: number, y0: number, x1: number, y1: number, size: number): Terrain => ({ id: `w${x0}${y0}${size}`, kind: 'wall', size, poly: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] }) as Terrain

function setup(units: UnitSetup[], terrain: Terrain[] = []): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    terrain,
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: 'Terran' }, B: { name: 'B', race: 'Zerg' } },
  }
  return { ...newGame(config, units), phase: 'movement', turn: 'A', firstPlayer: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const onePair = (g: Game, a: string, ax: number, ay: number, b: string, bx: number, by: number) => {
  const ua = getUnit(g, a)
  const ub = getUnit(g, b)
  return placeUnit(placeUnit(g, a, [{ ...ua.models[0], x: ax, y: ay }]), b, [{ ...ub.models[0], x: bx, y: by }])
}

describe('3장 주사위', () => {
  it('3.2: 굴림 대결은 2D6 합, 같으면 다시 굴린다', () => {
    const seq = [0, 0, 0, 0, 0.99, 0.99, 0, 0]
    let i = 0
    const r = rollOff(() => seq[i++ % seq.length])
    expect(r.a).toBe(12)
    expect(r.b).toBe(2)
    expect(r.winner).toBe('A')
  })

  it('3.6: 수정치로 명중 수치가 2+보다 쉬워지지 않는다 (1은 늘 실패)', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }])
    g = { ...put(put(g, 'A-Marine', 15, 24), 'B-Zergling', 15, 16), phase: 'assault' }
    g = addMod(g, 'A-Marine', { stat: 'hit', x: 5, debuff: false, name: { ko: '시험', en: 'Test' } })
    const r = rollAttack(g, 'A-Marine', 'B-Zergling', rifle, 'ranged', () => 0)
    expect(r.hitTarget).toBe(2)
    expect(r.hits).toBe(0)
  })
})

describe('4장 측정과 이동', () => {
  it('4.6: 크기 3 이상은 3″ 넘는 틈, 크기 2 이하는 1″ 넘는 틈만 지나간다', () => {
    // 두 벽 사이 2″ 틈
    const ts = [wall(0, 14, 14, 15, 3), wall(16, 14, 30, 15, 3)]
    let g = setup([{ side: 'A', card: marine, models: 1 }, { side: 'A', card: siegeTank, models: 1 }], ts)
    g = put(put(g, 'A-Marine', 15, 20), 'A-Siege Tank', 8, 22)
    const from = { x: 15, y: 20 }
    const to = { x: 15, y: 9 }
    expect(pathClear(g, getUnit(g, 'A-Marine'), from, to)).toBe(true)
    expect(pathClear(g, getUnit(g, 'A-Siege Tank'), from, to)).toBe(false)
  })
})

describe('7장 전장', () => {
  it('7.1.4: 공중 모형에게는 완전 엄폐가 없다', () => {
    let g = setup([{ side: 'A', card: marine, models: 1 }, { side: 'B', card: raven, models: 1 }, { side: 'B', card: zergling, models: 1 }], [wall(10, 14, 20, 15, 3)])
    g = placeUnit(put(g, 'A-Marine', 15, 24), 'B-Raven', [{ ...getUnit(g, 'B-Raven').models[0], x: 15, y: 8 }])
    g = placeUnit(g, 'B-Zergling', [{ ...getUnit(g, 'B-Zergling').models[0], x: 12, y: 8 }])
    const a = getUnit(g, 'A-Marine')
    expect(modelSees(g, a, a.models[0], getUnit(g, 'B-Raven'), getUnit(g, 'B-Raven').models[0], sizeOf)).toBe(true)
    expect(modelSees(g, a, a.models[0], getUnit(g, 'B-Zergling'), getUnit(g, 'B-Zergling').models[0], sizeOf)).toBe(false)
  })

  it('7.2.1: 공중은 교전하지 않고, 크기 2 이상 지형을 사이에 두면 교전이 아니다 (크기 0~1은 교전)', () => {
    let g = setup([{ side: 'A', card: marine, models: 1 }, { side: 'B', card: zergling, models: 1 }, { side: 'B', card: raven, models: 1 }])
    g = onePair(g, 'A-Marine', 15, 15, 'B-Zergling', 15, 16.6)
    g = placeUnit(g, 'B-Raven', [{ ...getUnit(g, 'B-Raven').models[0], x: 13.2, y: 15 }])
    expect(engagedWith(g, getUnit(g, 'A-Marine')).map((u) => u.uid)).toEqual(['B-Zergling'])
    const high = { ...g, config: { ...g.config, terrain: [wall(13, 15.75, 17, 15.85, 2)] } }
    expect(engagedWith(high, getUnit(high, 'A-Marine'))).toHaveLength(0)
    const low = { ...g, config: { ...g.config, terrain: [wall(13, 15.75, 17, 15.85, 1)] } }
    expect(engagedWith(low, getUnit(low, 'A-Marine')).map((u) => u.uid)).toEqual(['B-Zergling'])
  })
})

describe('8장 게임 순서', () => {
  it('8.2.1: 먼저 패스한 쪽이 다음 단계 선공 마커를 가진다, 패스한 쪽은 더 활성화하지 않는다', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }])
    g = put(put(g, 'A-Marine', 15, 24), 'B-Zergling', 15, 6)
    g = advance(pass(g, 'B'), 'B')
    expect(g.turn).toBe('A')
    g = finishActivation(g, 'A-Marine')
    expect(g.turn).toBe('A')
    g = advance(pass(g, 'A'), 'A')
    expect(g.phase).toBe('assault')
    expect(g.firstPlayer).toBe('B')
    expect(g.turn).toBe('B')
  })

  it('8.2.2: 굴림 대결 승자가 1라운드 선공 마커를 정한다', () => {
    const g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }])
    const s1 = startFirstRound({ ...g, phase: 'setup' as never }, 'B')
    expect(s1.firstPlayer).toBe('B')
    expect(s1.turn).toBe('B')
  })

  it('8.3.3: 상대 영향권 안에서는 전개를 끝낼 수 없다', () => {
    const g0 = setup([{ side: 'A', card: zergling, models: 1 }])
    const g = { ...g0, config: { ...g0.config, zones: [{ side: 'B' as const, poly: [[0, 0], [30, 0], [30, 8], [0, 8]] as [number, number][] }] } }
    const z = getUnit(g, 'A-Zergling')
    const bad = checkDeploy(g, z, [{ ...z.models[0], x: 15, y: 6 }])
    expect(bad.ok).toBe(false)
  })

  it('8.5.4: 이탈 페널티는 이탈하는 유닛 인구수가 교전 중인 적 합계보다 크면 무시', () => {
    const engagedWith9 = (n: number) => {
      let g = setup([{ side: 'A', card: marine, models: n }, { side: 'B', card: zergling, models: 1 }])
      g = put(g, 'A-Marine', 15, 15)
      const lead = getUnit(g, 'A-Marine').models[0]
      const z = getUnit(g, 'B-Zergling')
      return placeUnit(g, 'B-Zergling', [{ ...z.models[0], x: lead.x, y: lead.y - (getUnit(g, 'A-Marine').base.a + z.base.a + 0.3) }])
    }
    // 해병 9기는 인구수 2 > 저글링 1기 0 → 페널티 없음. 해병 3기는 인구수 0 → 페널티
    expect(disengagePenaltyApplies(engagedWith9(9), getUnit(engagedWith9(9), 'A-Marine'))).toBe(false)
    expect(disengagePenaltyApplies(engagedWith9(3), getUnit(engagedWith9(3), 'A-Marine'))).toBe(true)
  })

  it('8.7.1·8.5.3: 질주·이동은 적 교전 범위 안에서 끝낼 수 없다', () => {
    let g = setup([{ side: 'A', card: marine, models: 1 }, { side: 'B', card: zergling, models: 1 }])
    g = onePair(g, 'A-Marine', 15, 20, 'B-Zergling', 15, 12)
    const m = getUnit(g, 'A-Marine')
    expect(checkMove(g, m, [{ ...m.models[0], x: 15, y: 13.6 }]).ok).toBe(false)
    expect(checkMove(g, m, [{ ...m.models[0], x: 15, y: 17 }]).ok).toBe(true)
  })

  it('8.9.4: 라운드 종료 효과를 처리한다 (사이오닉 이동 그림자로 옮기기)', () => {
    let g = setup([{ side: 'A', card: adept, models: 1 }, { side: 'B', card: zergling, models: 1 }])
    g = put(put(g, 'A-Adept', 5, 25), 'B-Zergling', 25, 5)
    g = { ...g, phase: 'control', tokens: [{ kind: 'shade', side: 'A', x: 12, y: 18, owner: 'A-Adept' }] }
    const lead = getUnit(nextRound(g, seeded(2)).game, 'A-Adept').models[0]
    expect(Math.hypot(lead.x - 12, lead.y - 18)).toBeLessThan(1e-6)
  })

  it('8.9.5·8.9.6: 라운드 정리 때 토큰을 치우고 카드를 갱신하며, 승점이 적은 쪽이 선공', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }])
    g = { ...g, phase: 'control', vp: { A: 5, B: 2 }, tokens: [{ kind: 'forceField', side: 'A', x: 10, y: 10, owner: 'x' }] }
    const next = nextRound(g, seeded(1)).game
    expect(next.round).toBe(g.round + 1)
    expect(next.tokens ?? []).toHaveLength(0)
    expect(next.firstPlayer).toBe('B')
  })
})
