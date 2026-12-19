import { describe, expect, test } from 'vitest'
import { applyMarkerControl, currentSupply, newGame, resolveMarkers, rollOff, roundScore, scoreRound, seeded, type Cmd, type Game } from '../../engine'
import { ALL_LESSONS as LESSONS } from './registry'

describe('튜토리얼 장', () => {
  test('1장: 굴림 대결은 저그(B)가 이긴다', () => {
    const l = LESSONS.find((x) => x.id === 'basics')!
    expect(rollOff(seeded(l.seed)).winner).toBe('B')
  })

  test('각 장: 양쪽 유닛이 모두 1라운드 보급품 한도 안에 들어간다', () => {
    for (const l of LESSONS) {
      const g = newGame(l.config, l.units)
      for (const side of ['A', 'B'] as const) {
        const total = g.units.filter((u) => u.side === side).reduce((s, u) => s + currentSupply(u), 0)
        expect(total).toBeLessThanOrEqual(l.config.mission.side.supply)
      }
    }
  })
})

describe('개념 장 판 배치', () => {
  const built = (id: string) => {
    const l = LESSONS.find((x) => x.id === id)!
    return l.build!(newGame(l.config, l.units, l.cards?.()))
  }
  test('모형끼리 겹치지 않는다', async () => {
    const { baseDist } = await import('../../engine')
    for (const l of LESSONS) {
      if (!l.build) continue
      const g = l.build(newGame(l.config, l.units, l.cards?.()))
      const ms = g.units.filter((u) => u.onField).flatMap((u) => u.models.map((m) => ({ m, b: u.base })))
      for (let i = 0; i < ms.length; i++) for (let k = i + 1; k < ms.length; k++) expect(baseDist(ms[i].m, ms[i].b, ms[k].m, ms[k].b), l.id).toBeGreaterThan(-0.01)
    }
  })
  test('사격: 저글링은 사거리 안, 바퀴는 밖', async () => {
    const { rangedTargetProblem, weaponsFor } = await import('../../engine')
    const g = built('shoot')
    const [marine, lings, roach] = g.units
    const rifle = weaponsFor(marine, 'Assault')[0]
    expect(rangedTargetProblem(g, marine, lings, rifle)).toBeFalsy()
    expect(rangedTargetProblem(g, marine, roach, rifle)).toBeTruthy()
  })
  test('돌격: 저글링은 해병에게 돌격할 수 있고 아직 교전 중이 아니다', async () => {
    const { chargeProblem, isEngaged } = await import('../../engine')
    const g = built('charge')
    const [lings, marine] = g.units
    expect(isEngaged(g, lings)).toBe(false)
    expect(chargeProblem(g, lings, marine)).toBeFalsy()
  })
  test('근접 전투·회피: 해병과 저글링이 교전 중', async () => {
    const { isEngaged } = await import('../../engine')
    for (const id of ['melee', 'evade']) {
      const g = built(id)
      expect(isEngaged(g, g.units[0]), id).toBe(true)
    }
  })
  test('상성: 해병은 붙어 있지 않은 저글링을 쏠 수 있다', async () => {
    const { isEngaged, rangedTargetProblem, weaponsFor } = await import('../../engine')
    const g = built('surge')
    const [marine, lings] = g.units
    expect(isEngaged(g, marine)).toBe(false)
    expect(rangedTargetProblem(g, marine, lings, weaponsFor(marine, 'Assault')[0])).toBeFalsy()
  })
  test('승점: 저글링 인구수 1 → 0을 파괴한 인구수로 센다', async () => {
    const { destroyedSupply } = await import('../../engine')
    const g = built('vp')
    expect(destroyedSupply(g, 'A').reduce((n, d) => n + d.from - d.to, 0)).toBe(1)
  })
})

