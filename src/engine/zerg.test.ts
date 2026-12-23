import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { bileLauncher } from '../data/zerg/units/bileLauncher'
import { roach } from '../data/zerg/units/roach'
import { queen } from '../data/zerg/units/queen'
import { ravager } from '../data/zerg/units/ravager'
import { infestedTrooper } from '../data/zerg/units/infestedTrooper'
import { swarmlingZergling } from '../data/zerg/units/swarmlingZergling'
import { hydralisk } from '../data/zerg/units/hydralisk'
import { zergSwarm } from '../data/zerg/tactical/zergSwarm'
import { hatchery } from '../data/zerg/tactical/hatchery'
import { lair } from '../data/zerg/tactical/lair'
import { hive } from '../data/zerg/tactical/hive'
import { MISSION_CARDS } from '../data/scenario'
import {
  activeOptions,
  applyActive,
  formation,
  getUnit,
  hasStatus,
  newGame,
  placeUnit,
  rangedTargetProblem,
  resolveMarkers,
  speedOf,
  weaponsFor,
  onCreep,
  isBurrowed,
  resolveDelayed,
  rollAttack,
  zergAfterAttack,
  beginActivation,
  applyReaction,
  reactionOptions,
  updateUnit,
  setBurrowed,
  respawnAt,
  respawnCap,
  respawnSpotAt,
  baseDist,
  nextRound,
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

const up = (card: typeof roach, id: string) => ({ ability: card.upgrades.find((u) => u.ability.id === id)!.ability })

function game(): Game {
  let g = newGame(
    config,
    [
      { side: 'A', card: marine, models: 5 },
      { side: 'B', card: zergling, models: 6 },
      { side: 'B', card: roach, models: 2, upgrades: [up(roach, 'Tunneling Claws')] },
      { side: 'B', card: queen, models: 1, upgrades: [up(queen as typeof roach, 'Creep Speed')] },
      { side: 'B', card: ravager, models: 1 },
      { side: 'B', card: infestedTrooper, models: 1 },
      { side: 'B', card: swarmlingZergling, models: 8 },
      { side: 'B', card: hydralisk, models: 2, upgrades: [up(hydralisk, 'Lurking')] },
    ],
    { B: [zergSwarm, hatchery, lair, hive] },
  )
  const put = (uid: string, x: number, y: number) => {
    g = placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
  }
  put('A-Marine', 12, 20)
  put('B-Zergling', 6, 10)
  put('B-Roach', 18, 6)
  put('B-Queen', 12, 4)
  put('B-Ravager', 4, 4)
  put('B-Infested Trooper', 12, 14)
  put('B-Swarmling (Zergling)', 20, 12)
  put('B-Hydralisk', 2, 14)
  return { ...g, phase: 'movement', turn: 'B' }
}

const opt = (g: Game, uid: string, id: string) => activeOptions(g, uid).find((o) => o.ability.id === id)

describe('저그 능력', () => {
  it('점막 종양: 토큰 6″ 안 지상 저그는 점막 위, 여왕은 속도 +2', () => {
    const g = game()
    const q = getUnit(g, 'B-Queen')
    expect(onCreep(g, q)).toBe(false)
    const before = speedOf(q, g)
    const g2 = applyActive(g, opt(g, 'B-Queen', 'Spawn Creep Tumor')!)
    expect(g2.tokens?.some((t) => t.kind === 'creepTumor')).toBe(true)
    expect(onCreep(g2, getUnit(g2, 'B-Queen'))).toBe(true)
    expect(speedOf(getUnit(g2, 'B-Queen'), g2)).toBe(before + 2)
    // 테란 유닛은 점막 위가 아니다
    expect(onCreep(g2, getUnit(g2, 'A-Marine'))).toBe(false)
  })

  it('AI 잠복: 위협받고 마커에 필요 없으면 숨고, 마커 위에서는 숨지 않는다', () => {
    let g = game()
    // 마커에서 먼 곳, 마린 14″ 안 (사격 대상 12″ 밖)
    g = placeUnit(g, 'B-Roach', formation(getUnit(g, 'B-Roach'), 22, 4, g.config.board))
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 22, 19.5, g.config.board))
    const away = opt(g, 'B-Roach', 'Burrow')!.weight
    // 마커 위
    g = placeUnit(g, 'B-Roach', formation(getUnit(g, 'B-Roach'), 12, 11, g.config.board))
    const onMarker = opt(g, 'B-Roach', 'Burrow')!.weight
    expect(away).toBeGreaterThan(1)
    expect(onMarker).toBeLessThan(0.1)
    // 숨은 채 마커 위면 공세 단계에 나와서 점령
    g = setBurrowed(g, 'B-Roach', true)
    expect(opt({ ...g, phase: 'assault' }, 'B-Roach', 'Burrow')!.weight).toBeGreaterThanOrEqual(2)
  })

  it('잠복: 은신·크기 0·마커 점령 불가·사격 불가, 굴착 발톱이면 이동해도 유지, 재생력으로 치유(2)', () => {
    let g = game()
    g = placeUnit(g, 'B-Roach', formation(getUnit(g, 'B-Roach'), 12, 10, g.config.board))
    g = applyActive(g, opt(g, 'B-Roach', 'Burrow')!)
    const r = getUnit(g, 'B-Roach')
    expect(isBurrowed(r)).toBe(true)
    expect(hasStatus(r, 'HIDDEN')).toBe(true)
    expect(resolveMarkers(g)[0].contest.some((c) => c.unit.uid === 'B-Roach')).toBe(false)
    // 굴착 발톱: 이동해도 잠복 유지
    g = placeUnit(g, 'B-Roach', formation(getUnit(g, 'B-Roach'), 14, 10, g.config.board))
    expect(isBurrowed(getUnit(g, 'B-Roach'))).toBe(true)
    // 재생력
    g = updateUnit(g, 'B-Roach', { damage: 3 })
    g = beginActivation({ ...g, actSeq: 5 }, 'B-Roach')
    expect(getUnit(g, 'B-Roach').damage).toBe(1)
  })

  it('감염 확산: 감염 상태는 약화, 회복 반응으로 지울 수 있다', () => {
    let g = game()
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 18, g.config.board))
    const o = opt(g, 'B-Infested Trooper', 'Spread Infestation')
    expect(o?.debuffs).toBe('A-Marine')
    g = applyActive(g, o!)
    expect(hasStatus(getUnit(g, 'A-Marine'), 'INFESTATION')).toBe(true)
  })

  it('부식성 담즙: 공세 단계 종료 시 토큰 1″ 안 유닛에 명중 5(1), 토큰 제거', () => {
    let g = game()
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 6, 12, g.config.board))
    const o = activeOptions(g, 'B-Ravager').find((x) => x.ability.id === 'Corrosive Bile' && x.target === 'A-Marine')!
    g = applyActive(g, o)
    expect(g.tokens?.filter((t) => t.kind === 'corrosiveBile').length).toBe(1)
    const before = getUnit(g, 'A-Marine')
    g = resolveDelayed(g, 'assaultEnd')
    expect(g.tokens?.some((t) => t.kind === 'corrosiveBile') ?? false).toBe(false)
    expect(g.log.some((l) => l.en.startsWith('Corrosive Bile'))).toBe(true)
    expect(getUnit(g, 'A-Marine').models.length + getUnit(g, 'A-Marine').damage).toBeLessThanOrEqual(before.models.length + 5)
  })

  it('저글링 재구성: 파괴된 모형을 되돌리되 인구수 칸은 넘지 않는다', () => {
    let g = game()
    const u = getUnit(g, 'B-Swarmling (Zergling)')
    g = updateUnit(g, u.uid, { models: u.models.slice(0, 5) })
    const o = opt(g, u.uid, 'Zergling Reconstitution')
    expect(o).toBeTruthy()
    g = applyActive(g, o!)
    const after = getUnit(g, u.uid).models.length
    expect(after).toBeGreaterThan(5)
    expect(after).toBeLessThanOrEqual(8)
  })

  it('재생성: 사람이 누른 쪽에 베이스를 맞대 되돌리고, 한도를 넘지 않는다', () => {
    let g = game()
    const u = getUnit(g, 'B-Swarmling (Zergling)')
    g = updateUnit(g, u.uid, { models: u.models.slice(0, 5) })
    const o = opt(g, u.uid, 'Zergling Reconstitution')
    expect(o?.respawn).toBeTruthy()
    const cap = respawnCap(g, u.uid, o!.respawn!.x)
    const before = getUnit(g, u.uid)
    const m0 = before.models[0]
    // 첫 모형 바로 왼쪽(멀리)을 누르면 그 쪽에 붙는다
    const tap = { x: m0.x - 5, y: m0.y }
    const c = respawnSpotAt(g, u.uid, before.models, tap)
    if (c) {
      const near = Math.min(...before.models.map((m) => baseDist(m, before.base, c, before.base)))
      expect(near).toBeGreaterThanOrEqual(0)
      expect(near).toBeLessThan(0.05)
    }
    const pts = Array.from({ length: cap + 3 }, (_, i) => ({ x: m0.x - 5, y: m0.y + i }))
    const r = respawnAt(g, u.uid, o!.respawn!.x, pts)
    expect(cap).toBeGreaterThan(0)
    expect(c).toBeTruthy()
    expect(r.n).toBeGreaterThan(0)
    expect(r.n).toBeLessThanOrEqual(cap)
    expect(getUnit(r.game, u.uid).models.length).toBe(5 + r.n)
    const ids = getUnit(r.game, u.uid).models.map((m) => m.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('잠복 대기: 정지 상태 히드라는 이번 라운드 첫 원거리 공격에 회피 굴림', () => {
    let g = game()
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 2, 20, g.config.board))
    g = { ...g, phase: 'assault' }
    const hy = { ...getUnit(g, 'B-Hydralisk'), statuses: ['STATIONARY'] }
    g = updateUnit(g, hy.uid, { statuses: ['STATIONARY'] })
    const w = weaponsFor(getUnit(g, 'A-Marine'), 'Assault')[0]
    expect(rangedTargetProblem(g, getUnit(g, 'A-Marine'), hy, w)).toBeNull()
    const roll = rollAttack(g, 'A-Marine', hy.uid, w, 'ranged')
    if (roll.hits - roll.surged > 0 || roll.surged > 0) expect(roll.evadeReason.en).toMatch(/Lurking/)
    const after = zergAfterAttack(g, roll).game
    const roll2 = rollAttack(after, 'A-Marine', hy.uid, w, 'ranged')
    expect(roll2.evadeReason.en).not.toMatch(/Lurking/)
  })

  it('감염: 라운드가 끝나도 남는다 (상태는 정리 단계에서 지우지 않음, 공식 확인)', () => {
    let g = game()
    g = updateUnit(g, 'A-Marine', { statuses: ['INFESTATION'] })
    const r0 = g.round
    g = nextRound({ ...g, phase: 'vp', vp: { A: 1, B: 0 } }, () => 0.5).game
    expect(g.round).toBe(r0 + 1)
    expect(hasStatus(getUnit(g, 'A-Marine'), 'INFESTATION')).toBe(true)
    g = nextRound({ ...g, phase: 'vp', vp: { A: 1, B: 0 } }, () => 0.5).game
    expect(hasStatus(getUnit(g, 'A-Marine'), 'INFESTATION')).toBe(true)
  })

  it('회복: 감염 상태도 지운다', () => {
    let g = game()
    g = updateUnit(g, 'B-Zergling', { statuses: ['INFESTATION'] })
    g = placeUnit(g, 'B-Queen', formation(getUnit(g, 'B-Queen'), 8, 10, g.config.board))
    const opts = reactionOptions(g, 'B', { kind: 'debuffed', unit: 'B-Zergling' })
    const r = opts.find((o) => o.ability.id === 'Restoration')
    expect(r).toBeTruthy()
    g = applyReaction(g, r!)
    expect(hasStatus(getUnit(g, 'B-Zergling'), 'INFESTATION')).toBe(false)
  })
})

