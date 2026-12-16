import { useState } from 'react'
import type { RaceData, UnitCard } from '../types'
import { terran } from '../data/terran'
import { zerg } from '../data/zerg'
import { protoss } from '../data/protoss'
import { MISSION_CARDS, SCALE_LABEL, type EngagementScale } from '../data/scenario'
import type { GameConfig, Side, UnitSetup } from '../engine'
import { useLocalize, useT } from '../LangContext'
import { catalogSquadTierIndexes } from '../roster/rosterCalc'

export const RACE_DATA: RaceData[] = [terran, zerg, protoss]

export interface BoardPreset {
  id: string
  label: { ko: string; en: string }
  board: { w: number; h: number }
  markers: GameConfig['markers']
}

export const BOARD_PRESETS: BoardPreset[] = [
  { id: 'small', label: { ko: '작은 판 24″×16″ · 마커 1개', en: 'Small 24″×16″ · 1 marker' }, board: { w: 24, h: 16 }, markers: [{ n: 5, x: 12, y: 8 }] },
  {
    id: 'skirmish',
    label: { ko: '국지전 36″×36″ · 마커 3개', en: 'Skirmish 36″×36″ · 3 markers' },
    board: { w: 36, h: 36 },
    markers: [
      { n: 1, x: 8, y: 18 },
      { n: 5, x: 18, y: 18 },
      { n: 2, x: 28, y: 18 },
    ],
  },
  {
    id: 'standard',
    label: { ko: '정규전 54″×36″ · 마커 5개', en: 'Standard 54″×36″ · 5 markers' },
    board: { w: 54, h: 36 },
    markers: [
      { n: 1, x: 12, y: 12 },
      { n: 2, x: 42, y: 12 },
      { n: 5, x: 27, y: 18 },
      { n: 4, x: 12, y: 24 },
      { n: 3, x: 42, y: 24 },
    ],
  },
]

/** 이 엔진이 아직 다루는 유닛: 원형 베이스 */
const supported = (c: UnitCard) => c.baseSize.shape !== 'cross' && c.stat.spd !== null


export interface SetupState {
  races: Record<Side, string>
  units: UnitSetup[]
  presetId: string
  missionId: string
  scale: EngagementScale
  aiSide: Side | null
}

const byId = (race: string, id: string) => RACE_DATA.find((r) => r.id === race)!.units.find((u) => u.id === id)!

export function defaultSetup(): SetupState {
  return {
    races: { A: 'terran', B: 'zerg' },
    units: [
      { side: 'A', card: byId('terran', 'Marine'), models: 6 },
      { side: 'A', card: byId('terran', 'Marauder'), models: 2 },
      { side: 'B', card: byId('zerg', 'Zergling'), models: 12 },
      { side: 'B', card: byId('zerg', 'Roach'), models: 3 },
    ],
    presetId: 'small',
    missionId: 'frontlines',
    scale: 'skirmish',
    aiSide: 'B',
  }
}

export function buildConfig(s: SetupState, raceName: (id: string) => string): GameConfig {
  const preset = BOARD_PRESETS.find((p) => p.id === s.presetId)!
  const mission = MISSION_CARDS.find((m) => m.id === s.missionId)!
  const race = (id: string) => RACE_DATA.find((r) => r.id === id)!.race
  return {
    board: preset.board,
    markers: preset.markers,
    mission: { id: mission.id, name: mission.name, side: mission.sides[s.scale] },
    players: { A: { name: raceName(s.races.A), race: race(s.races.A) }, B: { name: raceName(s.races.B), race: race(s.races.B) } },
  }
}

