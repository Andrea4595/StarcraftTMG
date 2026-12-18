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
import { hatchery } from '../data/zerg/tactical/hatchery'
import { lair } from '../data/zerg/tactical/lair'
import { overlord } from '../data/zerg/tactical/overlord'
import { orbitalCommand } from '../data/terran/tactical/orbitalCommand'
import { MISSION_CARDS } from '../data/scenario'
import { activeOptions, formation, getUnit, newGame, placeUnit, type Game, type GameConfig, type UnitSetup } from '.'
import { pickProblem, snapPick, TOKEN_R } from './abilities'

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
})
