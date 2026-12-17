import { useMemo, useState } from 'react'
import { BATTLEFIELD_CARDS, MISSION_CARDS, SCALE_LABEL, scaleForMineralCap, type EngagementScale } from '../data/scenario'
import { defaultTerrain, type GameConfig, type Side, type UnitSetup } from '../engine'
import { useLocalize, useT } from '../LangContext'
import { catalogSquadTierIndexes } from '../roster/rosterCalc'
import { RACE_DATA, supported } from './races'
import { importRoster, rosterFromShareText, savedRosters, type ImportedRoster } from './rosterImport'
import { SetupDraft } from './SetupDraft'

export { RACE_DATA }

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


export interface SetupState {
  races: Record<Side, string>
  units: UnitSetup[]
  presetId: string
  /** 기본 지형 배치를 쓸지 (벽·건물·상자·부쉬) */
  terrain?: boolean
  missionId: string
  scale: EngagementScale
  /** 자동(AI)이 맡는 쪽. 둘 다 켜면 AI 대 AI 관전 */
  ai: Record<Side, boolean>
  /** 로스터에서 불러온 쪽이면 그 로스터 (분대는 로스터 그대로라 바꾸지 않는다) */
  rosters?: Partial<Record<Side, ImportedRoster>>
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
    terrain: true,
    missionId: 'frontlines',
    scale: 'skirmish',
    ai: { A: false, B: true },
  }
}

/** 전개 카드 (5.6): 교전 규모에 맞는 면의 판 크기·마커·영향권. 적색 = B, 청색 = A */
export function deploymentPresets(scale: EngagementScale): (BoardPreset & { zones: NonNullable<GameConfig['zones']>; name: { ko: string; en: string } })[] {
  return BATTLEFIELD_CARDS.map((c) => {
    const side = c.sides[scale]
    return {
      id: `deploy:${c.id}`,
      label: { ko: `전개 카드: ${side.name.ko} ${side.width}″×${side.height}″`, en: `Deployment: ${side.name.en} ${side.width}″×${side.height}″` },
      name: side.name,
      board: { w: side.width, h: side.height },
      markers: side.markers.map(([n, x, y]) => ({ n, x, y })),
      zones: side.zones.map((z) => ({ side: z.color === 'red' ? ('B' as const) : ('A' as const), poly: z.points })),
    }
  })
}

export function buildConfig(s: SetupState, raceName: (id: string) => string): GameConfig {
  const dep = deploymentPresets(s.scale).find((p) => p.id === s.presetId)
  const preset = dep ?? BOARD_PRESETS.find((p) => p.id === s.presetId) ?? BOARD_PRESETS[0]
  const mission = MISSION_CARDS.find((m) => m.id === s.missionId)!
  const race = (id: string) => RACE_DATA.find((r) => r.id === id)!.race
  return {
    board: preset.board,
    markers: preset.markers,
    terrain: s.terrain === false ? undefined : defaultTerrain(preset.board, preset.markers),
    zones: dep?.zones,
    deployment: dep ? { id: dep.id, name: dep.name } : undefined,
    mission: { id: mission.id, name: mission.name, side: mission.sides[s.scale] },
    players: { A: { name: raceName(s.races.A), race: race(s.races.A) }, B: { name: raceName(s.races.B), race: race(s.races.B) } },
  }
}