describe('3장 점령과 승점', () => {
  test('처음엔 마커 5가 1:1 동점이라 저그가 그대로 점령, 저글링이 6기가 되면 테란으로 넘어간다', async () => {
    const { CONTROL_LESSON, controlStart } = await import('./controlLesson')
    const g = CONTROL_LESSON.build!(newGame(CONTROL_LESSON.config, CONTROL_LESSON.units))
    const r = controlStart(g)!
    expect(r.totals).toEqual({ A: 1, B: 1 })
    expect(r.after).toBe('B')
    const g2 = { ...g, units: g.units.map((u) => (u.card.id === 'Zergling' ? { ...u, models: u.models.slice(1) } : u)) }
    expect(controlStart(g2)!.after).toBe('A')
  })
})

describe('4장 능력과 반응', () => {
  test('이동 단계 해병에게 전투 자극제(비용 1)를 쓸 수 있다', async () => {
    const { ABILITY_LESSON } = await import('./abilityLesson')
    const { activeOptions } = await import('../../engine')
    const g = ABILITY_LESSON.build!(newGame(ABILITY_LESSON.config, ABILITY_LESSON.units, ABILITY_LESSON.cards?.()))
    const marine = g.units.find((u) => u.card.id === 'Marine')!
    const opts = activeOptions(g, marine.uid, false).map((o) => o.ability.id)
    expect(opts).toContain('Stimpack')
  })
})

describe('5장 은신·잠복·공중', () => {
  test('바퀴는 잠복·은신, 해병은 스캐너 탐색을 쓸 수 있고, 탐지 뒤엔 멀리서 노린다. 불곰은 4″ 밖이라 못 노린다', async () => {
    const { STEALTH_LESSON } = await import('./stealthLesson')
    const { activeOptions, isHidden, rangedTargetProblem, resolveMarkers, weaponsFor } = await import('../../engine')
    const g = STEALTH_LESSON.build!(newGame(STEALTH_LESSON.config, STEALTH_LESSON.units, STEALTH_LESSON.cards?.()))
    const [marine, marauder, roach3, roach2] = g.units
    expect(isHidden(g, roach3)).toBe(true)
    expect(isHidden(g, roach2)).toBe(true)
    const rifle = weaponsFor(marine, 'Assault')[0]
    expect(rangedTargetProblem(g, marine, roach3, rifle)).toBeTruthy()
    expect(rangedTargetProblem(g, marauder, roach2, weaponsFor(marauder, 'Assault')[0])).toBeTruthy()
    const scan = activeOptions(g, marine.uid, false).find((o) => o.ability.id === 'Scanner Sweep')!
    expect(scan).toBeTruthy()
    const g2 = scan.apply(g)
    expect(isHidden(g2, g2.units[2])).toBe(false)
    expect(isHidden(g2, g2.units[3])).toBe(true)
    expect(rangedTargetProblem(g2, g2.units[0], g2.units[2], rifle)).toBeFalsy()
    // 잠복한 바퀴는 마커 위에 있어도 점령 못 한다
    expect(resolveMarkers(g2).find((r) => r.n === 5)!.totals.B).toBe(0)
  })
})

