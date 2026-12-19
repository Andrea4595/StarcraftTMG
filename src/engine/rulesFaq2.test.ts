/**
 * FAQ 대조 2: rulesFaq.test.ts에 없던 FAQ 문답. 테스트 이름 앞의 id가 FAQ 항목 (scripts/rules-procedure.ts가 센다).
 */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { raven } from '../data/terran/units/raven'
import { goliath } from '../data/terran/units/goliath'
import { raynorsRaiderMarine } from '../data/terran/units/raynorsRaiderMarine'
import { zealot } from '../data/protoss/units/zealot'
import { adept } from '../data/protoss/units/adept'
import { zergling } from '../data/zerg/units/zergling'
import { roach } from '../data/zerg/units/roach'
import { raptorZergling } from '../data/zerg/units/raptorZergling'
import { omegaWorm } from '../data/zerg/units/omegaWorm'
import { MISSION_CARDS } from '../data/scenario'
import { formation, getUnit, newGame, travel, placeUnit, rangedTargetProblem, updateUnit, type Game, type GameConfig, type UnitSetup } from '.'
import { abilityEvade, activeOptions, addFlag, heal } from './abilities'
import { allocateDamage, applyDirectDamage } from './attack'
import { deployRoutes, nextRound, resolveMarkers } from './game'
import { inZone, linkClear } from './geometry'
import { type Terrain } from './terrain'
import { coverage } from './template'
import { resolveStorms } from './protoss'
import { addToken, lungeMove, resolveTunnels } from './zerg'
import { hydralisk } from '../data/zerg/units/hydralisk'
import { relicPickups } from './missions'
import { resolveDropPoints } from './cards'
import { setEngineRng } from './rng'
import { applyCommand } from './commands'
import { checkMove } from './game'
import { cardSpeedBonus } from './cards'
import { rollAttack } from './attack'
import { acceleratingCreep } from '../data/zerg/tactical/acceleratingCreep'
import { speedOf } from './geometry'
import { modelSees, overlapsTerrain } from './terrain'
import { sizeOf } from './abilities'
import { guardianShield } from './protoss'
import { sentry } from '../data/protoss/units/sentry'
import { orbitalCommand } from '../data/terran/tactical/orbitalCommand'
import { advance, checkDeploy, pass, startFirstRound } from './game'
import { aiOptions, damageValue, meleeAssign, remainingWeapons } from './ai'
import { applyAttack, meleeTargets } from './attack'
import { finishActivation } from './game'
import { checkPlacement as checkPlace } from './geometry'
import { addMod } from './abilities'
import { reactionOptions, reactionOrder } from './reactions'
import { marauder } from '../data/terran/units/marauder'
import type { WeaponProfile } from '../types'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = (n: number) => ({ id: `pay${n}`, resource: n, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } }) as never
function setup(units: UnitSetup[], terrain: Terrain[] = [], mission = 'frontlines'): Game {
  const card = MISSION_CARDS.find((m) => m.id === mission) ?? frontlines
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [1, 2, 3, 4, 5].map((n) => ({ n, x: n * 5, y: 15 })),
    terrain,
    mission: { id: mission, name: card.name, side: card.sides.standard },
    players: { A: { name: 'A', race: 'Protoss' }, B: { name: 'B', race: 'Terran' } },
  }
  return { ...newGame(config, units, { A: [PAY(1), PAY(2)], B: [PAY(1), PAY(2)] }), phase: 'movement', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const at = (g: Game, uid: string, pts: [number, number][]) => {
  const u = getUnit(g, uid)
  return placeUnit(g, uid, pts.map(([x, y], i) => ({ ...u.models[i], x, y })))
}
const wall = (x0: number, y0: number, x1: number, y1: number, size = 2): Terrain => ({ id: `w${x0}-${y0}`, kind: 'wall', size, poly: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] }) as Terrain
const rifle = marine.abilities.find((a) => a.kind === 'weapon' && a.id === 'C-14 Rifle') as WeaponProfile

