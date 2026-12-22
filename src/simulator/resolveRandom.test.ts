import { describe, expect, it } from 'vitest'
import { MISSION_CARDS } from '../data/scenario'
import { PICKABLE_THEMES, TERRAIN_THEMES, themeOf } from '../engine'
import { RANDOM, buildConfig, deploymentPresets, inviteSide, pickRandomRoster, randomRosterPool, resolveRandom, withRandomRoster, withRoster, type SetupState } from './SetupScreen'
import { RACE_DATA } from './races'
import { importRoster } from './rosterImport'
import { TUTORIAL_ROSTERS } from './tutorialRosters'
import { RANDOM_ROSTER_GROUP, RANDOM_ROSTER_INFO } from './randomRosterGroup'
import { FACTION_HEROES } from './factionHeroes'
import { rosterViolations } from '../roster/rosterValidation'
import { upgradesMissingNeeds } from '../roster/upgradeNeeds'
import { catalogSquadTierIndexes, findUnit, rosterGasCap, rosterGasTotal, rosterMineralTotal } from '../roster/rosterCalc'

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

  it('숨긴 테마(연구 시설)는 무작위로 나오지 않지만, 예전 판은 그대로 열린다', () => {
    expect(PICKABLE_THEMES.some((t) => t.id === 'lab')).toBe(false)
    for (let i = 0; i < 40; i++) expect(resolveRandom(base, () => (i + 0.5) / 40).setup.terrainTheme).not.toBe('lab')
    expect(themeOf('lab').id).toBe('lab')
    const cfg = buildConfig({ ...base, presetId: deploymentPresets('skirmish')[0].id, missionId: MISSION_CARDS[0].id, terrainTheme: 'lab' }, (id) => id)
    expect(cfg.terrainTheme).toBe('lab')
    expect(cfg.terrain?.length ?? 0).toBeGreaterThan(0)
  })

  it('직접 고른 칸은 그대로 두고 알리지 않는다', () => {
    const fixed = { ...base, presetId: deploymentPresets('skirmish')[1].id, missionId: MISSION_CARDS[1].id, terrainTheme: TERRAIN_THEMES[1].id }
    const { setup, picks } = resolveRandom(fixed, () => 0)
    expect(setup).toEqual(fixed)
    expect(picks).toEqual({})
  })

  it('무작위 로스터: 시작할 때 지금 규모의 그룹에서 골라 넣고 알려 준다', () => {
    const mine = withRoster(base, 'A', importRoster(TUTORIAL_ROSTERS.terran, 'A')!)
    const v = withRandomRoster(mine, 'B')
    expect(v.rosters?.B).toBeUndefined()
    expect(v.units.some((u) => u.side === 'B')).toBe(false)
    const { setup, picks } = resolveRandom(v, () => 0)
    const want = pickRandomRoster('skirmish', () => 0)
    expect(setup.rosters?.B?.roster.id).toBe(want.id)
    expect(setup.races.B).toBe(want.raceId)
    expect(setup.units.some((u) => u.side === 'B')).toBe(true)
    expect(setup.randomRoster?.B).toBe(false)
    // 종족을 정하면 그 종족에서만
    for (const race of ['terran', 'zerg', 'protoss'] as const) {
      for (const x of [0, 0.1, 0.5, 0.99]) {
        expect(resolveRandom(withRandomRoster(mine, 'B', race), () => x).setup.rosters?.B?.raceId).toBe(race)
      }
    }
    expect(setup.rosters?.A?.roster.id).toBe(TUTORIAL_ROSTERS.terran.id)
    expect(picks.rosters?.B?.name.ko).toBe(want.name)
    // 다시 로스터를 고르면 무작위가 풀린다
    expect(withRoster(v, 'B', importRoster(TUTORIAL_ROSTERS.zerg, 'B')!).randomRoster?.B).toBe(false)
  })
})

describe('무작위 로스터 그룹', () => {
  it('규모마다 세 종족이 모두 있다', () => {
    for (const sc of ['skirmish', 'standard'] as const) {
      expect(new Set(randomRosterPool(sc).map((r) => r.raceId))).toEqual(new Set(['terran', 'zerg', 'protoss']))
    }
  })
  it('테마 로스터는 가끔만: 규모마다 테마·고른 로스터가 다 있고, 뽑는 값이 THEME_CHANCE를 넘으면 고른 로스터', () => {
    for (const sc of ['skirmish', 'standard'] as const) {
      const pool = randomRosterPool(sc)
      expect(pool.filter((r) => RANDOM_ROSTER_INFO[r.id]?.theme).length).toBeGreaterThanOrEqual(7)
      expect(RANDOM_ROSTER_INFO[pickRandomRoster(sc, () => 0.1)!.id].theme).toBe(true)
      expect(RANDOM_ROSTER_INFO[pickRandomRoster(sc, () => 0.5)!.id].theme).toBe(false)
    }
  })
  for (const r of RANDOM_ROSTER_GROUP) {
    it(`${r.name}: 편성 규칙·한도를 지키고 시뮬레이터로 그대로 불러온다`, () => {
      const race = RACE_DATA.find((x) => x.id === r.raceId)!
      expect(rosterViolations(race, r)).toEqual([])
      // 로스터 빌더에서 고를 수 있는 분대 등급만 (9.1.6: 같은 값에 모형이 더 많은 등급이 있으면 고를 수 없다)
      for (const e of r.units.filter((x) => !x.summonedBy)) expect(catalogSquadTierIndexes(findUnit(race, e.unitId)!), e.unitId).toContain(e.squadTierIndex)
      // 선행 업그레이드 없이 쓸모없는 업그레이드는 달지 않는다 (예: 모드 변환 없는 공성전차의 성형작약탄)
      for (const e of r.units) expect(upgradesMissingNeeds(findUnit(race, e.unitId)!, e.upgradeIndexes), e.unitId).toEqual([])
      // 영웅은 진영 카드와 짝이 맞는 영웅만 (탈다림 = 알라라크 등), 영웅 칸이 있으면 꼭 하나
      const heroes = r.units.filter((e) => findUnit(race, e.unitId)?.type === 'Hero').map((e) => e.unitId)
      const allowed = FACTION_HEROES[r.factionCardId!] ?? []
      for (const h of heroes) expect(allowed, h).toContain(h)
      expect(heroes.length).toBe(allowed.length ? 1 : 0)
      expect(rosterMineralTotal(race, r)).toBeLessThanOrEqual(r.mineralCap)
      expect(rosterMineralTotal(race, r)).toBeGreaterThanOrEqual(r.mineralCap * (RANDOM_ROSTER_INFO[r.id]?.theme ? 0.85 : 0.95))
      expect(rosterGasTotal(race, r)).toBeLessThanOrEqual(rosterGasCap(r))
      const imp = importRoster(r, 'B')!
      expect(imp.units.length).toBeGreaterThan(0)
      expect(imp.skipped).toEqual([])
    })
  }
})

describe('inviteSide (친구와 대전에 들고 갈 내 쪽)', () => {
  it('직접 두는 쪽: 기본(적색 직접·청색 자동)이면 적색', () => {
    expect(inviteSide({ ...base, ai: { A: true, B: false } })).toBe('B')
    expect(inviteSide({ ...base, ai: { A: false, B: true } })).toBe('A')
    expect(inviteSide({ ...base, ai: { A: false, B: false } })).toBe('B')
  })
})