describe('저그 전개', () => {
  it('잠복 기습: 대표 모형 다음 나머지 모형도 적 10″ 안에 못 놓는다 (대형 배치 단계)', async () => {
    const { checkLead, checkModelSpot, autoPlaceRest, stretchRest, deployClear, baseDist } = await import('.')
    let g = newGame(config, [
      { side: 'A', card: marine, models: 5 },
      { side: 'B', card: zergling, models: 6, upgrades: [up(zergling, 'Burrow Ambush')] },
    ])
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 20, g.config.board))
    const z = getUnit(g, 'B-Zergling')
    const foe = getUnit(g, 'A-Marine')
    const route = { kind: 'ambush' as const }
    const clear = deployClear(route)
    expect(clear).toBe(10)
    const minFoe = (m: { x: number; y: number; id: number }) => Math.min(...foe.models.map((n) => baseDist(m, z.base, n, foe.base)))
    // 적에게서 10″를 겨우 넘는 자리의 대표 모형
    let lead = { id: z.models[0].id, x: 12, y: 2, rot: 0 }
    for (let y = 2; y < 20; y += 0.05) {
      const m = { ...lead, y }
      if (minFoe(m) <= 10.2) break
      lead = m
    }
    expect(checkLead(g, z, lead, 'deploy', route).ok).toBe(true)
    // 적 쪽 바로 앞 자리는 거부
    const inside = { id: z.models[1].id, x: lead.x, y: lead.y + 2 * z.r + 0.1, rot: 0 }
    expect(minFoe(inside)).toBeLessThan(10)
    expect(checkModelSpot(g, z, [lead], inside, lead, clear).ok).toBe(false)
    expect(checkModelSpot(g, z, [lead], inside, lead).ko ?? "ok").toBe("ok")
    // 적 쪽으로 자동 배치·펼치기도 10″ 밖에만
    const all = autoPlaceRest(g, z, [lead], { x: 12, y: 20 }, clear)
    expect(all.length).toBe(z.models.length)
    expect(all.every((m) => minFoe(m) > 10)).toBe(true)
    const st = stretchRest(g, z, lead, { x: 12, y: 20 }, undefined, clear)
    if (st) expect(st.every((m) => minFoe(m) > 10)).toBe(true)
  })

  it('잠복 기습: 진입 경계 18″ 안, 적 10″ 밖에만', async () => {
    const { zagara } = await import('../data/zerg/units/zagara')
    const { checkDeploy, deployRoutes, afterDeploy, gateLeft } = await import('.')
    let g = newGame(config, [
      { side: 'A', card: marine, models: 5 },
      { side: 'B', card: zergling, models: 6, upgrades: [up(zergling, 'Burrow Ambush')] },
      { side: 'B', card: zagara, models: 1 },
      { side: 'B', card: zergling, models: 6 },
    ])
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 20, g.config.board))
    const z = getUnit(g, 'B-Zergling')
    expect(deployRoutes(g, z).map((r) => r.kind)).toContain('ambush')
    expect(checkDeploy(g, z, formation(z, 4, 8, g.config.board), { kind: 'ambush' }).ok).toBe(true)
    expect(checkDeploy(g, z, formation(z, 12, 14, g.config.board), { kind: 'ambush' }).ok).toBe(false)
    expect(checkDeploy(g, z, formation(z, 4, 8, g.config.board)).ok).toBe(false)
    // 감염 투하: 자가라 베이스가 진입 경계 (인구수 1)
    g = placeUnit(g, 'B-Zagara', formation(getUnit(g, 'B-Zagara'), 12, 10, g.config.board))
    const z2 = getUnit(g, 'B-Zergling-2')
    const route = deployRoutes(g, z2).find((r) => r.kind === 'gate')
    if (route) {
      const chk = checkDeploy(g, z2, formation(z2, 16.5, 12, g.config.board), route)
      expect(chk.ko ?? 'ok').toBe('ok')
      g = afterDeploy(placeUnit(g, z2.uid, formation(z2, 16.5, 12, g.config.board)), z2.uid, route)
      expect(getUnit(g, 'B-Zagara').flags?.some((f) => f.startsWith('gate:'))).toBe(true)
      expect(gateLeft(getUnit(g, 'B-Zagara'))).toBeLessThanOrEqual(1)
    }
  })
})

