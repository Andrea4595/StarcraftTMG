/**
 * 사람이 직접 고르는 토큰 자리 (11장 능력 문구): 엔진이 자동으로 정하던 토큰도 사람은 판에서 자리를 고른다.
 * 자리 조건(거리·통째로·시야·접촉·진입 경계)은 pickProblem이 카드 문구대로 막는다.
 */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { roach } from '../data/zerg/units/roach'
import { ravager } from '../data/zerg/units/ravager'
import { queen } from '../data/zerg/units/queen'
import { zergling } from '../data/zerg/units/zergling'
import { defiler } from '../data/zerg/units/defiler'
import { sentry } from '../data/protoss/units/sentry'
import { adept } from '../data/protoss/units/adept'
import { tassadar } from '../data/protoss/units/tassadar'
import { zealot } from '../data/protoss/units/zealot'
import { firebat } from '../data/terran/units/firebat'
import { hatchery } from '../data/zerg/tactical/hatchery'
import { omegaWorm } from '../data/zerg/units/omegaWorm'
import { lair } from '../data/zerg/tactical/lair'
import { overlord } from '../data/zerg/tactical/overlord'
import { orbitalCommand } from '../data/terran/tactical/orbitalCommand'
import { MISSION_CARDS } from '../data/scenario'
import { activeOptions, formation, getUnit, newGame, placeUnit, type Game, type GameConfig, type UnitSetup } from '.'
import { pickProblem, snapPick, TOKEN_R, zoneNearest } from './abilities'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = { id: 'pay', resource: 1, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
function setup(units: UnitSetup[], cards: Parameters<typeof newGame>[2] = {}): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: 'Zerg' }, B: { name: 'B', race: 'Terran' } },
  }
  return { ...newGame(config, units, { A: [...(cards.A ?? []), PAY, PAY, PAY], B: [...(cards.B ?? []), PAY, PAY, PAY] }), phase: 'movement', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const pickOf = (g: Game, uid: string, id: string) => activeOptions(g, uid).find((o) => o.ability.id === id)?.pick
const up = (card: typeof defiler, id: string) => ({ ability: card.upgrades.find((u) => u.ability.id === id)!.ability })

describe('토큰 자리 직접 고르기', () => {
  it('점막 확산: 아군 진입 경계나 아군 점막 종양에서 6″ 안만', () => {
    let g = setup([{ side: 'A', card: roach, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [hatchery, overlord] })
    g = put(put(g, 'A-Roach', 15, 15), 'B-Marine', 2, 2)
    const pk = pickOf(g, 'A-Roach', 'Creep Spread')!
    expect(pk).toBeDefined()
    // A 진입 경계는 y = 30
    expect(pickProblem(g, 'A', pk, { x: 10, y: 30 - 6 - TOKEN_R + 0.05 })).toBeNull()
    expect(pickProblem(g, 'A', pk, { x: 10, y: 15 })).not.toBeNull()
    g = { ...g, tokens: [{ kind: 'creepTumor', side: 'A', x: 10, y: 24 }] }
    expect(pickProblem(g, 'A', pk, { x: 10, y: 24 - 6 - 2 * TOKEN_R + 0.05 })).toBeNull()
    // 적 종양은 기준이 안 된다
    g = { ...g, tokens: [{ kind: 'creepTumor', side: 'B', x: 10, y: 24 }] }
    expect(pickProblem(g, 'A', pk, { x: 10, y: 17.5 })).not.toBeNull()
  })

  it('점막 확산: 영역은 검사와 같은 잣대, 멀리 가리키면 영역 끝으로 당긴다', () => {
    let g = setup([{ side: 'A', card: roach, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [hatchery, overlord] })
    g = put(put(g, 'A-Roach', 15, 15), 'B-Marine', 2, 2)
    g = { ...g, tokens: [{ kind: 'creepTumor', side: 'A', x: 25, y: 22 }] }
    const pk = pickOf(g, 'A-Roach', 'Creep Spread')!
    const zone = pk.zone!(g)
    expect(zone.length).toBeGreaterThan(1)
    // 영역 안 점은 검사도 통과, 밖은 거절
    for (const p of [{ x: 25, y: 22 - 6 - 2 * TOKEN_R + 0.05 }, { x: 5, y: 30 - 6 - TOKEN_R + 0.05 }]) expect(zoneNearest(zone, p)).toEqual(p)
    // 종양 위쪽 멀리 → 종양 6″ 끝으로
    const s1 = snapPick(g, 'A', pk, { x: 25, y: 5 })!
    expect(pickProblem(g, 'A', pk, s1)).toBeNull()
    expect(s1.x).toBeCloseTo(25, 1)
    expect(s1.y).toBeGreaterThan(22 - 6 - 2 * TOKEN_R - 0.1)
    // 경계 쪽 멀리 (종양에서 먼 곳) → 진입 경계 6″ 끝으로
    const s2 = snapPick(g, 'A', pk, { x: 2, y: 8 })!
    expect(pickProblem(g, 'A', pk, s2)).toBeNull()
    expect(s2.x).toBeCloseTo(2, 1)
  })

  it('점막 확산: 오메가 벌레 베이스도 아군 진입 경계 (FAQ deployment-3) — 규칙·영역·스냅·AI 모두', () => {
    let g = setup([{ side: 'A', card: roach, models: 2 }, { side: 'A', card: omegaWorm, models: 1 }, { side: 'B', card: marine, models: 1 }], { A: [hatchery, overlord] })
    g = put(put(put(g, 'A-Roach', 15, 15), 'A-Omega Worm', 15, 8), 'B-Marine', 2, 2)
    const pk = pickOf(g, 'A-Roach', 'Creep Spread')!
    const worm = getUnit(g, 'A-Omega Worm')
    const R = worm.base.a
    // 베이스 가장자리에서 6″ 안은 되고, 밖은 안 된다
    expect(pickProblem(g, 'A', pk, { x: 15 + R + 6 + TOKEN_R - 0.05, y: 8 })).toBeNull()
    expect(pickProblem(g, 'A', pk, { x: 15 + R + 6 + TOKEN_R + 0.2, y: 8 })).not.toBeNull()
    // 영역에 들고, 밖을 가리키면 벌레 쪽 영역 끝으로 당긴다
    expect(zoneNearest(pk.zone!(g), { x: 15 + R + 3, y: 8 })).toEqual({ x: 15 + R + 3, y: 8 })
    const s = snapPick(g, 'A', pk, { x: 29, y: 8 })!
    expect(pickProblem(g, 'A', pk, s)).toBeNull()
    expect(s.y).toBeCloseTo(8, 1)
    // AI: 마커(28,2)에 더 가까운 벌레 옆에 놓는다
    const opt = activeOptions(g, 'A-Roach').find((o) => o.ability.id === 'Creep Spread')!
    const t = opt.apply(g).tokens!.find((x) => x.kind === 'creepTumor')!
    expect(Math.hypot(t.x - 15, t.y - 8) - R - TOKEN_R).toBeLessThanOrEqual(6 + 1e-6)
    // 적 오메가 벌레는 기준이 안 된다
    const g2 = { ...g, units: g.units.map((u) => (u.uid === 'A-Omega Worm' ? { ...u, side: 'B' as const } : u)) }
    expect(pickProblem(g2, 'A', pk, { x: 15 + R + 3, y: 8 })).not.toBeNull()
  })

  it('깊은 땅굴: 토큰이 12″ 안에 통째로', () => {
    let g = setup([{ side: 'A', card: ravager, models: 1 }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Ravager', 15, 25), 'B-Marine', 2, 2)
    const pk = pickOf(g, 'A-Ravager', 'Deep Tunnel')!
    const r = getUnit(g, 'A-Ravager')
    const edge = 25 - r.base.b
    expect(pickProblem(g, 'A', pk, { x: 15, y: edge - 12 + TOKEN_R + 0.05 })).toBeNull()
    expect(pickProblem(g, 'A', pk, { x: 15, y: edge - 12 + 0.05 })).not.toBeNull()
  })

  it('사이오닉 전송: 그림자 토큰 12″ 안에 통째로, 적 근처도 된다', () => {
    let g = setup([{ side: 'A', card: adept, models: 1 }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Adept', 15, 26), 'B-Marine', 15, 18)
    const pk = pickOf(g, 'A-Adept', 'Psionic Transfer')!
    expect(pk.near?.wholly).toBe(true)
    const m = getUnit(g, 'B-Marine').models[0]
    expect(pickProblem(g, 'A', pk, { x: m.x + getUnit(g, 'B-Marine').base.a + TOKEN_R + 0.1, y: m.y })).toBeNull()
  })

  it('역장: 가까운 적이 없어도 8″ 안 빈자리에 놓을 수 있다 (AI는 거의 안 씀)', () => {
    let g = setup([{ side: 'A', card: sentry, models: 1 }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Sentry', 15, 26), 'B-Marine', 2, 2)
    const o = activeOptions(g, 'A-Sentry').find((x) => x.ability.id === 'Force Field')!
    expect(o.weight).toBeLessThan(0.1)
    expect(pickProblem(g, 'A', o.pick!, { x: 15, y: 20 })).toBeNull()
    expect(pickProblem(g, 'A', o.pick!, { x: 15, y: 10 })).not.toBeNull()
    // 점유된 자리(모형 위)는 안 된다
    expect(pickProblem(g, 'A', o.pick!, { x: 15, y: 26 })).not.toBeNull()
  })

  it('keywords-5 / 스캐너 탐색: 은신한 적이 없어도 전장 아무 곳에', () => {
    let g = setup([{ side: 'A', card: roach, models: 1 }, { side: 'B', card: marine, models: 1 }], { B: [orbitalCommand] })
    g = { ...put(put(g, 'A-Roach', 15, 26), 'B-Marine', 2, 2), turn: 'B' }
    const pk = pickOf(g, 'B-Marine', 'Scanner Sweep')!
    expect(pk).toBeDefined()
    expect(pickProblem(g, 'B', pk, { x: 25, y: 25 })).toBeNull()
  })

  it('점막 종양 생성: 베이스 접촉만', () => {
    let g = setup([{ side: 'A', card: queen, models: 1 }, { side: 'B', card: marine, models: 1 }], { A: [hatchery, overlord] })
    g = put(put(g, 'A-Queen', 15, 15), 'B-Marine', 2, 2)
    const pk = pickOf(g, 'A-Queen', 'Spawn Creep Tumor')!
    const q = getUnit(g, 'A-Queen')
    expect(pickProblem(g, 'A', pk, { x: 15 + q.base.a + TOKEN_R, y: 15 })).toBeNull()
    expect(pickProblem(g, 'A', pk, { x: 15 + q.base.a + TOKEN_R + 1, y: 15 })).not.toBeNull()
  })

  it('역병: 템플릿은 모형과 겹쳐도 되고, 통째로 10″ 안·중심 시야 안. BM별로 고른다', () => {
    let g = setup([{ side: 'A', card: defiler, models: 1, upgrades: [up(defiler, 'Plague')] }, { side: 'A', card: zergling, models: 4 }, { side: 'B', card: marine, models: 3 }], { A: [hatchery, lair] })
    g = { ...put(put(put(g, 'A-Defiler', 15, 26), 'A-Zergling', 5, 26), 'B-Marine', 15, 19), phase: 'assault' }
    const ops = activeOptions(g, 'A-Defiler').filter((o) => o.ability.id === 'Plague' && o.pick)
    expect(new Set(ops.map((o) => (o as { cost1?: number }).cost1))).toEqual(new Set([1, 2, 3]))
    const pk = ops[0].pick!
    const m = getUnit(g, 'B-Marine').models[0]
    expect(pickProblem(g, 'A', pk, { x: m.x, y: m.y })).toBeNull()
    expect(pickProblem(g, 'A', pk, { x: 15, y: 12 })).not.toBeNull()
    // 자리 맞추기(snapPick)는 템플릿을 미리 놓아 보지 않는다: 주사위(난수)를 쓰지 않는다
    let called = 0
    snapPick(g, 'A', { ...pk, apply: (g0) => (called++, g0) }, { x: 15, y: 12 })
    expect(called).toBe(0)
  })

  it('부식성 담즙: 모형마다 토큰 하나를 그 모형 14″ 안에 차례로 놓는다', async () => {
    let g = setup([{ side: 'A', card: ravager, models: 2 }, { side: 'B', card: marine, models: 1 }])
    g = placeUnit(g, 'A-Ravager', getUnit(g, 'A-Ravager').models.map((m, i) => ({ ...m, x: 5 + i * 20, y: 25 })))
    g = put(g, 'B-Marine', 15, 14)
    const o = activeOptions(g, 'A-Ravager').find((x) => x.ability.id === 'Corrosive Bile')!
    const pk = o.pick!
    expect(pk.step).toEqual({ i: 1, n: 2 })
    // 첫 토큰은 첫 모형(5, 25)에서 14″ 안: 둘째 모형 쪽 자리는 안 된다
    expect(pickProblem(g, 'A', pk, { x: 6, y: 16 })).toBeNull()
    expect(pickProblem(g, 'A', pk, { x: 24, y: 16 })).not.toBeNull()
    const g1 = pk.apply(g, { x: 6, y: 16 })
    const pk2 = pk.more!(g1)!
    expect(pickProblem(g1, 'A', pk2, { x: 24, y: 16 })).toBeNull()
    expect(pk2.more).toBeUndefined()
    const { applyCommand, abilityCmd } = await import('./commands')
    const x = await applyCommand({}, g, abilityCmd('A', o, { pickAts: [{ x: 6, y: 16 }, { x: 24, y: 16 }] }))
    expect((x.tokens ?? []).filter((t) => t.kind === 'corrosiveBile').map((t) => [t.x, t.y])).toEqual([[6, 16], [24, 16]])
  })

  it('화염 벽: 사람이 자리와 방향을 고른다 (4″ 안, 모형과 겹치지 않게)', async () => {
    let g = setup([{ side: 'A', card: firebat, models: 1, upgrades: [{ ability: firebat.upgrades.find((u) => u.ability.id === 'Incinerator Gauntlets')!.ability }] }, { side: 'B', card: zergling, models: 1 }])
    g = put(put(g, 'A-Firebat', 15, 22), 'B-Zergling', 2, 2)
    const o = activeOptions(g, 'A-Firebat').find((x) => x.ability.id === 'Incinerator Gauntlets')!
    const pk = o.pick!
    expect(pk.long?.kind).toBe('fireWall')
    expect(pickProblem(g, 'A', pk, { x: 15, y: 18, rot: Math.PI / 2 })).toBeNull()
    expect(pickProblem(g, 'A', pk, { x: 15, y: 10, rot: 0 })).not.toBeNull()
    // 화염방사병 베이스와 겹치면 안 된다
    expect(pickProblem(g, 'A', pk, { x: 15, y: 21, rot: 0 })).not.toBeNull()
    const { applyCommand, abilityCmd } = await import('./commands')
    const x = await applyCommand({}, g, abilityCmd('A', o, { pickAt: { x: 15, y: 18, rot: Math.PI / 2 } }))
    const tk = (x.tokens ?? []).filter((t) => t.kind === 'fireWall')
    expect(tk).toHaveLength(1)
    expect(tk[0]).toMatchObject({ x: 15, y: 18, rot: Math.PI / 2 })
  })

  it('역장 방벽: 두 토큰을 하나씩, 각각 8″ 안에 통째로, 방향도 따로', async () => {
    let g = setup([{ side: 'A', card: tassadar, models: 1 }, { side: 'B', card: zealot, models: 1 }])
    g = put(put(g, 'A-Tassadar', 15, 24), 'B-Zealot', 2, 2)
    const o = activeOptions(g, 'A-Tassadar').find((x) => x.ability.id === 'Force Wall')!
    // AI가 막을 길을 못 찾아도 사람은 쓸 수 있다
    expect(o).toBeDefined()
    const pk = o.pick!
    expect(pk.step).toEqual({ i: 1, n: 2 })
    expect(pickProblem(g, 'A', pk, { x: 12, y: 19, rot: 0 })).toBeNull()
    // 가운데는 8″ 안이어도 끝이 8″ 밖이면 안 된다 (통째로)
    expect(pickProblem(g, 'A', pk, { x: 15, y: 15, rot: Math.PI / 2 })).not.toBeNull()
    const g1 = pk.apply(g, { x: 12, y: 19, rot: 0 })
    const pk2 = pk.more!(g1)!
    // 첫 방벽과 겹치면 안 된다
    expect(pickProblem(g1, 'A', pk2, { x: 13, y: 19, rot: 0 })).not.toBeNull()
    expect(pickProblem(g1, 'A', pk2, { x: 18, y: 19, rot: Math.PI / 4 })).toBeNull()
    expect(pk2.more?.(g1) ?? null).toBeNull()
    const { applyCommand, abilityCmd } = await import('./commands')
    const x = await applyCommand({}, g, abilityCmd('A', o, { pickAts: [{ x: 12, y: 19, rot: 0 }, { x: 18, y: 19, rot: Math.PI / 4 }] }))
    const walls = (x.tokens ?? []).filter((t) => t.kind === 'forceField' && t.wall)
    expect(walls.map((t) => [t.x, t.y, t.rot])).toEqual([[12, 19, 0], [18, 19, Math.PI / 4]])
  })

  it('긴 토큰 자리 당기기: 방향은 그대로 두고 범위 안으로', () => {
    let g = setup([{ side: 'A', card: firebat, models: 1, upgrades: [{ ability: firebat.upgrades.find((u) => u.ability.id === 'Incinerator Gauntlets')!.ability }] }, { side: 'B', card: zergling, models: 1 }])
    g = put(put(g, 'A-Firebat', 15, 22), 'B-Zergling', 2, 2)
    const pk = activeOptions(g, 'A-Firebat').find((x) => x.ability.id === 'Incinerator Gauntlets')!.pick!
    const at = snapPick(g, 'A', pk, { x: 15, y: 8, rot: 0.3 })
    expect(at).not.toBeNull()
    expect(at!.rot).toBe(0.3)
    expect(pickProblem(g, 'A', pk, at!)).toBeNull()
  })
})