describe('1장 선공권: 같은 판 두 번', () => {
  test('1회차는 저그가 먼저 패스해 해병이 쓸려 나가고, 2회차는 테란이 먼저 패스해 저글링을 모두 잡는다', async () => {
    const { applyCommand, alive } = await import('../../engine')
    const l = LESSONS.find((x) => x.id === 'turns')!
    const uid = (g: Game, id: string) => g.units.find((u) => u.card.id === id)!.uid
    const a = async (g: Game, c: Cmd) => applyCommand({}, g, c)
    const ai = async (g: Game) => {
      for (const c of l.aiCmds!(g)!) g = await a(g, c)
      return g
    }
    const autoAll = (g: Game) => {
      for (let i = 0; i < 10 && l.auto!(g) && !l.over!(g); i++) g = l.auto!(g)!.next(g)
      return g
    }
    // 1회차: 해병 → 저글링 → 불곰 → 저그 패스 → 테란 패스
    let g = l.build!(newGame(l.config, l.units))
    g = await a(g, { t: 'hold', side: 'A', unit: uid(g, 'Marine') })
    g = await a(g, { t: 'end', side: 'A', unit: uid(g, 'Marine') })
    g = await ai(g)
    const lings = g.units.find((u) => u.card.id === 'Zergling')!
    expect(lings.models[0].y).toBeGreaterThan(3)
    g = await a(g, { t: 'hold', side: 'A', unit: uid(g, 'Marauder') })
    g = await a(g, { t: 'end', side: 'A', unit: uid(g, 'Marauder') })
    g = await ai(g)
    expect(g.passed).toEqual(['B'])
    g = await a(g, { t: 'pass', side: 'A' })
    expect(g.phase).toBe('assault')
    expect(g.turn).toBe('B')
    // 돌격 뒤 교전, 사격 뒤에도 교전, 전투에서 해병 전멸 → 다시 해볼까요?
    for (let i = 0; i < 4; i++) g = l.auto!(g)!.next(g)
    expect(alive(g.units.find((u) => u.card.id === 'Marine')!)).toBe(false)
    expect(l.auto!(g)!.button.ko).toBe('다시 해볼까요?')
    g = l.auto!(g)!.next(g)
    // 2회차: 해병 → 저글링 → 테란 먼저 패스 → 저그 패스
    expect(g.phase).toBe('movement')
    expect(l.block(g, 'A', g.units.find((u) => u.card.id === 'Marauder')!, 'move')).not.toBeNull()
    g = await a(g, { t: 'hold', side: 'A', unit: uid(g, 'Marine') })
    g = await a(g, { t: 'end', side: 'A', unit: uid(g, 'Marine') })
    g = await ai(g)
    expect(l.block(g, 'A', null, 'pass')).toBeNull()
    g = await a(g, { t: 'pass', side: 'A' })
    g = await ai(g)
    expect(g.phase).toBe('assault')
    expect(g.turn).toBe('A')
    g = autoAll(g)
    expect(alive(g.units.find((u) => u.card.id === 'Zergling')!)).toBe(false)
    expect(l.over!(g)).toBe(true)
  })
})

