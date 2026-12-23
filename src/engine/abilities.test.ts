import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { marauder } from '../data/terran/units/marauder'
import { siegeTank } from '../data/terran/units/siegeTank'
import { specOpsMarauder } from '../data/terran/units/specOpsMarauder'
import { zergling } from '../data/zerg/units/zergling'
import { roach } from '../data/zerg/units/roach'
import { engineeringBay } from '../data/terran/tactical/engineeringBay'
import { academy } from '../data/terran/tactical/academy'
import { raynorsRaiders } from '../data/terran/tactical/raynorsRaiders'
import { MISSION_CARDS } from '../data/scenario'
import {
  activeOptions,
  afterAction,
  applyActive,
  formation,
  getUnit,
  hasStatus,
  newGame,
  placeUnit,
  rangedTargetProblem,
  templateAimModels,
  templateAimProblem,
  maxRange,
  rollAttack,
  resolveAttack,
  autoAttackSteps,
  speedOf,
  weaponsFor,
  summonUnit,
  eligibleUnits,
  nextRound,
  placeTo,
  type AttackRoll,
  type Game,
  type GameConfig,
} from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 24, h: 24 },
  markers: [{ n: 5, x: 12, y: 12 }],
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
}

function game(): Game {
  let g = newGame(
    config,
    [
      { side: 'A', card: marine, models: 5 },
      { side: 'A', card: marauder, models: 2, upgrades: [{ ability: marauder.upgrades.find((u) => u.ability.id === 'Kinetic Foam')!.ability }] },
      { side: 'A', card: siegeTank, models: 1, upgrades: [{ ability: siegeTank.upgrades.find((u) => u.ability.id === 'Mode Transformation')!.ability }] },
      { side: 'A', card: specOpsMarauder, models: 1 },
      { side: 'B', card: zergling, models: 6 },
      { side: 'B', card: roach, models: 2 },
    ],
    { A: [raynorsRaiders, engineeringBay, academy] },
  )
  const put = (uid: string, x: number, y: number) => {
    g = placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
  }
  put('A-Marine', 6, 20)
  put('A-Marauder', 18, 20)
  put('A-Siege Tank', 12, 22)
  put('A-Spec Ops Marauder (Marauder)', 2, 22)
  put('B-Zergling', 6, 10)
  put('B-Roach', 18, 4)
  return { ...g, phase: 'movement', turn: 'A' }
}

