import { describe, expect, it } from 'vitest'
import { MISSION_CARDS } from '../data/scenario'
import { TERRAIN_THEMES } from '../engine'
import { RANDOM, buildConfig, deploymentPresets, resolveRandom, type SetupState } from './SetupScreen'

const base: SetupState = {
  races: { A: 'terran', B: 'zerg' },
  units: [],
  presetId: RANDOM,
  terrainSeed: 1,
  terrainTheme: RANDOM,
  missionId: RANDOM,
  scale: 'skirmish',
  ai: { A: false, B: true },
}

describe('시작 화면 무작위', () => {
  it('판·임무·지형 테마를 시작할 때 정하고, 정한 것을 알려 준다', () => {
    const { setup, picks } = resolveRandom(base, () => 0)
    const dep = deploymentPresets('skirmish')[0]
    expect(setup.presetId).toBe(dep.id)
    expect(setup.missionId).toBe(MISSION_CARDS[0].id)
    expect(setup.terrainTheme).toBe(TERRAIN_THEMES[0].id)
    expect(picks).toEqual({ deployment: dep.name, mission: MISSION_CARDS[0].name, theme: TERRAIN_THEMES[0].name })
    // 정해진 값만 남으니 판을 만들 수 있다 (기록에도 정해진 값이 들어간다)
    expect(buildConfig(setup, (id) => id).mission?.id).toBe(MISSION_CARDS[0].id)
  })

  it('직접 고른 칸은 그대로 두고 알리지 않는다', () => {
    const fixed = { ...base, presetId: deploymentPresets('skirmish')[1].id, missionId: MISSION_CARDS[1].id, terrainTheme: TERRAIN_THEMES[1].id }
    const { setup, picks } = resolveRandom(fixed, () => 0)
    expect(setup).toEqual(fixed)
    expect(picks).toEqual({})
  })
})