describe('감 잡기 장: 같은 판 두 번', () => {
  const L = (id: string) => LESSONS.find((x) => x.id === id)!
  const uid = (g: Game, side: 'A' | 'B', id: string) => g.units.find((u) => u.side === side && u.card.id === id)!.uid
  const shoot = (l: ReturnType<typeof L>, g: Game, me: string, foe: string) => {
    const r = l.intercept!(g, { t: 'attack', side: 'A', unit: uid(g, 'A', me), target: uid(g, 'B', foe), weapon: 'x', kind: 'ranged' })
    if (!r || !('game' in r)) throw new Error(`refused ${me}>${foe}`)
    return r.game
  }
  const pass = (g: Game): Game => (g.turn === 'B' && !g.passed.includes('B') ? { ...g, passed: [...g.passed, 'B'], turn: 'A' } : g)
  test('누구를 쏠까: 1회차 엇갈린 짝만 받고, 2회차 상성 짝으로 저글링 전멸', async () => {
    const { alive } = await import('../../engine')
    const l = L('feelSurge')
    let g = l.build!(newGame(l.config, l.units))
    expect('refuse' in l.intercept!(g, { t: 'attack', side: 'A', unit: uid(g, 'A', 'Marine'), target: uid(g, 'B', 'Zergling'), weapon: 'x', kind: 'ranged' })!).toBe(true)
    g = pass(shoot(l, g, 'Marine', 'Roach'))
    g = shoot(l, g, 'Marauder', 'Zergling')
    expect(l.auto!(g)!.button.ko).toBe('다시 해볼까요?')
    g = l.auto!(g)!.next(g)
    g = pass(shoot(l, g, 'Marine', 'Zergling'))
    g = shoot(l, g, 'Marauder', 'Roach')
    expect(alive(g.units.find((u) => u.card.id === 'Zergling')!)).toBe(false)
    g = l.auto!(g)!.next(g)
    expect(l.over!(g)).toBe(true)
  })
  test('무엇으로 이기나: 1회차 1:1, 2회차 4:0', () => {
    const l = L('feelScore')
    let g = l.build!(newGame(l.config, l.units))
    expect(g.units.find((u) => u.card.id === 'Zergling')!.activated).toBe(true)
    expect(g.units.find((u) => u.card.id === 'Roach')!.damage).toBe(3)
    // 득점 보기 → 실제 점령 결정·승점 획득 (내역은 득점 창이 보여 준다)
    const score = (x: Game) => {
      x = l.auto!(x)!.next(x)
      expect(x.phase).toBe('control')
      expect(l.auto!(x)).toBeNull()
      x = applyMarkerControl(x, resolveMarkers(x))
      expect(l.auto!(x)).toBeNull()
      const s = roundScore(x)
      return scoreRound(x, s.total, s.lines)
    }
    g = shoot(l, g, 'Marine', 'Zergling')
    g = score(g)
    expect(g.markerControl[5]).toBe('B')
    expect(g.vp).toEqual({ A: 1, B: 1 })
    expect(g.phase).toBe('vp')
    expect(l.auto!(g)!.button.ko).toBe('다시 해볼까요?')
    g = l.auto!(g)!.next(g)
    g = shoot(l, g, 'Marine', 'Roach')
    expect(g.units.find((u) => u.card.id === 'Roach')!.models.length).toBe(1)
    g = score(g)
    expect(g.markerControl[5]).toBe('A')
    expect(g.vp).toEqual({ A: 4, B: 0 })
    expect(l.over!(g)).toBe(false)
    g = l.auto!(g)!.next(g)
    expect(l.over!(g)).toBe(true)
  })
  test('끼어들기: 한 교전에서 반응 세 번 (충격탄 → 보병 장갑 → 갑피)', async () => {
    const { chargeNeed } = await import('../../engine')
    const l = L('feelReact')
    let g = l.build!(newGame(l.config, l.units, l.cards?.()))
    const [far, near] = g.units.filter((u) => u.card.id === 'Zergling')
    const marine = () => g.units.find((u) => u.card.id === 'Marine')!
    const need = chargeNeed(g, far, marine())
    expect(need).toBeGreaterThan(6)
    expect(need).toBeLessThanOrEqual(8)
    expect(chargeNeed(g, near, marine())).toBeLessThanOrEqual(6)
    const use = () => {
      const ask = l.auto!(g)!.ask!
      expect(ask.options.length).toBe(1)
      expect('refuse' in ask.pick(g, null)).toBe(true)
      const r = ask.pick(g, ask.options[0])
      if (!('game' in r)) throw new Error('refused')
      g = { ...r.game, actSeq: (r.game.actSeq ?? 0) + 1 }
    }
    const ready = (side: 'A' | 'B') => g.cards![side].filter((c) => c.ready).map((c) => c.card.id)
    use()
    expect(ready('A')).toEqual(['Engineering Bay'])
    g = l.auto!(g)!.next(g)
    g = l.auto!(g)!.next(g)
    g = l.auto!(g)!.next(g) // 가까운 저글링 돌격
    use() // 보병 장갑
    expect(ready('A')).toEqual([])
    expect(marine().models.length).toBe(5)
    g = l.auto!(g)!.next(g)
    g = l.auto!(g)!.next(g) // 명중 굴림
    expect(g.log.some((e) => e.ko.includes('수혈'))).toBe(false)
    g = l.auto!(g)!.next(g) // 방어·회피 → 수혈
    expect(ready('B')).toEqual([])
    expect(g.log.some((e) => e.ko.includes('수혈'))).toBe(true)
    expect(g.units.find((u) => u.uid === near.uid)!.models.length).toBe(4)
    expect(l.over!(g)).toBe(false)
    g = l.auto!(g)!.next(g)
    expect(l.over!(g)).toBe(true)
  })
})
