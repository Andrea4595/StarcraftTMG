import { describe, expect, test } from 'vitest'
import { currentSupply, newGame, rollOff, seeded } from '../../engine'
import { LESSONS } from './registry'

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

describe('2장 주사위와 피해', () => {
  test('불곰은 저글링과 교전 중, 해병은 아니고 위쪽 저글링을 쏠 수 있다', async () => {
    const { DICE_LESSON } = await import('./diceLesson')
    const { isEngaged, rangedTargetProblem, weaponsFor } = await import('../../engine')
    const g = DICE_LESSON.build!(newGame(DICE_LESSON.config, DICE_LESSON.units))
    const [marine, marauder, lings, lings2] = g.units
    expect(isEngaged(g, marauder)).toBe(true)
    expect(isEngaged(g, lings2)).toBe(true)
    expect(isEngaged(g, marine)).toBe(false)
    expect(isEngaged(g, lings)).toBe(false)
    const rifle = weaponsFor(marine, 'Assault')[0]
    expect(rangedTargetProblem(g, marine, lings, rifle)).toBeFalsy()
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