describe('FAQ 2: 유닛·이동', () => {
  it('units-1: 보호막은 첫 모형 체력에 더하고, 그 합에서 잃은 체력은 치유할 수 있다', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }])
    g = put(g, 'A-Zealot', 15, 25)
    const z = getUnit(g, 'A-Zealot')
    const total = z.card.stat.hp + (z.card.stat.shld ?? 0)
    expect(allocateDamage(z, total - 1).removed).toBe(0)
    expect(allocateDamage(z, total).removed).toBe(1)
    g = applyDirectDamage(g, 'A-Zealot', total - 1).game
    g = heal(g, 'A-Zealot', 2)
    expect(getUnit(g, 'A-Zealot').damage).toBe(total - 3)
  })

  it('movement-2: 틈새 규칙은 모형 사이 틈에도 적용된다 (1″ 미만이면 돌아간다)', () => {
    const g0 = setup([{ side: 'A', card: marine, models: 1 }, { side: 'B', card: zergling, models: 2 }])
    const zr = getUnit(g0, 'B-Zergling').base.a
    const go = (gap: number) => {
      let g = at(g0, 'A-Marine', [[15, 22]])
      g = at(g, 'B-Zergling', [[15 - zr - gap / 2, 15], [15 + zr + gap / 2, 15]])
      const m = getUnit(g, 'A-Marine')
      return travel(g, m, m.models[0], { ...m.models[0], x: 15, y: 8 })
    }
    expect(go(1.3)).toBeCloseTo(14, 1)
    expect(go(0.6)).toBeGreaterThan(14.2)
  })

  it('movement-3: 대형 연결선은 교전 중인 적 모형을 지날 수 있다 (교전 중이 아닌 유닛은 못 지난다)', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'B', card: zergling, models: 1 }, { side: 'A', card: adept, models: 1 }])
    const zr = getUnit(g, 'A-Zealot').base.a
    const lr = getUnit(g, 'B-Zergling').base.a
    g = at(g, 'B-Zergling', [[15, 15]])
    g = at(g, 'A-Zealot', [[15, 15 + lr + zr + 0.02], [15, 15 - lr - zr - 0.02]])
    const u = getUnit(g, 'A-Zealot')
    expect(linkClear(g, u, u.models[0], u.models[1])).toBe(true)
    // 교전하지 않은 다른 유닛(아군 사도)을 사이에 두면 막힌다
    let h = at(g, 'B-Zergling', [[3, 3]])
    h = at(h, 'A-Adept', [[15, 15]])
    const v = getUnit(h, 'A-Zealot')
    expect(linkClear(h, v, v.models[0], v.models[1])).toBe(false)
  })

  it('movement-6: 0″ 이동은 위치 사수로 본다', async () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }])
    g = put(g, 'A-Zealot', 15, 25)
    const models = getUnit(g, 'A-Zealot').models
    const x = await applyCommand({}, g, { t: 'move', side: 'A', unit: 'A-Zealot', models, how: 'move' })
    expect(x.log.at(-1)?.en).toMatch(/holds/)
  })

  it('abilities-14: 가속 점막은 이동을 시작할 때 점막 위면 이동 전체에 적용된다 (점막 밖으로 나가도)', () => {
    const config = setup([]).config
    let g: Game = { ...newGame(config, [{ side: 'A', card: zergling, models: 1 }], { A: [acceleratingCreep, PAY(1)], B: [PAY(1)] }), phase: 'movement', turn: 'A' }
    g = at(g, 'A-Zergling', [[15, 25]])
    g = { ...g, tokens: [{ kind: 'creepTumor', side: 'A', x: 15, y: 27 } as never] }
    const z = getUnit(g, 'A-Zergling')
    expect(cardSpeedBonus(g, z)).toBe(1)
    const spd = speedOf(z, g)
    // 점막 밖(위쪽)으로 속도 끝까지: 시작 자리가 점막 위라 +1이 붙은 거리로 갈 수 있다
    expect(checkMove(g, z, [{ ...z.models[0], y: 25 - spd + 0.05 }]).ok).toBe(true)
  })

  it('movement-4: 대표 모형이 지날 수 있는 지형은 대형 연결선도 지난다 (랩터는 벽 너머로 잇는다)', () => {
    const w = wall(10, 14.6, 20, 15.4)
    let g = setup([{ side: 'B', card: raptorZergling, models: 2 }, { side: 'B', card: zergling, models: 2 }], [w])
    g = at(g, 'B-' + raptorZergling.id, [[15, 14], [15, 16]])
    g = at(g, 'B-Zergling', [[12, 14], [12, 16]])
    const r = getUnit(g, 'B-' + raptorZergling.id)
    const z = getUnit(g, 'B-Zergling')
    expect(linkClear(g, r, r.models[0], r.models[1])).toBe(true)
    expect(linkClear(g, z, z.models[0], z.models[1])).toBe(false)
  })

  it('movement-7·4.5: \'쪽으로\' 이동(돌진)은 대표 모형을 갈 수 있는 최대 거리만큼 옮긴다', () => {
    let g = setup([{ side: 'A', card: hydralisk, models: 1 }, { side: 'B', card: marine, models: 1 }])
    g = at(at(g, 'A-Hydralisk', [[15, 26]]), 'B-Marine', [[15, 4]])
    const spd = speedOf(getUnit(g, 'A-Hydralisk'), g)
    const after = lungeMove(g, 'A-Hydralisk', 'B-Marine')
    expect(getUnit(after, 'A-Hydralisk').models[0].y).toBeCloseTo(26 - spd, 5)
  })

  it('movement-9: 틈새 판정에서 고지대 가장자리는 통과 불가 지형 (크기 3은 3″ 틈, 크기 2 이하는 1″)', () => {
    // 지붕 가장자리와 벽 사이 2″ 틈: 해병(크기 2)은 곧장, 골리앗(크기 3)은 돌아간다
    const roof = { id: 'gap-roof', kind: 'building', size: 3, top: true, poly: [{ x: 5, y: 10 }, { x: 14, y: 10 }, { x: 14, y: 14 }, { x: 5, y: 14 }], access: [{ x: 9, y: 10 }] } as Terrain
    let g = setup([{ side: 'B', card: marine, models: 1 }, { side: 'A', card: goliath, models: 1 }], [roof, wall(16, 10, 25, 14, 2)])
    g = at(at(g, 'B-Marine', [[15, 20]]), 'A-Goliath', [[15, 20]])
    const straight = (uid: string) => {
      const u = getUnit(g, uid)
      return travel(g, u, u.models[0], { ...u.models[0], x: 15, y: 4 })
    }
    expect(straight('B-Marine')).toBeCloseTo(16, 1)
    expect(straight('A-Goliath')).toBeGreaterThan(16.5)
  })

  it('movement-8: 지붕이 베이스보다 좁으면 중심을 지붕 위 가장 깊은 곳에 두고 가장자리 밖으로 조금 나와도 된다 (불안정한 배치)', () => {
    // 2″ 폭 지붕: 골리앗(반지름 약 1.6″)은 다 들어가지 않는다
    const narrow = { id: 'narrow', kind: 'building', size: 3, top: true, poly: [{ x: 5, y: 10 }, { x: 15, y: 10 }, { x: 15, y: 12 }, { x: 5, y: 12 }], access: [{ x: 10, y: 10 }] } as Terrain
    const g = setup([{ side: 'A', card: goliath, models: 1 }, { side: 'B', card: marine, models: 1 }], [narrow])
    const ok = (uid: string, x: number, y: number) => {
      const u = getUnit(g, uid)
      return !overlapsTerrain(g, u, { ...u.models[0], x, y })
    }
    expect(ok('A-Goliath', 10, 11)).toBe(true) // 가운데 줄: 가장 깊은 곳
    expect(ok('A-Goliath', 10, 10.4)).toBe(false) // 가장자리 쪽으로 치우치면 안 된다
    expect(ok('A-Goliath', 10, 9.5)).toBe(false) // 중심이 지붕 밖이면 지붕과 겹친다
    // 다 들어가는 모형은 여전히 지붕 안에 다 들어와야 한다
    expect(ok('B-Marine', 10, 11)).toBe(true)
    expect(ok('B-Marine', 10, 10.3)).toBe(false)
  })

  it('movement-10: 이어지지 않은 고지대 사이는 곧장 건너지 못한다 (사다리로 내려갔다 올라간다)', () => {
    const roof = (id: string, x0: number, x1: number, ax: number): Terrain => ({ id, kind: 'building', size: 3, top: true, poly: [{ x: x0, y: 10 }, { x: x1, y: 10 }, { x: x1, y: 14 }, { x: x0, y: 14 }], access: [{ x: ax, y: 14 }] }) as Terrain
    let g = setup([{ side: 'A', card: zealot, models: 1 }], [roof('r1', 4, 12, 6), roof('r2', 12.6, 21, 19)])
    g = at(g, 'A-Zealot', [[11, 12]])
    const z = getUnit(g, 'A-Zealot')
    expect(travel(g, z, z.models[0], { ...z.models[0], x: 13.8, y: 12 })).toBeGreaterThan(10)
  })
})