describe('특수 능력 (10장, 11장)', () => {
  it('키네틱 폼: 체력 +1', () => {
    expect(getUnit(game(), 'A-Marauder').card.stat.hp).toBe(marauder.stat.hp + 1)
  })
  it('전투 자극제: 비살상 피해 2, 속도 +3, 소총과 근접 무기에 정밀(3)', () => {
    const g = game()
    const stim = activeOptions(g, 'A-Marine').find((o) => o.ability.id === 'Stimpack')!
    const before = speedOf(getUnit(g, 'A-Marine'))
    const g2 = applyActive(g, stim)
    const m = getUnit(g2, 'A-Marine')
    expect(m.damage).toBe(2)
    expect(m.models).toHaveLength(5)
    expect(speedOf(m)).toBe(before + 3)
    expect(m.boosts![0].weapons).toContain('C-14 Rifle')
    // 같은 라운드에 다시 못 쓴다
    expect(activeOptions(g2, 'A-Marine').some((o) => o.ability.id === 'Stimpack')).toBe(false)
    // 정밀: 모두 1이 나와도 3개는 명중
    const r = rollAttack({ ...g2, phase: 'assault' }, 'A-Marine', 'B-Zergling', weaponsFor(m, 'Assault')[0], 'ranged', () => 0.01)
    expect(r.precisionIdx).toHaveLength(3)
    expect(r.hits).toBe(3)
  })
  it('공성 모드: 공성 무기만 쓰고, 정지 상태는 움직이면 잃는다', () => {
    let g = game()
    expect(hasStatus(getUnit(g, 'A-Marine'), 'STATIONARY')).toBe(false) // 놓였으니 움직였다
    const mode = activeOptions(g, 'A-Siege Tank').find((o) => o.ability.id === 'Mode Transformation')!
    g = applyActive(g, mode)
    const tank = getUnit(g, 'A-Siege Tank')
    expect(hasStatus(tank, 'SIEGE MODE')).toBe(true)
    expect(weaponsFor(tank, 'Assault').map((w) => w.id)).toEqual(['Shock Cannon'])
  })
  it('특수작전 장갑: 은신은 다음 행동까지, 4″ 밖에서는 노릴 수 없다', () => {
    let g = game()
    const opt = activeOptions(g, 'A-Spec Ops Marauder (Marauder)').find((o) => o.ability.id === 'Spec Ops Armour')!
    g = applyActive(g, opt)
    g = afterAction(g, 'A-Spec Ops Marauder (Marauder)')
    expect(hasStatus(getUnit(g, 'A-Spec Ops Marauder (Marauder)'), 'HIDDEN')).toBe(true)
    const roach = getUnit(g, 'B-Roach')
    const w = weaponsFor(roach, 'Assault')[0]
    const p = rangedTargetProblem({ ...g, phase: 'assault' }, roach, getUnit(g, 'A-Spec Ops Marauder (Marauder)'), w)
    expect(p?.ko).toMatch(/은신|사거리/)
    g = afterAction(g, 'A-Spec Ops Marauder (Marauder)')
    expect(hasStatus(getUnit(g, 'A-Spec Ops Marauder (Marauder)'), 'HIDDEN')).toBe(false)
  })
  it('비용은 카드를 소모해 낸다', () => {
    const g = game()
    const stim = activeOptions(g, 'A-Marine').find((o) => o.ability.id === 'Stimpack')!
    const g2 = applyActive(g, stim)
    expect(g2.cards!.A.some((c) => !c.ready)).toBe(true)
  })
})

