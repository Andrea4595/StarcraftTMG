import { describe, expect, it } from 'vitest'
import '../engine'
import { activeOptions, aiActivation, aiOptions, applyActive, getUnit, markersInReach, newGame, seeded, setDecisionRng, setEngineRng, type AiPlan } from '../engine'
import { CONTROL_RANGE, MARKER_BASE } from '../engine/game'
import { baseDist, wholeInZone } from '../engine/geometry'
import { hydrateSnapshot, type RatingPuzzleFile } from './ratingPuzzles'
import { adept } from '../data/protoss/units/adept'
import { expectedDamage, killChance } from '../engine/ai'
import { weaponsFor } from '../engine/game'

// 사용자 테스트 판 2026-12-22 (다시보기 d65vk57264yy) AI 👎 평가를 그 판 그대로 다시 둬 본다
const files = import.meta.glob('../../scripts/bench/rating-puzzles/*.json', { eager: true, import: 'default' }) as Record<string, RatingPuzzleFile>
const rated = (id: string) => Object.entries(files).find(([k]) => k.endsWith(`${id}.json`))![1]

describe('평가 2026-12-22', () => {
  it("전개 직후 '위상'(배치 3)으로 카드를 쓰지 않는다 (아직 움직일 적에게서는 몇 인치 비켜도 숨지 못한다)", async () => {
    const f = rated('29ZySrarMAQ8NDO6VNyb')
    const g = hydrateSnapshot(f.game)
    const plans: AiPlan[] = []
    for (let t = 0; t < 3; t++) {
      setEngineRng(seeded(1000 + t))
      setDecisionRng(seeded(2000 + t))
      await aiActivation({ onDecision: (_g, _s, p) => void plans.push(p) }, g, f.side)
    }
    expect(plans.some((p) => p.kind === 'deploy')).toBe(true)
    expect(plans.some((p) => p.kind === 'ability' && p.option.ability.id === 'Phase')).toBe(false)
  }, 60_000)

  it('혈석 점멸은 쏠 수 있는 적 쪽으로, 지키던 마커를 버리지 않을 때만 쓴다', () => {
    const f = rated('gAVt6fSgUYdjStwfkpnG')
    const g = hydrateSnapshot(f.game)
    const opts = activeOptions(g, 'A-Slayer (Stalker)-2').filter((o) => o.ability.id === 'Blink' && o.target)
    // 은신한 노바·사거리 밖 드론: 그 자리에서 쏠 수 없다
    expect(opts.find((o) => o.target === 'B-Nova Stealth Mode')!.weight).toBeLessThan(0.1)
    // 의무관(평가에서 고른 대상)·불곰: 쏠 수는 있지만 지키던 마커 1을 떠난다
    expect(opts.find((o) => o.target === 'B-Medic')!.weight).toBeLessThan(0.5)
    expect(opts.find((o) => o.target === 'B-Marauder-2')!.weight).toBeLessThan(0.5)
  })

  it('거의 닿은 마커는 다음 마커 쪽 가장자리에 걸쳐 선다', () => {
    const f = rated('LHqOkz5qugRqdGDHVyCs')
    const g = hydrateSnapshot(f.game)
    const uid = 'B-Nova Stealth Mode'
    const moves = aiOptions(g, f.side, uid).filter((o) => o.plan.kind === 'move').sort((a, b) => b.weight - a.weight)
    const top = moves[0].plan as Extract<AiPlan, { kind: 'move' }>
    const m = top.models[0]
    const mk5 = { id: -1, x: 27, y: 12 }
    expect(baseDist(m, getUnit(g, uid).base, mk5, MARKER_BASE)).toBeLessThanOrEqual(CONTROL_RANGE)
    // 마커 1 (12, 12) 쪽: 지금 자리보다 가깝다
    const before = getUnit(g, uid).models[0]
    expect(Math.hypot(m.x - 12, m.y - 12)).toBeLessThan(Math.hypot(before.x - 12, before.y - 12) - 2)
  })

  it('이동 미리 보기: 그 자리면 점령 범위에 드는 마커 (노바는 지금 마커 5에서 0.03″ 모자람)', () => {
    const g = hydrateSnapshot(rated('LHqOkz5qugRqdGDHVyCs').game)
    const nova = getUnit(g, 'B-Nova Stealth Mode')
    expect(markersInReach(g, nova, nova.models)).toEqual([])
    expect(markersInReach(g, nova, [{ ...nova.models[0], x: 23.5, y: 12.5 }])).toEqual([5])
    // 공중 유닛은 점령하지 못한다
    expect(markersInReach(g, getUnit(g, 'B-Raven'), [{ ...getUnit(g, 'B-Raven').models[0], x: 27, y: 12 }])).toEqual([])
  })

})