describe('FAQ 2: 전장·임무', () => {
  it('battlefield-2: 비활성 임무 마커도 정상적으로 점령한다 (보급품 투하)', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }], [], 'supply-drop')
    g = put(g, 'A-Zealot', 5, 16.5)
    const r = resolveMarkers(g).find((m) => m.n === 1)
    expect(r?.after).toBe('A')
  })

  it('battlefield-1: 시야선이 지난 지형의 어느 부분이든 1″ 안이면 직접 엄폐 (막는 부분이 아니어도)', () => {
    // ㄴ자 크기 2 벽: 세로 막대가 시야선을 막고, 대상은 멀리 떨어진 가로 막대 끝 1″ 안에 있다
    const L = { id: 'L', kind: 'wall', size: 2, poly: [{ x: 10, y: 5 }, { x: 10.5, y: 5 }, { x: 10.5, y: 14 }, { x: 25, y: 14 }, { x: 25, y: 14.5 }, { x: 10, y: 14.5 }] } as Terrain
    let g = setup([{ side: 'A', card: goliath, models: 1 }, { side: 'B', card: marine, models: 1 }], [L])
    g = at(at(g, 'A-Goliath', [[5, 9]]), 'B-Marine', [[24, 13.2]])
    const sees = (h: Game) => modelSees(h, getUnit(h, 'A-Goliath'), getUnit(h, 'A-Goliath').models[0], getUnit(h, 'B-Marine'), getUnit(h, 'B-Marine').models[0], sizeOf)
    expect(sees(g)).toBe(false)
    // 벽에서 1″ 넘게 떨어지면 크기 3 골리앗은 크기 2 벽 너머로 본다
    expect(sees(at(g, 'B-Marine', [[24, 11]]))).toBe(true)
  })

  it('deployment-1: 진입 경계에 맞닿은 고지대 위에 바로 전개할 수 있다', () => {
    const roof = { id: 'edge-roof', kind: 'building', size: 3, top: true, poly: [{ x: 10, y: 25 }, { x: 20, y: 25 }, { x: 20, y: 30 }, { x: 10, y: 30 }], access: [{ x: 15, y: 25 }] } as Terrain
    const g = setup([{ side: 'A', card: zealot, models: 1 }], [roof])
    const z = getUnit(g, 'A-Zealot')
    const r = checkDeploy(g, z, [{ ...z.models[0], x: 12, y: 28.5 }])
    expect(r.ok).toBe(true)
  })

  it('battlefield-5: 공중 유닛도 유물 사냥에서 점령된 마커를 획득할 수 있다', () => {
    let g = setup([{ side: 'B', card: marine, models: 1 }, { side: 'B', card: raven, models: 1 }], [], 'relic-hunt')
    // 마커 2는 청색(A) 마커라 적색(B)에게는 상대 색이다
    g = at(at(g, 'B-Marine', [[29, 1]]), 'B-Raven', [[10, 16.5]])
    g = { ...g, round: 2, markerControl: { 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'B' } }
    const picks = relicPickups(g).flatMap((p) => p.units.map((u) => u.uid))
    expect(picks).toContain('B-Raven')
  })

  it('battlefield-6: 보급품 투하는 임무 마커 활성화 굴림을 우선권 굴림보다 먼저 한다', () => {
    const g = { ...setup([{ side: 'A', card: zealot, models: 1 }], [], 'supply-drop'), round: 1, phase: 'combat' as const }
    // 첫 난수가 활성화 굴림: 0.99면 남은 마커 중 마지막(4)
    const seq = [0.99, 0, 0, 0, 0, 0.5, 0.5, 0.1, 0.1]
    let i = 0
    const r = nextRound({ ...g, vp: { A: 0, B: 0 } }, () => seq[i++ % seq.length])
    expect(Object.keys(r.game.mission?.activated ?? {})).toEqual(['4'])
  })

  it('deployment-5: 오메가 망(오메가 벌레)은 영향권을 만들지 않는다', () => {
    let g = setup([{ side: 'B', card: omegaWorm, models: 1 }, { side: 'A', card: zealot, models: 1 }])
    g = put(g, 'B-' + omegaWorm.id, 15, 12)
    const z = getUnit(g, 'A-Zealot')
    expect(inZone(g, 'B', { ...z.models[0], x: 15, y: 14 }, z.base)).toBe(false)
  })

  it('abilities-8·deployment-6: 표지가 막히면 라운드 끝에 전개하지 못한다', () => {
    let g = setup([{ side: 'B', card: marine, models: 2 }, { side: 'A', card: zealot, models: 3 }])
    g = addToken(g, { kind: 'dropPoint', side: 'B', x: 15, y: 15, owner: 'x' } as never)
    expect(getUnit(resolveDropPoints(g), 'B-Marine').onField).toBe(true)
    // 상대 광전사가 표지를 둘러싸 막는다
    const zr = getUnit(g, 'A-Zealot').base.a
    const blocked = at(g, 'A-Zealot', [[15, 15], [15 + 2 * zr + 0.05, 15], [15 - 2 * zr - 0.05, 15]])
    expect(getUnit(resolveDropPoints(blocked), 'B-Marine').onField).toBe(false)
  })
})