describe('템플릿·소환·토큰·배치 (8.7.6, 11장)', () => {
  it('폭발 템플릿: 덮인 대상 모형 수 + 4개를 굴리고, 상성 결과는 덮인 수', () => {
    let g = game()
    g = placeUnit(g, 'B-Zergling', formation(getUnit(g, 'B-Zergling'), 12, 12, g.config.board))
    g = applyActive(g, activeOptions(g, 'A-Siege Tank').find((o) => o.ability.id === 'Mode Transformation')!)
    const tank = getUnit(g, 'A-Siege Tank')
    const w = weaponsFor(tank, 'Assault')[0]
    const r = rollAttack({ ...g, phase: 'assault' }, 'A-Siege Tank', 'B-Zergling', w, 'ranged', () => 0.99)
    expect(r.template?.kind).toBe('BT')
    expect(r.hitDice.length).toBe(r.template!.covered + 4)
    expect(r.surge?.value).toBe(r.template!.covered)
  })
  it('8.7.6 전이: 함께 덮인 다른 유닛은 따로 주사위 창을 거치고, 그 유닛 쪽 반응(방어 굴림 앞·피해)도 묻는다', async () => {
    let g = game()
    g = placeUnit(g, 'B-Zergling', formation(getUnit(g, 'B-Zergling'), 12, 12, g.config.board))
    const ling = getUnit(g, 'B-Zergling').models[0]
    g = placeUnit(g, 'B-Roach', [{ ...getUnit(g, 'B-Roach').models[0], x: ling.x + 1.7, y: ling.y }, { ...getUnit(g, 'B-Roach').models[1], x: ling.x + 30, y: ling.y + 20 }])
    g = applyActive(g, activeOptions(g, 'A-Siege Tank').find((o) => o.ability.id === 'Mode Transformation')!)
    g = { ...g, phase: 'assault' }
    const w = weaponsFor(getUnit(g, 'A-Siege Tank'), 'Assault')[0]
    const r = rollAttack(g, 'A-Siege Tank', 'B-Zergling', w, 'ranged', () => 0.99, { aim: ling.id })
    expect(r.template!.spill.some((x) => x.uid === 'B-Roach')).toBe(true)
    const shown: AttackRoll[] = []
    const steps: string[] = []
    await resolveAttack(
      {
        showAttack: async (_g, roll, gate) => {
          shown.push(roll)
          return autoAttackSteps(roll, async (st, rr) => {
            if (rr.spill) steps.push(st)
            return gate(st, rr)
          })
        },
        ask: () => null,
      },
      g,
      r,
    )
    const sp = shown.find((x) => x.spill)!
    expect(sp.target).toBe('B-Roach')
    expect(sp.spill?.of).toBe('B-Zergling')
    // 덮인 모형마다 1개, 상성 없음, 무기 키워드 없음
    expect(sp.hitDice.length).toBe(sp.spill!.n)
    expect(sp.surge).toBeNull()
    expect(sp.weapon?.stat.keyword.length).toBe(0)
    if (sp.hits > 0) expect(steps).toContain('defense')
  })
  it('폭발 템플릿: 사람이 고른 대상 모형(aim)이 목표점이 된다', () => {
    let g = game()
    g = placeUnit(g, 'B-Zergling', formation(getUnit(g, 'B-Zergling'), 12, 12, g.config.board))
    g = applyActive(g, activeOptions(g, 'A-Siege Tank').find((o) => o.ability.id === 'Mode Transformation')!)
    const w = weaponsFor(getUnit(g, 'A-Siege Tank'), 'Assault')[0]
    const lings = getUnit(g, 'B-Zergling').models
    const edge = lings.reduce((a, b) => (b.x > a.x ? b : a))
    const r = rollAttack({ ...g, phase: 'assault' }, 'A-Siege Tank', 'B-Zergling', w, 'ranged', () => 0.99, { aim: edge.id })
    expect(r.template?.shapes[0]).toMatchObject({ x: edge.x, y: edge.y })
    expect(r.hitDice.length).toBe(r.template!.covered + 4)
  })
  it('8.7.3/8.7.6 폭발 템플릿: 사거리 밖 대상 모형은 목표점이 될 수 없다', () => {
    let g = game()
    g = applyActive(g, activeOptions(g, 'A-Siege Tank').find((o) => o.ability.id === 'Mode Transformation')!)
    g = { ...g, phase: 'assault' }
    const tank = getUnit(g, 'A-Siege Tank')
    const w = weaponsFor(tank, 'Assault')[0]
    const max = maxRange(w)
    const t = tank.models[0]
    const lings = getUnit(g, 'B-Zergling').models
    const gap = tank.base.a + getUnit(g, 'B-Zergling').base.a
    const near = { ...lings[0], x: t.x, y: t.y + gap + max - 1 }
    const far = { ...lings[1], x: t.x, y: t.y + gap + max + 3 }
    g = placeUnit(g, 'B-Zergling', [near, far])
    const target = getUnit(g, 'B-Zergling')
    expect(rangedTargetProblem(g, tank, target, w)).toBeNull()
    expect(templateAimModels(g, tank, target, w, 'ranged')).toEqual([near.id])
    const r = rollAttack(g, 'A-Siege Tank', 'B-Zergling', w, 'ranged', () => 0.99, { aim: far.id })
    expect(r.template?.shapes[0]).toMatchObject({ x: near.x, y: near.y })
    // 화면에서 누른 모형이 목표점이 될 수 없으면 이유를 알려 준다 (엉뚱한 모형에 놓고 쏘지 않게)
    expect(templateAimProblem(g, tank, target, w, 'ranged', near.id)).toBeNull()
    expect(templateAimProblem(g, tank, target, w, 'ranged', far.id)?.ko).toContain('사거리')
  })
  it('자동 포탑 설치: 구조물은 활성화할 수 없고 라운드 끝에 사라진다', () => {
    const g = game()
    const raven = { side: 'A' as const }
    void raven
    const g2 = summonUnit(g, 'Auto-Turret', 'A', { x: 12, y: 18 }, 6)
    const turret = g2.units.find((u) => u.card.id === 'Auto-Turret')!
    expect(turret.onField).toBe(true)
    expect(eligibleUnits({ ...g2, units: g2.units.map((u) => ({ ...u, activated: false })) }, 'A').some((u) => u.uid === turret.uid)).toBe(false)
    const next = nextRound({ ...g2, phase: 'vp', vp: { A: 1, B: 0 } }, () => 0.5).game
    expect(next.units.some((u) => u.card.id === 'Auto-Turret')).toBe(false)
  })
  it('배치(X): 경로 없이 X″ 안에 내려놓는다', () => {
    const g = game()
    const start = getUnit(g, 'A-Marine').models[0]
    const models = placeTo(g, 'A-Marine', start.x, start.y - 20, 6)!
    expect(Math.hypot(models[0].x - start.x, models[0].y - start.y)).toBeLessThanOrEqual(6 + 1e-6)
  })
})

