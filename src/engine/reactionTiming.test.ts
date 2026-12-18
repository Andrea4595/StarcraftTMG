/**
 * 반응형 능력을 묻는 시점 (2.7.3, 10.4, 11장 HITS X (Y)): 화면과 같은 길(applyCommand)로 명령을 넣고, 반응을 물은 순간을 기록해 본다.
 */
import { describe, expect, it } from 'vitest'
import { alarak } from '../data/protoss/units/alarak'
import { stalker } from '../data/protoss/units/stalker'
import { zealot } from '../data/protoss/units/zealot'
import { twilightTemplar } from '../data/protoss/units/twilightTemplar'
import { zergling } from '../data/zerg/units/zergling'
import { queen } from '../data/zerg/units/queen'
import { roach } from '../data/zerg/units/roach'
import { infestedMissileTurret } from '../data/zerg/units/infestedMissileTurret'
import { stukov } from '../data/zerg/units/stukov'
import { marine } from '../data/terran/units/marine'
import { marauder } from '../data/terran/units/marauder'
import { evolutionChamber } from '../data/zerg/tactical/evolutionChamber'
import { overchargedNexus } from '../data/protoss/tactical/overchargedNexus'
import { MISSION_CARDS } from '../data/scenario'
import type { UnitCard } from '../types'
import {
  abilityCmd,
  activeOptions,
  applyCommand,
  currentSupply,
  formation,
  getUnit,
  newGame,
  placeUnit,
  reactionOptions,
  seeded,
  setEngineRng,
  updateUnit,
  withStatus,
  type FlowHooks,
  type Game,
  type GameConfig,
  type ReactionOption,
  type Side,
  type Trigger,
  type UnitSetup,
} from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = { id: 'pay', resource: 1, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
function setup(units: UnitSetup[], cards: { A?: unknown[]; B?: unknown[] } = {}, phase: Game['phase'] = 'assault'): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: 'Protoss' }, B: { name: 'B', race: 'Zerg' } },
  }
  const g = newGame(config, units, { A: [...((cards.A ?? []) as never[]), PAY, PAY, PAY], B: [...((cards.B ?? []) as never[]), PAY, PAY, PAY] })
  return { ...g, phase, turn: 'A', round: 2, firstPlayer: 'A', roundAsked: 2 }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const up = (card: UnitCard, id: string) => ({ ability: card.upgrades.find((u) => u.ability.id === id)!.ability })

/** 반응을 물은 순간을 적는다. take에 든 능력은 쓴다 */
function recorder(take: string[] = []) {
  const asked: { side: Side; trig: Trigger['kind']; ids: string[]; phase: Game['phase']; destroyedOnly?: boolean; label?: string }[] = []
  const h: FlowHooks = {
    ask: async (side, trig, options: ReactionOption[], g) => {
      asked.push({
        side,
        trig: trig.kind,
        ids: options.map((o) => o.ability.id),
        phase: g.phase,
        destroyedOnly: trig.kind === 'supplyReduced' ? trig.destroyedOnly : undefined,
        label: 'roll' in trig && 'hitsOf' in trig.roll ? trig.roll.hitsOf?.en : undefined,
      })
      return options.find((o) => take.includes(o.ability.id)) ?? null
    },
  }
  return { asked, h }
}

async function withSeed<T>(seed: number, fn: () => Promise<T>): Promise<T> {
  const prev = setEngineRng(seeded(seed))
  try {
    return await fn()
  } finally {
    setEngineRng(prev)
  }
}