describe('FAQ 2: 능력', () => {
  it('abilities-2: 유닛은 자기 능력의 사거리 안에 자기 자신도 든다 (수호 방패)', () => {
    let g = setup([{ side: 'A', card: sentry, models: 1 }])
    g = addFlag(put(g, 'A-Sentry', 15, 25), 'A-Sentry', 'Guardian Shield')
    expect(guardianShield(g, getUnit(g, 'A-Sentry'))).toBe(true)
  })

  it('abilities-3: 카드 발동형 능력은 전장에 있는 활성 유닛이 있어야 쓴다', () => {
    const config = setup([]).config
    let g: Game = { ...newGame(config, [{ side: 'B', card: marine, models: 1 }, { side: 'A', card: zealot, models: 1 }], { B: [orbitalCommand, PAY(2)], A: [PAY(1)] }), phase: 'movement', turn: 'B' }
    g = put(g, 'A-Zealot', 15, 25)
    expect(activeOptions(g, 'B-Marine').some((o) => o.ability.id === 'Scanner Sweep')).toBe(false)
    g = put(g, 'B-Marine', 15, 3)
    expect(activeOptions(g, 'B-Marine').some((o) => o.ability.id === 'Scanner Sweep')).toBe(true)
  })

  it('abilities-5: 충격탄은 돌격 대상인 아군만 8″ 안·시야 안이면 된다 (돌격하는 적은 안 보여도)', () => {
    const shells = (terrain: Terrain[]) => {
      let g = setup([{ side: 'B', card: marauder, models: 1 }, { side: 'B', card: marine, models: 1 }, { side: 'A', card: zergling, models: 1 }], terrain)
      g = at(at(at(g, 'B-Marauder', [[15, 20]]), 'B-Marine', [[18, 20]]), 'A-Zergling', [[15, 9]])
      g = { ...g, phase: 'assault', turn: 'A' }
      return reactionOptions(g, 'B', { kind: 'chargeDeclared', unit: 'A-Zergling', target: 'B-Marine' }).some((o) => o.ability.id === 'Concussive Shells')
    }
    // 돌격하는 저글링과 불곰 사이를 크기 3 벽이 가려도 된다
    expect(shells([wall(8, 14.5, 22, 15.5, 3)])).toBe(true)
    // 돌격 대상(해병)이 불곰 시야 밖이면 못 쓴다
    expect(shells([wall(16.4, 17, 16.6, 23, 3)])).toBe(false)
  })

  it('abilities-16: 활성화 밖(단계 끝 효과)의 반응은 선공 마커를 가진 플레이어부터', () => {
    const g = { ...setup([]), turn: 'B' as const, firstPlayer: 'A' as const }
    expect(reactionOrder(g)).toEqual(['B', 'A'])
    expect(reactionOrder({ ...g, outside: true })).toEqual(['A', 'B'])
  })

  it('abilities-17: 영역을 노리는 능력(사이오닉 폭풍)은 구조물에도 영향을 준다', () => {
    let g = setup([{ side: 'B', card: omegaWorm, models: 1 }])
    g = put(g, 'B-' + omegaWorm.id, 15, 15)
    expect(coverage(g, { kind: 'BT', x: 15, y: 15 }, false).map((c) => c.unit.uid)).toContain('B-' + omegaWorm.id)
  })

  it('abilities-19: 유물을 든 사도는 사이오닉 이동을 쓸 수 없고, 이미 놓은 그림자로도 옮겨지지 않는다', () => {
    let g = setup([{ side: 'A', card: adept, models: 2 }, { side: 'B', card: marine, models: 1 }], [], 'relic-hunt')
    g = put(put(g, 'A-Adept', 15, 25), 'B-Marine', 3, 3)
    g = { ...g, phase: 'movement', round: 2 }
    expect(activeOptions(g, 'A-Adept').some((o) => o.ability.id === 'Psionic Transfer')).toBe(true)
    const shaded = addToken(g, { kind: 'shade', side: 'A', x: 15, y: 18, owner: 'A-Adept' } as never)
    const carrying = { ...shaded, mission: { ...shaded.mission, carried: { 1: { uid: 'A-Adept', supply: 1 } } } }
    expect(activeOptions(carrying, 'A-Adept').some((o) => o.ability.id === 'Psionic Transfer')).toBe(false)
    const y0 = getUnit(carrying, 'A-Adept').models[0].y
    expect(getUnit(resolveTunnels(carrying), 'A-Adept').models[0].y).toBe(y0)
    expect(getUnit(resolveTunnels(shaded), 'A-Adept').models[0].y).not.toBe(y0)
  })

  it('abilities-20: 신속 증원은 구조물 유닛에서 배치할 수 없다', () => {
    const rr = 'A-' + raynorsRaiderMarine.id
    let g = setup([{ side: 'A', card: raynorsRaiderMarine, models: 3 }, { side: 'A', card: goliath, models: 1 }, { side: 'A', card: omegaWorm, models: 1 }])
    g = put(put(g, 'A-Goliath', 10, 20), 'A-' + omegaWorm.id, 20, 20)
    const via = deployRoutes(g, getUnit(g, rr)).filter((r) => r.kind === 'reinforce').map((r) => (r as { via: string }).via)
    expect(via).toEqual(['A-Goliath'])
  })

  it('abilities-21: 전투 방패는 적의 비살상 피해·사이오닉 폭풍에 회피 굴림을 준다 (자기 능력에는 아님)', () => {
    let g = setup([{ side: 'B', card: marine, models: 5 }, { side: 'A', card: zealot, models: 1 }])
    g = put(g, 'B-Marine', 15, 15)
    expect(abilityEvade(g, 'B-Marine', 3, 'A').dice).toHaveLength(0)
    g = addFlag(g, 'B-Marine', 'Combat Shield')
    expect(abilityEvade(g, 'B-Marine', 3, 'A').dice).toHaveLength(3)
    // 전투 자극제처럼 자기 쪽이 준 비살상 피해는 회피 없음
    expect(abilityEvade(g, 'B-Marine', 2, 'B').dice).toHaveLength(0)
    // 사이오닉 폭풍: 모든 주사위가 6 → 회피(5+)로 다 막는다
    const prev = setEngineRng(() => 0.99)
    try {
      const s = addToken(g, { kind: 'psionicStorm', side: 'A', x: 15, y: 15, owner: 'A-Zealot', need: 5 } as never)
      const after = resolveStorms(s, 'assault')
      expect(getUnit(after, 'B-Marine').models).toHaveLength(5)
      expect(getUnit(after, 'B-Marine').damage).toBe(0)
      const plain = resolveStorms(updateUnit(s, 'B-Marine', { flags: [] }), 'assault')
      expect(getUnit(plain, 'B-Marine').models.length).toBeLessThan(5)
    } finally {
      setEngineRng(prev)
    }
  })
})