export function SetupScreen({ value, onChange, onStart }: { value: SetupState; onChange: (v: SetupState) => void; onStart: () => void }) {
  const t = useT()
  const localize = useLocalize()
  const [adding, setAdding] = useState<Side | null>(null)
  const raceLabel = (id: string) => t({ terran: '테란', zerg: '저그', protoss: '프로토스' }[id] ?? id, RACE_DATA.find((r) => r.id === id)?.name ?? id)

  const side = (s: Side) => {
    const race = RACE_DATA.find((r) => r.id === value.races[s])!
    const list = value.units.map((u, i) => ({ u, i })).filter(({ u }) => u.side === s)
    return (
      <section className={`sim-setup-side sim-setup-side-${s}`}>
        <div className="sim-setup-side-head">
          <span className={`sim-side-dot sim-side-${s}`} />
          <b>{s === 'A' ? t('아래쪽 (A)', 'Bottom (A)') : t('위쪽 (B)', 'Top (B)')}</b>
          <select
            value={value.races[s]}
            onChange={(e) =>
              onChange({ ...value, races: { ...value.races, [s]: e.target.value }, units: value.units.filter((u) => u.side !== s) })
            }
          >
            {RACE_DATA.map((r) => (
              <option key={r.id} value={r.id}>
                {raceLabel(r.id)}
              </option>
            ))}
          </select>
          <label className="sim-ai-toggle">
            <input type="checkbox" checked={value.aiSide === s} onChange={(e) => onChange({ ...value, aiSide: e.target.checked ? s : value.aiSide === s ? null : value.aiSide })} />
            {t('자동', 'AI')}
          </label>
        </div>
        {list.map(({ u, i }) => {
          return (
            <div key={i} className="sim-setup-unit">
              <span className="sim-setup-unit-name">{localize(u.card.name)}</span>
              <div className="sim-tiers" role="group" aria-label={t('분대 규모', 'Squad size')}>
                {catalogSquadTierIndexes(u.card).map((ti) => {
                  const tier = u.card.squad[ti]
                  const on = u.models === tier.modelMax
                  return (
                    <button
                      key={ti}
                      type="button"
                      className={`btn sim-tier${on ? ' is-on' : ''}`}
                      aria-pressed={on}
                      onClick={() => onChange({ ...value, units: value.units.map((x, j) => (j === i ? { ...x, models: tier.modelMax } : x)) })}
                    >
                      <b>{t(`${tier.modelMax}기`, `${tier.modelMax}`)}</b>
                      <small>
                        {t('인구수', 'Supply')} {tier.supply} · {tier.pts}
                      </small>
                    </button>
                  )
                })}
              </div>
              <button type="button" className="btn sim-remove" onClick={() => onChange({ ...value, units: value.units.filter((_, j) => j !== i) })} aria-label={t('빼기', 'Remove')}>
                ✕
              </button>
            </div>
          )
        })}
        {adding === s ? (
          <div className="sim-setup-picker">
            {race.units.filter(supported).map((c) => (
              <button
                key={c.id}
                type="button"
                className="btn"
                onClick={() => {
                  onChange({ ...value, units: [...value.units, { side: s, card: c, models: c.squad[catalogSquadTierIndexes(c)[0]].modelMax }] })
                  setAdding(null)
                }}
              >
                {localize(c.name)}
              </button>
            ))}
            <button type="button" className="btn" onClick={() => setAdding(null)}>
              {t('닫기', 'Close')}
            </button>
          </div>
        ) : (
          <button type="button" className="btn sim-add" onClick={() => setAdding(s)}>
            + {t('유닛 추가', 'Add unit')}
          </button>
        )}
      </section>
    )
  }

  const canStart = value.units.some((u) => u.side === 'A') && value.units.some((u) => u.side === 'B')
  return (
    <div className="sim-setup">
      <p className="sim-setup-intro">
        {t(
          '카드 데이터로 규칙을 그대로 굴려 보는 시뮬레이터예요. 지형·시야·전술 카드·능력 문장은 아직 처리하지 않고, 원형 베이스 유닛만 고를 수 있어요.',
          'A simulator that plays the rules straight from the card data. Terrain, line of sight, tactical cards and ability text are not handled yet; only round-base units are available.',
        )}
      </p>
      <div className="sim-setup-sides">
        {side('B')}
        {side('A')}
      </div>
      <section className="sim-setup-row">
        <label>
          {t('판', 'Table')}
          <select value={value.presetId} onChange={(e) => onChange({ ...value, presetId: e.target.value })}>
            {BOARD_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {t(p.label.ko, p.label.en)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('임무', 'Mission')}
          <select value={value.missionId} onChange={(e) => onChange({ ...value, missionId: e.target.value })}>
            {MISSION_CARDS.map((m) => (
              <option key={m.id} value={m.id}>
                {localize(m.name)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('규모', 'Scale')}
          <select value={value.scale} onChange={(e) => onChange({ ...value, scale: e.target.value as EngagementScale })}>
            {(['skirmish', 'standard'] as EngagementScale[]).map((s) => (
              <option key={s} value={s}>
                {localize(SCALE_LABEL[s])}
              </option>
            ))}
          </select>
        </label>
      </section>
      <button type="button" className="btn sim-primary sim-start" disabled={!canStart} onClick={onStart}>
        {t('게임 시작', 'Start game')}
      </button>
    </div>
  )
}