describe('평가 2026-12-22 낮 (다시보기 mnt3dk43ua6z)', () => {
  it("사도 업그레이드 '공명 파열포'·'인도'는 파동 글레이브에 붙는 능력이라 무기를 지우지 않는다", () => {
    const g0 = hydrateSnapshot(rated('nbcQoZ8pvdWSUEoNelS6').game)
    const ups = adept.upgrades.filter((u) => ['Resonating Glaives', 'Guidance', 'Glaive Strike'].includes(u.ability.id))
    const g = newGame(g0.config, [{ side: 'A', card: adept, models: 4, upgrades: ups }])
    const ids = g.units[0].card.abilities.map((a) => a.id)
    expect(ids).toEqual(expect.arrayContaining(['Glaive Cannon', 'Resonating Glaives', 'Guidance', 'Glaive Strike']))
    // 무기 업그레이드(글레이브 일격)는 원래 근접 무기를 바꿔 낀다
    expect(ids).not.toContain('Strike')
  })

  it('공명 파열포를 쓰면 이어서 쏜다', async () => {
    const f = rated('nbcQoZ8pvdWSUEoNelS6')
    const g = hydrateSnapshot(f.game)
    const o = activeOptions(g, 'A-Adept-2').find((x) => x.ability.id === 'Resonating Glaives')!
    const plans: AiPlan[] = []
    await aiActivation({ onDecision: (_g, _s, p) => void plans.push(p) }, g, f.side, { kind: 'ability', option: o })
    expect(plans.some((p) => p.kind === 'shoot' && p.unit === 'A-Adept-2')).toBe(true)
  }, 60_000)

  it('신속한 타격(첫 근접 무기 정밀 2)을 이미 건 유닛에는 또 걸지 않는다 (강화는 가장 높은 것만, 첫 무기는 한 번)', () => {
    const g = hydrateSnapshot(rated('w1ZwREZDPNarjfhzeFgh').game)
    const qs = (x: typeof g) => activeOptions(x, 'A-Adept-2').filter((o) => o.ability.id === 'Quick Strikes')
    // 2026-12-26: 사도 1기(주사위 1개)는 그림자 토큰의 사이오닉 존재감 정밀(1)로 이미 빗나감을 바꾼다 → 첫 장도 늘리는 피해가 없어 쓰지 않는다
    expect(qs(g)[0].weight).toBe(0)
    const g1 = applyActive(g, qs(g)[0])
    expect(qs(g1).every((o) => o.weight === 0)).toBe(true)
  })
})

// 사용자 답 2026-12-22 (다시보기 mnt3dk43ua6z에서 AI와 다르게 둔 수의 이유)
const scene = (n: string) => answerScenes[Object.keys(answerScenes).find((k) => k.endsWith(`${n}.json`))!]
const answerScenes = import.meta.glob('./answerScenes/*.json', { eager: true, import: 'default' }) as Record<string, { side: 'A' | 'B'; game: RatingPuzzleFile['game'] }>

describe('사용자 답 2026-12-22', () => {
  it('유물을 든 아르타니스(영웅)가 드러나 있으면 노바는 헤드샷으로 먼저 잡는다', () => {
    setDecisionRng(seeded(3))
    const g = hydrateSnapshot(scene('headshot-artanis').game)
    const top = aiOptions(g, 'B').sort((a, b) => b.weight - a.weight)[0].plan
    expect(top.kind === 'ability' && top.option.unit === 'B-Nova Stealth Mode' && top.option.ability.id === 'Head Shot').toBe(true)
    // 헤드샷 뒤 사격 대상도 아르타니스
    const shots = aiOptions(g, 'B', 'B-Nova Stealth Mode').filter((o) => o.plan.kind === 'shoot').sort((a, b) => b.weight - a.weight)
    expect(shots[0].plan.kind === 'shoot' && shots[0].plan.target).toBe('A-Artanis')
  }, 60_000)

  it('유물을 든 해병은 4라운드에 ㄱ자 영향권(판 가장자리 띠) 안으로 다시 짜서 들어간다', () => {
    setDecisionRng(seeded(3))
    const g = hydrateSnapshot(scene('relic-run-zone').game)
    const u = getUnit(g, 'B-Marine-2')
    const top = aiOptions(g, 'B', u.uid).sort((a, b) => b.weight - a.weight)[0].plan
    expect(top.kind).toBe('move')
    if (top.kind !== 'move') return
    expect(top.models.every((m) => wholeInZone(g, 'B', m, u.base))).toBe(true)
  }, 60_000)
})