export function SetupScreen({ value, onChange, onStart }: { value: SetupState; onChange: (v: SetupState) => void; onStart: () => void }) {
  const t = useT()
  const localize = useLocalize()
  const [adding, setAdding] = useState<Side | null>(null)
  const [linkFor, setLinkFor] = useState<Side | null>(null)
  const [linkText, setLinkText] = useState('')
  const [linkError, setLinkError] = useState(false)
  const saved = useMemo(() => savedRosters(), [])
  const [drafting, setDrafting] = useState(false)

  /** 불러온 로스터의 광물 한도로 교전 규모를 정한다 (1000 이하 국지전). 양쪽이 다르면 큰 쪽 */
  const rosterScale = (rosters: SetupState['rosters']): EngagementScale | null => {
    const caps = Object.values(rosters ?? {}).map((r) => r?.roster.mineralCap ?? 0)
    return caps.length ? scaleForMineralCap(Math.max(...caps)) : null
  }
  const applyRoster = (s: Side, r: ImportedRoster | null) => {
    if (!r) return
    const rosters = { ...value.rosters, [s]: r }
    onChange({
      ...value,
      races: { ...value.races, [s]: r.raceId },
      units: [...value.units.filter((u) => u.side !== s), ...r.units],
      rosters,
      scale: rosterScale(rosters) ?? value.scale,
    })
  }
  const pick = <T,>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)]
  const randomBoard = () => onChange({ ...value, presetId: pick(deploymentPresets(value.scale).filter((p) => p.id !== value.presetId)).id })
  const randomMission = () => onChange({ ...value, missionId: pick(MISSION_CARDS.filter((m) => m.id !== value.missionId)).id })
  const scaleFrom = rosterScale(value.rosters)
  const caps = Object.values(value.rosters ?? {}).map((r) => r?.roster.mineralCap ?? 0)
  const clearRoster = (s: Side) => {
    const rest = { ...value.rosters }
    delete rest[s]
    onChange({ ...value, units: value.units.filter((u) => u.side !== s), rosters: rest })
  }
  const loadLink = async (s: Side) => {
    const roster = await rosterFromShareText(linkText)
    const r = roster && importRoster(roster, s)
    if (!r) return setLinkError(true)
    applyRoster(s, r)
    setLinkFor(null)
    setLinkText('')
    setLinkError(false)
  }
  const raceLabel = (id: string) => t({ terran: '테란', zerg: '저그', protoss: '프로토스' }[id] ?? id, RACE_DATA.find((r) => r.id === id)?.name ?? id)

  const side = (s: Side) => {
    const race = RACE_DATA.find((r) => r.id === value.races[s])!
    const list = value.units.map((u, i) => ({ u, i })).filter(({ u }) => u.side === s)
    const fromRoster = value.rosters?.[s]
    return (
      <section className={`sim-setup-side sim-setup-side-${s}`}>
        <div className="sim-setup-side-head">
          <span className={`sim-side-dot sim-side-${s}`} />
          <b>{s === 'A' ? t('청색 플레이어 (아래)', 'Blue player (bottom)') : t('적색 플레이어 (위)', 'Red player (top)')}</b>
          <select
            disabled={!!fromRoster}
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
            <input type="checkbox" checked={value.ai[s]} onChange={(e) => onChange({ ...value, ai: { ...value.ai, [s]: e.target.checked } })} />
            {t('자동', 'AI')}
          </label>
        </div>
        <div className="sim-roster-row">
          <select
            aria-label={t('로스터 불러오기', 'Load a roster')}
            value=""
            onChange={(e) => {
              const r = saved.find((x) => x.id === e.target.value)
              if (r) applyRoster(s, importRoster(r, s))
            }}
          >
            <option value="">{fromRoster ? t('다른 로스터 불러오기', 'Load another roster') : t('로스터 불러오기', 'Load a roster')}</option>
            {saved.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} · {raceLabel(r.raceId ?? '')}
              </option>
            ))}
          </select>
          <button type="button" className="btn" onClick={() => { setLinkFor(linkFor === s ? null : s); setLinkError(false) }}>
            {t('공유 링크', 'Share link')}
          </button>
        </div>
        {linkFor === s && (
          <div className="sim-roster-link">
            <input
              type="url"
              value={linkText}
              placeholder={t('상대가 보낸 로스터 공유 링크를 붙여 넣으세요', 'Paste a roster share link')}
              onChange={(e) => { setLinkText(e.target.value); setLinkError(false) }}
            />
            <button type="button" className="btn sim-primary" disabled={!linkText.trim()} onClick={() => void loadLink(s)}>
              {t('불러오기', 'Load')}
            </button>
            {linkError && <p className="sim-bad">{t('링크를 읽지 못했어요.', 'Could not read that link.')}</p>}
          </div>
        )}
        {fromRoster && (
          <div className="sim-roster-badge">
            <span>
              {t('로스터', 'Roster')} <b>{fromRoster.name}</b> · {t('분대는 로스터 그대로예요', 'Squads as in the roster')}
            </span>
            <button type="button" className="btn" onClick={() => clearRoster(s)}>
              {t('직접 고르기', 'Pick by hand')}
            </button>
          </div>
        )}
        {fromRoster && (
          <p className="sim-note">
            {t('카드', 'Cards')}:{' '}
            {fromRoster.cards.length
              ? fromRoster.cards.map((c) => `${localize(c.name)}${c.resource ? ` (${c.resource} ${race.resourceLabel.abbr})` : ''}`).join(', ')
              : t('없음 (자원 0)', 'none (no resources)')}
          </p>
        )}
        {fromRoster && fromRoster.skipped.length > 0 && (() => {
          // 구조물(포탑·수정탑)은 전개하지 않고 전술 카드 능력으로 판에 놓는다
          const isStruct = (c: (typeof fromRoster.skipped)[number]) => c.abilities.some((a) => a.kind === 'rule' && a.id === 'Structure')
          const byCard = fromRoster.skipped.filter(isStruct)
          const left = fromRoster.skipped.filter((c) => !isStruct(c))
          return (
            <>
              {byCard.length > 0 && (
                <p className="sim-note">
                  {t('카드 능력으로 놓는 구조물 (예비 병력에서 전개하지 않아요)', 'Structures set by card abilities (not deployed from Reserves)')}: {byCard.map((c) => localize(c.name)).join(', ')}
                </p>
              )}
              {left.length > 0 && (
                <p className="sim-note">
                  {t('시뮬레이터가 아직 다루지 못해 뺀 유닛', 'Left out (not supported yet)')}: {left.map((c) => localize(c.name)).join(', ')}
                </p>
              )}
            </>
          )
        })()}
        {list.map(({ u, i }) => {
          if (fromRoster) {
            const ti = u.card.squad.findIndex((q) => u.models >= q.modelMin && u.models <= q.modelMax)
            const tier = u.card.squad[ti]
            return (
              <div key={i} className="sim-setup-unit">
                <span className="sim-setup-unit-name">{localize(u.card.name)}</span>
                <span className="sim-tier is-fixed">
                  <b>{t(`${u.models}기`, `${u.models}`)}</b>
                  <small>
                    {t('인구수', 'Supply')} {tier?.supply ?? 0}
                  </small>
                </span>
              </div>
            )
          }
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
        {fromRoster ? null : adding === s ? (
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
          '카드 데이터로 규칙을 그대로 굴려 보는 시뮬레이터예요. 양쪽 다 로스터를 불러오면 분대가 로스터 그대로 들어와요. 업그레이드, 무기 키워드, 능력, 전술 카드, 지형·시야, 전개 카드와 임무 규칙을 반영해요.',
          'A simulator that plays the rules straight from the card data. Load a roster for each side and its squads come in as built. Upgrades, weapon keywords, abilities, tactical cards, terrain and line of sight, deployment cards and mission rules apply.',
        )}
      </p>
      <div className="sim-setup-sides">
        {side('B')}
        {side('A')}
      </div>
      <section className="sim-setup-row">
        <label>
          {t('규모', 'Scale')}
          <select value={value.scale} onChange={(e) => onChange({ ...value, scale: e.target.value as EngagementScale })}>
            {(['skirmish', 'standard'] as EngagementScale[]).map((s) => (
              <option key={s} value={s}>
                {localize(SCALE_LABEL[s])}
              </option>
            ))}
          </select>
          {scaleFrom && (
            <small className="sim-setup-hint">
              {scaleFrom === value.scale
                ? t(`로스터 광물 한도 ${Math.max(...caps)}에 맞춤`, `From roster mineral cap ${Math.max(...caps)}`)
                : t(`로스터 광물 한도로는 ${localize(SCALE_LABEL[scaleFrom])}`, `Roster cap suggests ${localize(SCALE_LABEL[scaleFrom])}`)}
            </small>
          )}
        </label>
        <label>
          {t('판', 'Table')}
          <span className="sim-setup-pick">
            <select value={value.presetId} onChange={(e) => onChange({ ...value, presetId: e.target.value })}>
              {[...BOARD_PRESETS, ...deploymentPresets(value.scale)].map((p) => (
                <option key={p.id} value={p.id}>
                  {t(p.label.ko, p.label.en)}
                </option>
              ))}
            </select>
            <button type="button" className="btn sim-dice-btn" onClick={randomBoard} title={t('전장 카드 무작위', 'Random deployment')} aria-label={t('전장 카드 무작위', 'Random deployment')}>
              🎲
            </button>
          </span>
        </label>
        <label>
          {t('임무', 'Mission')}
          <span className="sim-setup-pick">
            <select value={value.missionId} onChange={(e) => onChange({ ...value, missionId: e.target.value })}>
              {MISSION_CARDS.map((m) => (
                <option key={m.id} value={m.id}>
                  {localize(m.name)}
                </option>
              ))}
            </select>
            <button type="button" className="btn sim-dice-btn" onClick={randomMission} title={t('임무 무작위', 'Random mission')} aria-label={t('임무 무작위', 'Random mission')}>
              🎲
            </button>
          </span>
        </label>
        <div className="sim-setup-field">
          <span>{t('지형', 'Terrain')}</span>
          <div className="sim-seg" role="group" aria-label={t('지형', 'Terrain')}>
            <button type="button" className={`btn ${value.terrain !== false ? 'is-on' : ''}`} aria-pressed={value.terrain !== false} onClick={() => onChange({ ...value, terrain: true })}>
              {t('지형 놓기', 'Terrain on')}
            </button>
            <button type="button" className={`btn ${value.terrain === false ? 'is-on' : ''}`} aria-pressed={value.terrain === false} onClick={() => onChange({ ...value, terrain: false })}>
              {t('빈 판', 'Open table')}
            </button>
          </div>
        </div>
        <div className="sim-setup-field">
          <span>{t('임무·전장 카드 드래프트', 'Mission & deployment draft')}</span>
          <button type="button" className="btn" onClick={() => setDrafting(true)}>
            {t('카드 드래프트 (9.2)', 'Card draft (9.2)')}
          </button>
        </div>
      </section>
      {drafting && (
        <SetupDraft
          scale={value.scale}
          names={{ A: `${raceLabel(value.races.A)} ${t('청색', 'Blue')}`, B: `${raceLabel(value.races.B)} ${t('적색', 'Red')}` }}
          ai={value.ai}
          rosterCards={{
            A: value.rosters?.A && { missions: value.rosters.A.roster.missionCardIds, battlefields: value.rosters.A.roster.battlefieldCardIds },
            B: value.rosters?.B && { missions: value.rosters.B.roster.missionCardIds, battlefields: value.rosters.B.roster.battlefieldCardIds },
          }}
          onDone={(missionId, battlefieldId) => {
            onChange({ ...value, missionId, presetId: `deploy:${battlefieldId}` })
            setDrafting(false)
          }}
          onClose={() => setDrafting(false)}
        />
      )}
      <button type="button" className="btn sim-primary sim-start" disabled={!canStart} onClick={onStart}>
        {t('게임 시작', 'Start game')}
      </button>
    </div>
  )
}