describe('FAQ 2: 키워드·템플릿', () => {
  it('keywords-1: 저격은 교전 중인 적을 노리게 할 뿐, 교전 중인 사수가 교전 밖 적을 쏘게 하지는 않는다', () => {
    let g = setup([{ side: 'B', card: marine, models: 1 }, { side: 'A', card: zealot, models: 1 }, { side: 'A', card: adept, models: 1 }])
    const mr = getUnit(g, 'B-Marine').base.a
    const zr = getUnit(g, 'A-Zealot').base.a
    g = at(at(g, 'B-Marine', [[15, 20]]), 'A-Zealot', [[15, 20 - mr - zr - 0.02]])
    g = at(g, 'A-Adept', [[15, 10]])
    const pin = { ...rifle, stat: { ...rifle.stat, keyword: [...rifle.stat.keyword, { name: 'PINPOINT' }] } } as WeaponProfile
    expect(rangedTargetProblem(g, getUnit(g, 'B-Marine'), getUnit(g, 'A-Adept'), pin)).not.toBeNull()
    expect(rangedTargetProblem(g, getUnit(g, 'B-Marine'), getUnit(g, 'A-Zealot'), pin)).toBeNull()
  })

  it('attack-1: 상성으로 옮긴 주사위도 회피 굴림 대상이다', () => {
    let g = setup([{ side: 'B', card: marine, models: 3 }, { side: 'A', card: zergling, models: 4 }, { side: 'B', card: zealot, models: 1 }])
    const zr = getUnit(g, 'A-Zergling').base.a
    const er = getUnit(g, 'B-Zealot').base.a
    g = at(g, 'A-Zergling', [[15, 10], [16.1, 10], [17.2, 10], [18.3, 10]])
    // 아군 광전사와 붙어 있어 저글링은 교전 중 → 원거리 공격에 회피 굴림
    g = at(g, 'B-Zealot', [[15, 10 - zr - er - 0.02]])
    g = { ...put(g, 'B-Marine', 15, 18), phase: 'assault' }
    // 모든 주사위 6: 명중·방어 모두 성공이라 남는 피해 주사위는 상성으로 옮긴 것뿐
    const r = rollAttack(g, 'B-Marine', 'A-Zergling', rifle, 'ranged', () => 0.99)
    expect(r.surged).toBeGreaterThan(0)
    expect(r.evade?.dice.length).toBe(r.surged)
  })

  it('keywords-6: \'범위 안에 있는 동안\' 효과는 행동마다 다시 확인한다 (수호 방패 4″)', () => {
    let g = setup([{ side: 'A', card: sentry, models: 1 }, { side: 'A', card: zealot, models: 1 }])
    g = addFlag(at(at(g, 'A-Sentry', [[15, 25]]), 'A-Zealot', [[15, 15]]), 'A-Sentry', 'Guardian Shield')
    expect(guardianShield(g, getUnit(g, 'A-Zealot'))).toBe(false)
    g = at(g, 'A-Zealot', [[15, 22]])
    expect(guardianShield(g, getUnit(g, 'A-Zealot'))).toBe(true)
  })

  it('keywords-8: 정밀은 모형마다가 아니라 무기 묶음(주사위 풀 전체)에 한 번 적용한다', () => {
    let g = setup([{ side: 'B', card: marine, models: 5 }, { side: 'A', card: zealot, models: 2 }])
    g = { ...put(put(g, 'B-Marine', 15, 22), 'A-Zealot', 15, 14), phase: 'assault' }
    const prec = { ...rifle, stat: { ...rifle.stat, keyword: [...rifle.stat.keyword, { name: 'PRECISION', suffix: '(2)' }] } } as WeaponProfile
    // 모든 주사위 1: 명중은 정밀로 바꾼 2개뿐 (모형 5기 × 2가 아님)
    const r = rollAttack(g, 'B-Marine', 'A-Zealot', prec, 'ranged', () => 0)
    expect(r.hitDice.length).toBeGreaterThan(2)
    expect(r.hits).toBe(2)
  })

  it('templates-1: 사이오닉 폭풍은 공중 유닛도 베이스가 놓인 고도로 보고 덮는다', () => {
    let g = setup([{ side: 'B', card: raven, models: 1 }])
    g = at(g, 'B-Raven', [[15, 15]])
    expect(coverage(g, { kind: 'BT', x: 15, y: 15 }, false).map((c) => c.unit.uid)).toContain('B-Raven')
  })

  it('templates-2: 전이는 지상 분류만 같으면 경장갑 저글링에서 중장갑 바퀴로 넘어가고, 공중 유닛에는 안 간다', () => {
    let g = setup([{ side: 'B', card: zergling, models: 1 }, { side: 'B', card: roach, models: 1 }, { side: 'B', card: raven, models: 1 }])
    g = at(at(at(g, 'B-Zergling', [[15, 15]]), 'B-Roach', [[16.6, 15]]), 'B-Raven', [[15, 16.8]])
    const ids = coverage(g, { kind: 'BT', x: 15, y: 15, at: { x: 15, y: 15, air: false } }, true).map((c) => c.unit.uid)
    expect(ids).toEqual(expect.arrayContaining(['B-Zergling', 'B-Roach']))
    expect(ids).not.toContain('B-Raven')
  })
})