describe('평가 2026-12-22 밤 (공개 뒤 커뮤니티)', () => {
  it('날렵함(늘 회피 3+) 갑충탄은 회피까지 쳐서, 레일건으로는 잡기 어려운 걸 안다', () => {
    const f = rated('I728Xko2kqqoQW4Qao4o')
    const g = hydrateSnapshot(f.game)
    const raven = getUnit(g, 'A-Raven-4')
    const scarab = getUnit(g, 'B-Scarab-s15')
    const rail = weaponsFor(raven, 'Assault')[0]
    // 4발 3+ 명중, 방어 6+, 회피 3+ → 피해 1도 안 된다 (전에는 회피를 빼서 2.2)
    expect(expectedDamage(g, raven, scarab, rail, 'ranged')).toBeLessThan(1)
    expect(killChance(g, raven, scarab, rail, 'ranged')).toBeLessThan(0.25)
    const shots = aiOptions(g, 'A').filter((o) => o.plan.kind === 'shoot' && o.plan.unit === 'A-Raven-4')
    const w = (t: string) => shots.find((o) => o.plan.kind === 'shoot' && o.plan.target === t)!.weight
    // 전에는 갑충탄 6.1 대 리버 0.8 (8배): 이제 비슷한 값
    expect(w('B-Scarab-s15')).toBeLessThan(1.5 * w('B-Reaver'))
  })
})

describe('평가 2026-12-23 저녁 (행동 순서·잠복·점막)', () => {
  const top = (g: ReturnType<typeof hydrateSnapshot>, side: 'A' | 'B', kind?: string) =>
    aiOptions(g, side)
      .filter((o) => !kind || o.plan.kind === kind)
      .sort((a, b) => b.weight - a.weight)[0]

  it('이미 행동한 저글링은 나중에: 곧 맞을 불곰이 먼저 바퀴를 쏜다', () => {
    const f = rated('SEbRwpAgf8KSCtkLriFm')
    const o = top(hydrateSnapshot(f.game), f.side, 'shoot')
    expect(o.plan.kind === 'shoot' && o.plan.unit).toBe('A-Marauder')
  })

  it('전투 단계: 여왕이 먼저 치기 전에 의무관이 여왕을 친다 (저글링은 이미 공격했다)', () => {
    const f = rated('eNZhvpJm0OtwMAniojk1')
    const o = top(hydrateSnapshot(f.game), f.side, 'melee')
    expect(o.plan.kind === 'melee' && o.plan.unit).toBe('A-Medic')
  })

  it('행동 전에 잠복하면 그대로 숨어 있는다 (이동·질주로 잠복을 버리지 않는다)', async () => {
    const f = rated('ZnhvLlYJQeVrqRv8eIcj')
    for (let t = 0; t < 3; t++) {
      setEngineRng(seeded(1000 + t))
      setDecisionRng(seeded(2000 + t))
      const plans: AiPlan[] = []
      const g = await aiActivation({ onDecision: (_g, _s, p) => void plans.push(p) }, hydrateSnapshot(f.game), f.side)
      if (plans.some((p) => p.kind === 'ability' && p.option.ability.id === 'Burrow')) expect(getUnit(g, 'A-Roach-2').statuses ?? []).toContain('BURROWED')
    }
  }, 60_000)

  it('여왕은 움직이기 전에 점막 종양을 먼저 깔지 않는다', () => {
    for (const id of ['rgIsxUs12ZLBHHOAUFRM', '4FYVGno6r5yBNyFDK5KU', 'YGJYCqJ5e76Bqt1OHd0W']) {
      const f = rated(id)
      const o = top(hydrateSnapshot(f.game), f.side)
      expect(o.plan.kind === 'ability' && o.plan.option.ability.id).not.toBe('Spawn Creep Tumor')
    }
  })

  it('사용자 2026-12-24: 점막이 없는 자리에 선 여왕은 움직이기 전에 바로 종양을 깐다', () => {
    const f = rated('4FYVGno6r5yBNyFDK5KU')
    const g0 = hydrateSnapshot(f.game)
    const g = { ...g0, tokens: (g0.tokens ?? []).filter((t) => t.kind !== 'creepTumor') }
    const o = top(g, f.side)
    expect(o.plan.kind === 'ability' && o.plan.option.ability.id).toBe('Spawn Creep Tumor')
  })

  it('점막 확산 카드 둘은 겹치지 않고 새로 덮는 쪽으로 퍼진다', () => {
    const f = rated('4FYVGno6r5yBNyFDK5KU')
    let g = hydrateSnapshot(f.game)
    const before = (g.tokens ?? []).filter((t) => t.kind === 'creepTumor').length
    for (let i = 0; i < 2; i++) {
      const o = activeOptions(g, 'A-Queen-2').filter((x) => x.ability.id === 'Creep Spread').sort((a, b) => b.weight - a.weight)[0]
      expect(o.weight).toBeGreaterThan(0.3)
      g = applyActive(g, o)
    }
    const tumors = (g.tokens ?? []).filter((t) => t.kind === 'creepTumor')
    expect(tumors.length).toBe(before + 2)
    const fresh = tumors.slice(before)
    for (const t of fresh) for (const u of tumors) if (u !== t) expect(Math.hypot(t.x - u.x, t.y - u.y)).toBeGreaterThan(4)
  })
})