describe('위치 변환 (DISPLACEMENT)', () => {
  it('겹친 채 이동을 끝내면 토큰을 대표 모형과 베이스 접촉하게 옮긴다', async () => {
    const { baseDist, newGame, placeUnit, TOKEN_R } = await import('.')
    const { MISSION_CARDS } = await import('../data/scenario')
    const { marine } = await import('../data/terran/units/marine')
    const fl = MISSION_CARDS.find((m) => m.id === 'frontlines')!
    let g = newGame({ board: { w: 36, h: 36 }, markers: [], mission: { id: 'frontlines', name: fl.name, side: fl.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } }, [{ side: 'A', card: marine, models: 1 }])
    g = { ...g, tokens: [{ kind: 'darkSwarm', side: 'B', x: 10, y: 10 }] }
    g = placeUnit(g, 'A-Marine', [{ id: 0, x: 10.2, y: 10 }])
    const t = g.tokens![0]
    const m = g.units[0].models[0]
    const d = baseDist(m, g.units[0].base, t, { a: TOKEN_R, b: TOKEN_R })
    expect(d).toBeGreaterThanOrEqual(-1e-3)
    expect(d).toBeLessThan(0.1)
  })
  it('대표 모형 쪽 플레이어가 자리를 정한다: displaced에 적고, displace 명령으로 고른 쪽에 접촉해 놓는다', async () => {
    const { applyCommand, baseDist, newGame, placeUnit, TOKEN_R } = await import('.')
    const { MISSION_CARDS } = await import('../data/scenario')
    const { marine } = await import('../data/terran/units/marine')
    const fl = MISSION_CARDS.find((m) => m.id === 'frontlines')!
    let g = newGame({ board: { w: 36, h: 36 }, markers: [], mission: { id: 'frontlines', name: fl.name, side: fl.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } }, [{ side: 'A', card: marine, models: 1 }])
    g = { ...g, tokens: [{ kind: 'darkSwarm', side: 'B', x: 10, y: 10 }] }
    g = placeUnit(g, 'A-Marine', [{ id: 0, x: 10.2, y: 10 }])
    expect(g.displaced).toEqual([{ i: 0, kind: 'darkSwarm', by: 'A', unit: 'A-Marine' }])
    const x = await applyCommand({}, g, { t: 'displace', side: 'A', i: 0, at: { x: 10.2, y: 20 } })
    const t = x.tokens![0]
    const m = x.units[0].models[0]
    expect(x.displaced).toBeUndefined()
    expect(t.y).toBeGreaterThan(m.y + 0.3)
    expect(Math.abs(t.x - m.x)).toBeLessThan(0.1)
    const d = baseDist(m, x.units[0].base, t, { a: TOKEN_R, b: TOKEN_R })
    expect(d).toBeGreaterThanOrEqual(-1e-3)
    expect(d).toBeLessThan(0.1)
    // 다른 명령이 오면 기다림은 사라진다 (자동 자리 그대로)
    const y = await applyCommand({}, g, { t: 'hold', side: 'A', unit: 'A-Marine' })
    expect(y.displaced).toBeUndefined()
  })

})