describe('규칙서 절차 2 (3·5·7·8장)', () => {
  it('3.1·3.5: D3은 D6을 절반으로 올림, D3+1은 굴린 뒤 1을 더한다', () => {
    let g = setup([{ side: 'B', card: marine, models: 1 }, { side: 'A', card: zergling, models: 1 }])
    g = { ...at(at(g, 'B-Marine', [[15, 20]]), 'A-Zergling', [[15, 14]]), phase: 'assault' }
    const surge = (w: WeaponProfile, v: number) => rollAttack(g, 'B-Marine', 'A-Zergling', w, 'ranged', () => v).surge?.value
    expect(surge(rifle, 0.99)).toBe(3)
    expect(surge(rifle, 0)).toBe(1)
    const plus = { ...rifle, stat: { ...rifle.stat, sDie: 'D3+1' } } as WeaponProfile
    expect(surge(plus, 0.99)).toBe(4)
    expect(surge(plus, 0)).toBe(2)
  })

  it('3.4: 이름이 다른 출처의 수정치는 누적된다 (가속 점막 +1과 속도 강화)', () => {
    const config = setup([]).config
    let g: Game = { ...newGame(config, [{ side: 'A', card: zergling, models: 1 }], { A: [acceleratingCreep, PAY(1)], B: [PAY(1)] }), phase: 'movement', turn: 'A' }
    g = { ...at(g, 'A-Zergling', [[15, 25]]), tokens: [{ kind: 'creepTumor', side: 'A', x: 15, y: 27 } as never] }
    const plain = speedOf(getUnit(g, 'A-Zergling'))
    expect(speedOf(getUnit(g, 'A-Zergling'), g)).toBe(plain + 1)
    g = addMod(g, 'A-Zergling', { stat: 'spd', x: 3, debuff: false, name: { ko: '시험', en: 'Test' } })
    expect(speedOf(getUnit(g, 'A-Zergling'), g)).toBe(plain + 1 + 3)
  })

  it('3.7: 수정치가 아무리 나빠도 명중 수치는 6+까지, 자연 6은 성공한다', () => {
    let g = setup([{ side: 'B', card: marine, models: 2 }, { side: 'A', card: zealot, models: 1 }])
    g = { ...put(put(g, 'B-Marine', 15, 22), 'A-Zealot', 15, 14), phase: 'assault' }
    g = addMod(g, 'B-Marine', { stat: 'hit', x: 5, debuff: true, name: { ko: '시험', en: 'Test' } })
    const r = rollAttack(g, 'B-Marine', 'A-Zealot', rifle, 'ranged', () => 0.99)
    expect(r.hitTarget).toBe(6)
    expect(r.hits).toBe(r.hitDice.length)
  })

  it('5.6·8.3: 전개 카드 영향권은 진입 경계 쪽에 있다', () => {
    const g = setup([{ side: 'A', card: zealot, models: 1 }])
    const z = getUnit(g, 'A-Zealot')
    expect(inZone(g, 'A', { ...z.models[0], x: 15, y: 29 }, z.base)).toBe(true)
    expect(inZone(g, 'A', { ...z.models[0], x: 15, y: 15 }, z.base)).toBe(false)
  })

  it('7.3·7.3.1: 토큰은 크기 0 지형: 지나갈 수는 있지만 겹쳐서 끝날 수 없다', () => {
    let g = setup([{ side: 'A', card: zealot, models: 1 }])
    g = at(g, 'A-Zealot', [[15, 25]])
    g = addToken(g, { kind: 'psionicStorm', side: 'B', x: 15, y: 20, owner: 'x' } as never)
    const z = getUnit(g, 'A-Zealot')
    expect(travel(g, z, z.models[0], { ...z.models[0], x: 15, y: 15 })).toBeCloseTo(10, 1)
    expect(checkPlace(g, z, [{ ...z.models[0], x: 15, y: 20 }]).ok).toBe(false)
  })

  it('7.3.2: 임무 마커는 이동과 시야를 막지 않는다', () => {
    let g = setup([{ side: 'A', card: zealot, models: 1 }])
    g = at(g, 'A-Zealot', [[5, 20]])
    const z = getUnit(g, 'A-Zealot')
    // 마커 1이 (5, 15)에 있다
    expect(travel(g, z, z.models[0], { ...z.models[0], x: 5, y: 10 })).toBeCloseTo(10, 1)
    expect(checkPlace(g, z, [{ ...z.models[0], x: 5, y: 15 }]).ok).toBe(true)
  })

  it('8.1·8.4·8.5.1·8.6·8.6.1·8.7.2·8.8·8.9: 라운드는 이동 → 공세 → 전투 → 득점·정리, 단계마다 번갈아 활성화하고 둘 다 패스하면 넘어간다', () => {
    let g = startFirstRound(setup([{ side: 'A', card: zealot, models: 1 }, { side: 'B', card: marine, models: 1 }]), 'A')
    const order: string[] = [g.phase]
    for (let i = 0; i < 3; i++) {
      g = advance(pass(g, g.turn))
      g = advance(pass(g, g.turn))
      order.push(g.phase)
    }
    expect(order).toEqual(['movement', 'assault', 'combat', 'control'])
  })

  it('8.8.1 4단계·keywords-9: 여러 적과 교전하면 남은 모형이 다른 적을 친다 (상성 주사위·정밀은 첫 묶음에)', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 1 }, { side: 'B', card: marine, models: 1 }])
    // 광전사 두 모형이 떨어져서 각각 다른 해병 유닛과 교전
    g = { ...at(at(at(g, 'A-Zealot', [[10, 15], [13, 15]]), 'B-Marine', [[10, 16.4]]), 'B-Marine-2', [[13, 16.4]]), phase: 'combat', turn: 'A' }
    const blades = zealot.abilities.find((a) => a.kind === 'weapon' && a.id === 'Psi Blades') as WeaponProfile
    const z = () => getUnit(g, 'A-Zealot')
    expect(meleeTargets(g, z(), blades).map((u) => u.uid).sort()).toEqual(['B-Marine', 'B-Marine-2'])
    const first = rollAttack(g, 'A-Zealot', 'B-Marine', blades, 'melee', () => 0.99)
    expect(first.models).toBe(1)
    expect(first.surge).not.toBeNull()
    g = applyAttack(g, first)
    // 먼저 친 모형은 빠지고, 남은 모형이 다른 해병을 친다
    expect(meleeTargets(g, z(), blades).map((u) => u.uid)).toEqual(['B-Marine-2'])
    expect(remainingWeapons(g, z(), ['Psi Blades']).map((w) => w.id)).toEqual(['Psi Blades'])
    const second = rollAttack(g, 'A-Zealot', 'B-Marine-2', blades, 'melee', () => 0.99)
    expect(second.models).toBe(1)
    expect(second.splitBatch).toBe(true)
    expect(second.surge).toBeNull()
    g = applyAttack(g, second)
    expect(meleeTargets(g, z(), blades)).toEqual([])
    expect(remainingWeapons(g, z(), ['Psi Blades'])).toEqual([])
    // 활성화가 끝나면 지운다
    expect(getUnit(finishActivation(g, 'A-Zealot'), 'A-Zealot').meleeDone).toBeUndefined()
  })

  it('8.8.1 AI 나눠 치기: 둘 다 칠 수 있는 저글링은 중장갑 불곰보다 해병에게 몬다 (사용자 2026-12-19)', () => {
    let g = setup([{ side: 'A', card: zergling, models: 4 }, { side: 'B', card: marine, models: 4 }, { side: 'B', card: marauder, models: 1 }])
    // 저글링 넷이 한 줄, 위에 해병 넷, 아래 가운데 불곰 하나: 가운데 두 저글링은 둘 다 칠 수 있다
    g = at(g, 'A-Zergling', [[12, 15], [13.2, 15], [14.4, 15], [15.6, 15]])
    g = at(g, 'B-Marine', [[12, 16.3], [13.2, 16.3], [14.4, 16.3], [15.6, 16.3]])
    g = { ...at(g, 'B-Marauder', [[13.8, 13.4]]), phase: 'combat', turn: 'A' }
    const claws = zergling.abilities.find((a) => a.kind === 'weapon' && a.id === 'Claws') as WeaponProfile
    const zl = getUnit(g, 'A-Zergling')
    expect(meleeTargets(g, zl, claws).map((u) => u.uid).sort()).toEqual(['B-Marauder', 'B-Marine'])
    const plan = meleeAssign(g, zl, claws)
    expect(plan.get('B-Marine')!.length).toBe(4)
    expect(plan.get('B-Marauder')!.length).toBe(0)
    // AI 선택지도 모형을 나눠 적는다
    const opts = aiOptions(g, 'A', 'A-Zergling').filter((o) => o.plan.kind === 'melee')
    const toMarine = opts.find((o) => o.plan.kind === 'melee' && o.plan.target === 'B-Marine')
    expect(toMarine && toMarine.plan.kind === 'melee' && toMarine.plan.models?.length).toBe(4)
  })

  it('AI 대상 가치: 비싼 모형이 싼 모형보다, 다친 모형 마무리가 새 모형 긁기보다 값지다 (대상 선택 감사 2026-12-20)', () => {
    let g = setup([{ side: 'A', card: marine, models: 4 }, { side: 'B', card: zergling, models: 4 }, { side: 'B', card: roach, models: 2 }])
    const zl = getUnit(g, 'B-Zergling')
    const rc = getUnit(g, 'B-Roach')
    // 모형 하나씩 없애기: 바퀴 한 기 > 저글링 한 기
    expect(damageValue(rc, rc.card.stat.hp)).toBeGreaterThan(damageValue(zl, zl.card.stat.hp))
    // 체력 1 남은 바퀴에 피해 1 = 바퀴 한 기를 없앤다 (새 바퀴에 피해 1보다 훨씬 크다)
    g = updateUnit(g, 'B-Roach', { damage: rc.card.stat.hp - 1 })
    expect(damageValue(getUnit(g, 'B-Roach'), 1)).toBeCloseTo(damageValue(rc, rc.card.stat.hp), 5)
    expect(damageValue(getUnit(g, 'B-Roach'), 1)).toBeGreaterThan(2 * damageValue(rc, 1))
  })

  it('8.5·8.7: 이동 단계 행동은 이동·버티기·전개, 공세 단계는 사격·돌격·달리기, 근접 공격은 전투 단계에서만', () => {
    let g = setup([{ side: 'B', card: marine, models: 2 }, { side: 'A', card: zealot, models: 1 }, { side: 'A', card: zergling, models: 1 }])
    g = { ...put(put(g, 'B-Marine', 15, 22), 'A-Zealot', 15, 16), phase: 'movement', turn: 'A' }
    const kinds = (side: 'A' | 'B', uid: string) => new Set(aiOptions(g, side, uid).map((o) => o.plan.kind))
    const move = kinds('A', 'A-Zealot')
    expect([...move].every((k) => ['move', 'hold', 'ability'].includes(k))).toBe(true)
    expect(move.has('move')).toBe(true)
    expect([...kinds('A', 'A-Zergling')].every((k) => ['deploy', 'hold', 'ability'].includes(k))).toBe(true)
    g = { ...g, phase: 'assault' }
    const assault = kinds('A', 'A-Zealot')
    expect(assault.has('charge')).toBe(true)
    expect(assault.has('melee') || assault.has('deploy')).toBe(false)
    g = { ...put(g, 'A-Zealot', 15, 20.6), phase: 'combat' }
    expect([...kinds('A', 'A-Zealot')].every((k) => ['melee', 'hold', 'ability'].includes(k))).toBe(true)
  })
})