describe('평가 2026-12-25', () => {
  it("나아질 자리가 없으면 '자, 빨리빨리!'로 카드만 소모하지 않는다 (소모하고 이동도 안 함)", async () => {
    const f = rated('oBG4F1boHL33MyNua7fL')
    const g = hydrateSnapshot(f.game)
    const plans: AiPlan[] = []
    setEngineRng(seeded(10))
    setDecisionRng(seeded(20))
    await aiActivation({ onDecision: (_g, _s, p) => void plans.push(p) }, g, f.side)
    expect(plans.some((p) => p.kind === 'ability' && p.option.ability.id === 'Go! Go! Go!')).toBe(false)
    expect(aiOptions(g, f.side).some((o) => o.plan.kind === 'ability' && o.plan.option.ability.id === 'Go! Go! Go!')).toBe(false)
  }, 60_000)
})

describe('평가 2026-12-26: 다음 행동으로 이어져야 하는 카드', () => {
  const cardWeight = (id: string, uid: string, ability: string) => {
    const f = rated(id)
    const g = hydrateSnapshot(f.game)
    return activeOptions(g, uid).filter((o) => o.ability.id === ability).map((o) => o.weight)
  }
  it('점령 거리 밖에서 공성 모드인 전차에는 추가 보급고를 쓰지 않는다', () => {
    const f = rated('Lvgyf82poSbAEi35Kqij')
    const g0 = hydrateSnapshot(f.game)
    const plan = f.plan as { option: { id: string } }
    const mode = activeOptions(g0, 'A-Siege Tank').find((o) => o.id === plan.option.id)!
    const g = applyActive(g0, mode)
    for (const o of activeOptions(g, 'A-Siege Tank').filter((x) => x.ability.id === 'Additional Supply Depots')) expect(o.weight).toBeLessThan(0.1)
  })
  it('회피 굴림을 할 적이 없으면 회피 억제 카드를 쓰지 않는다', () => {
    for (const w of cardWeight('9yHNuQnn7SKv7riSR2VX', 'A-Firebat', "Let's Have a Blast!")) expect(w).toBeLessThan(0.1)
  })
  it('이탈하지 않을 거면 전술적 후퇴를 미리 쓰지 않는다', () => {
    const w = cardWeight('3Blce5SqdO6JsXS5KS5C', 'A-Firebat-2', 'Tactical Retreat')
    expect(w.length).toBeGreaterThan(0)
    for (const x of w) expect(x).toBeLessThan(0.1)
  })
})

describe('평가 2026-12-27', () => {
  it('파괴 드론에는 돌격하지 않고 쏜다 (근접 공격 전에 공세 끝에 터지고, 붙으면 아군이 못 쏜다)', () => {
    const f = rated('fGL9C1dC5Bj0g3v4wLs4')
    const g = hydrateSnapshot(f.game)
    const opts = aiOptions(g, 'A').filter((o) => 'unit' in o.plan && o.plan.unit === 'A-Stukov')
    const charge = opts.find((o) => o.plan.kind === 'charge' && o.plan.target === 'B-Sabotage Drone-s5')
    const shot = opts.find((o) => o.plan.kind === 'shoot' && o.plan.target === 'B-Sabotage Drone-s5')!
    expect(shot).toBeTruthy()
    expect(charge?.weight ?? 0).toBeLessThan(shot.weight * 0.2)
  })
})