describe('부패주둥이 폭격', () => {
  it('적이 들어올 수 있는 마커에 담즙 폭탄을 놓는 후보가 있고, 놓은 라운드가 적힌다', () => {
    let g = newGame(config, [
      { side: 'A', card: marine, models: 5 },
      { side: 'B', card: bileLauncher, models: 1 },
    ], { B: [zergSwarm, hatchery, lair, hive] })
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 20, g.config.board))
    g = placeUnit(g, 'B-Bile Launcher', formation(getUnit(g, 'B-Bile Launcher'), 12, 2, g.config.board))
    g = { ...g, phase: 'movement', turn: 'B' }
    const opts = activeOptions(g, 'B-Bile Launcher').filter((o) => o.ability.id === 'Bombard')
    const deny = opts.find((o) => /marker 5/.test(o.summary.en))
    expect(deny).toBeTruthy()
    g = applyActive(g, deny!)
    const t = g.tokens!.find((x) => x.kind === 'bileBomb')!
    expect(t.round).toBe(g.round)
    expect(Math.hypot(t.x - 12, t.y - 12)).toBeLessThan(1)
  })
})

describe('점막 퍼뜨리기', () => {
  it('이미 점막이 덮은 자리에는 점막 종양을 거의 안 놓고, 새로 덮을 곳이면 놓는다', () => {
    const g = game()
    const fresh = opt(g, 'B-Queen', 'Spawn Creep Tumor')!.weight
    const q = getUnit(g, 'B-Queen').models[0]
    const covered = { ...g, tokens: [-1, 1].flatMap((dx) => [-1, 1].map((dy) => ({ kind: 'creepTumor' as const, side: 'B' as const, x: q.x + dx * 3, y: q.y + dy * 3 }))) }
    const again = opt(covered, 'B-Queen', 'Spawn Creep Tumor')?.weight ?? 0
    expect(fresh).toBeGreaterThan(0.5)
    expect(again).toBeLessThan(fresh / 2)
  })
})