describe('반응 시점: 능력·카드의 명중 X(Y) (11장: 방어 굴림 8.7.4 3~4단계로)', () => {
  it('파괴의 파동 명중 4(1): 방어 굴림 전 갑피, 피해 배분 전 수혈을 묻고, 고른 반응이 반영된다', async () => {
    let g0 = setup(
      [
        { side: 'A', card: alarak, models: 1 },
        { side: 'A', card: zealot, models: 2 },
        { side: 'B', card: zergling, models: 8 },
        { side: 'B', card: queen, models: 1 },
      ],
      { B: [evolutionChamber] },
    )
    // 알라라크 능력은 가까운 아군 생체 유닛(광전사)에 피해 2를 주고 쓴다
    g0 = put(put(put(put(g0, 'A-Alarak', 15, 20), 'A-Zealot', 19, 22), 'B-Zergling', 15, 14), 'B-Queen', 18, 13)
    const o = activeOptions(g0, 'A-Alarak').find((x) => x.ability.id === 'Destruction Wave')!
    expect(o).toBeDefined()
    const { asked, h } = recorder(['Carapace'])
    const g = await withSeed(3, () => applyCommand(h, g0, abilityCmd('A', o)))
    const armour = asked.find((a) => a.trig === 'beforeArmour')
    expect(armour).toMatchObject({ side: 'B', label: 'Destruction Wave' })
    expect(armour!.ids).toContain('Carapace')
    // 갑피를 썼다: 카드가 소모됐다
    expect(g.cards!.B.find((c) => c.card.id === evolutionChamber.id)!.ready).toBe(false)
    // 갑피를 쓰지 않으면, 피해가 남을 때 배분 전에 수혈을 묻는다 (반응은 활성화마다 플레이어당 1번, 10.4)
    let checked = false
    for (let seed = 1; seed < 20 && !checked; seed++) {
      const r = recorder()
      const g2 = await withSeed(seed, () => applyCommand(r.h, g0, abilityCmd('A', o)))
      if (getUnit(g2, 'B-Zergling').models.length === 8 && getUnit(g2, 'B-Zergling').damage === 0 && !r.asked.some((a) => a.trig === 'damage')) continue
      expect(r.asked.map((a) => a.trig)).toEqual(['beforeArmour', 'damage'])
      expect(r.asked[1].ids).toContain('Transfusion')
      checked = true
    }
    expect(checked).toBe(true)
    // 명령이 끝나면 쌓아 둔 것이 없다
    expect(g.pendingHits).toBeUndefined()
    expect(g.deferHits).toBeUndefined()
  })

  it('명령 밖(테스트·AI 미리 보기)에서는 예전처럼 바로 굴린다', () => {
    let g0 = setup([{ side: 'A', card: alarak, models: 1 }, { side: 'A', card: zealot, models: 2 }, { side: 'B', card: zergling, models: 8 }], {})
    g0 = put(put(put(g0, 'A-Alarak', 15, 20), 'A-Zealot', 19, 22), 'B-Zergling', 15, 14)
    const o = activeOptions(g0, 'A-Alarak').find((x) => x.ability.id === 'Destruction Wave')!
    const g = o.apply(g0)
    expect(g.pendingHits).toBeUndefined()
    expect(g.log.some((l) => l.en.startsWith('Destruction Wave'))).toBe(true)
  })

  it('공세 단계 종료 시 부식성 담즙: 공세 단계로 보고 갑피를 묻는다', async () => {
    let g0 = setup([{ side: 'A', card: stalker, models: 1 }, { side: 'B', card: roach, models: 2 }], { B: [evolutionChamber] })
    g0 = put(put(g0, 'A-Stalker', 15, 14), 'B-Roach', 15, 24)
    // 바퀴 자리에 담즙 토큰 (누가 놓았든 1″ 안 유닛이 맞는다). B는 이미 패스, A가 패스하면 공세 단계가 끝난다
    g0 = { ...g0, passed: ['B'], tokens: [{ kind: 'corrosiveBile', side: 'A', x: 15, y: 24, owner: 'A-Stalker', aoe: 1 }] }
    const { asked, h } = recorder()
    const g = await withSeed(5, () => applyCommand(h, g0, { t: 'pass', side: 'A' }))
    expect(g.phase).toBe('combat')
    const armour = asked.find((a) => a.trig === 'beforeArmour')
    expect(armour).toMatchObject({ side: 'B', phase: 'assault', label: 'Corrosive Bile' })
    expect(armour!.ids).toContain('Carapace')
    expect(g.log.some((l) => l.en.startsWith('Corrosive Bile: Roach HITS 5 (1)'))).toBe(true)
  })
})

describe('반응 시점: 인구수 감소·파괴', () => {
  it('감염: 인구수 0인 감염 유닛(해병 1기)이 파괴돼도 묻는다', async () => {
    const mk = () => {
      let g0 = setup(
        [
          { side: 'A', card: roach, models: 3 },
          { side: 'A', card: infestedMissileTurret, models: 1 },
          { side: 'B', card: marine, models: 1 },
          { side: 'B', card: marauder, models: 2 },
        ],
        {},
      )
      g0 = put(put(put(put(g0, 'A-Roach', 15, 17), 'A-Infested Missile Turret', 24, 20), 'B-Marine', 15, 12), 'B-Marauder', 20, 10)
      const m = getUnit(g0, 'B-Marine')
      return updateUnit(g0, 'B-Marine', { statuses: withStatus(m, 'INFESTATION', true), damage: m.card.stat.hp - 1 })
    }
    expect(currentSupply(getUnit(mk(), 'B-Marine'))).toBe(0)
    const w = roach.abilities.find((a) => a.kind === 'weapon' && a.stat.rng !== 'E')!
    // 한 번이라도 맞으면 파괴된다: 맞은 시드를 찾는다
    for (let seed = 1; seed < 30; seed++) {
      const { asked, h } = recorder()
      const g = await withSeed(seed, () => applyCommand(h, mk(), { t: 'attack', side: 'A', unit: 'A-Roach', target: 'B-Marine', weapon: w.id, kind: 'ranged' }))
      if (getUnit(g, 'B-Marine').models.length) continue
      const at = asked.find((a) => a.trig === 'supplyReduced')
      expect(at).toMatchObject({ side: 'A', destroyedOnly: true })
      expect(at!.ids).toContain('Infestation')
      return
    }
    throw new Error('no seed destroyed the marine')
  })

  it('칼라를 통해·혈석·유혈 추적: 인구수가 줄지 않은 파괴(인구수 0)에는 묻지 않는다', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'A', card: twilightTemplar, models: 1 }, { side: 'B', card: marine, models: 1 }], {})
    g = put(put(put(g, 'A-Zealot', 15, 20), 'A-' + twilightTemplar.id, 18, 20), 'B-Marine', 15, 5)
    g = { ...g, cards: { ...g.cards!, A: g.cards!.A.map((c, i) => (i === 0 ? { ...c, ready: false } : c)) } }
    const reduced = reactionOptions(g, 'A', { kind: 'supplyReduced', unit: 'A-Zealot' }).map((o) => o.ability.id)
    expect(reduced).toContain('Bound by the Khala')
    const only = reactionOptions(g, 'A', { kind: 'supplyReduced', unit: 'A-Zealot', destroyedOnly: true }).map((o) => o.ability.id)
    expect(only).not.toContain('Bound by the Khala')
    // 유닛이 통째로 파괴되면 마지막 자리로 8″를 잰다
    const z = getUnit(g, 'A-Zealot')
    const gone = updateUnit(g, 'A-Zealot', { models: [], lastModels: z.models })
    expect(reactionOptions(gone, 'A', { kind: 'supplyReduced', unit: 'A-Zealot' }).map((o) => o.ability.id)).toContain('Bound by the Khala')
  })
})

describe('반응 시점: 감염체 폭발', () => {
  it('피해(2)로 파괴된 감염 유닛에 감염을 묻고(아직 감염 상태), 살아남은 유닛은 그 뒤 감염이 풀린다', async () => {
    let g0 = setup(
      [
        { side: 'A', card: stukov, models: 1 },
        { side: 'A', card: infestedMissileTurret, models: 1 },
        { side: 'B', card: marine, models: 1 },
        { side: 'B', card: marauder, models: 2 },
        { side: 'B', card: stalker, models: 1 },
      ],
      {},
    )
    g0 = put(put(put(put(put(g0, 'A-Stukov', 15, 26), 'A-Infested Missile Turret', 24, 20), 'B-Marine', 15, 12), 'B-Marauder', 20, 10), 'B-Stalker', 10, 12)
    for (const uid of ['B-Marine', 'B-Marauder']) g0 = updateUnit(g0, uid, { statuses: withStatus(getUnit(g0, uid), 'INFESTATION', true) })
    g0 = updateUnit(g0, 'B-Marine', { damage: getUnit(g0, 'B-Marine').card.stat.hp - 1 })
    const o = activeOptions(g0, 'A-Stukov').find((x) => x.ability.id === 'Bio-Kill Switch')!
    expect(o).toBeDefined()
    const { asked, h } = recorder(['Infestation'])
    const g = await applyCommand(h, g0, abilityCmd('A', o))
    expect(getUnit(g, 'B-Marine').models.length).toBe(0)
    const at = asked.find((a) => a.trig === 'supplyReduced' && a.side === 'A')
    expect(at!.ids).toContain('Infestation')
    expect(getUnit(g, 'B-Stalker').statuses ?? []).toContain('INFESTATION')
    const mar = getUnit(g, 'B-Marauder')
    expect(mar.damage).toBe(2)
    expect(mar.statuses ?? []).not.toContain('INFESTATION')
  })
})

describe('반응 시점: 광자 과충전은 들어온 즉시', () => {
  it('잠복 기습 전개 직후 (활성화를 마치기 전) 묻고, 기록은 전개 → 명중 순서', async () => {
    let g0 = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'B', card: roach, models: 2, upgrades: [up(roach, 'Burrow Ambush')] }], { A: [overchargedNexus] }, 'movement')
    g0 = { ...put(g0, 'A-Zealot', 15, 26), turn: 'B' }
    const r = getUnit(g0, 'B-Roach')
    const models = r.models.map((m, i) => ({ ...m, x: 14 + i * 2, y: 12 }))
    const { asked, h } = recorder(['Photon Overcharge'])
    const g = await withSeed(2, () => applyCommand(h, g0, { t: 'deploy', side: 'B', unit: 'B-Roach', models, route: { kind: 'ambush' } }))
    expect(asked[0]).toMatchObject({ side: 'A', trig: 'entered' })
    expect(asked[0].ids).toContain('Photon Overcharge')
    const i = g.log.findIndex((l) => l.en.startsWith('Roach deploys'))
    const j = g.log.findIndex((l) => l.en.startsWith('Photon Overcharge'))
    expect(i).toBeGreaterThanOrEqual(0)
    expect(j).toBeGreaterThan(i)
    // 아직 활성화를 마치지 않았다
    expect(getUnit(g, 'B-Roach').activated).toBe(false)
  })
})
