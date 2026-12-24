import { useMemo, useState, type CSSProperties } from 'react'
import { Monitor } from 'lucide-react'
import { BATTLEFIELD_CARDS, MISSION_CARDS, SCALE_LABEL, scaleForMineralCap, type EngagementScale } from '../data/scenario'
import { markerColor, MARKER_R, terrainLayout, themeOf, TERRAIN_THEMES, PICKABLE_THEMES, type TerrainThemeId, type GameConfig, type Side, type UnitSetup } from '../engine'
import { TerrainArt, TerrainGround, useTerrainArtId } from './TerrainArt'
import { useLocalize, useT } from '../LangContext'
import type { Roster } from '../types'
import { ScenarioDetailModal, type ScenarioDetail } from '../roster/components/ScenarioCardsSection'
import { MissionStats, ScenarioText } from '../roster/components/ScenarioViews'
import { MissionIcon } from '../roster/components/scenarioIcons'
import { RACE_DATA } from './races'
import { importRoster, rosterFromShareText, savedRosters, type ImportedRoster } from './rosterImport'
import { SetupDraft } from './SetupDraft'
import { TUTORIAL_ROSTERS } from './tutorialRosters'
import { RANDOM_ROSTER_GROUP, RANDOM_ROSTER_INFO } from './randomRosterGroup'
import { SetupRosterSheet } from './SetupRoster'
import { Modal } from '../components/Modal'
import { RosterPickList } from '../roster/components/RosterListModal'
import { listedRosters, sharedRosters } from '../roster/opponent'
import { RACE_THEME_COLORS } from '../roster/raceThemeColor'
import { sideColors } from './factionColors'
import '../roster/scenario.css'
import '../roster/rosterManage.css'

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
  /** 판 (전장 카드). RANDOM이면 게임을 시작할 때 정한다 */
  presetId: string
  /** 지형 배치 시드: 판마다 다른 지형 (게임을 시작할 때마다 새로 뽑는다) */
  terrainSeed: number
  /** 지형 테마. 'random'(또는 없음)이면 게임을 시작할 때 정한다 */
  terrainTheme?: TerrainThemeId | 'random'
  /** 임무. RANDOM이면 게임을 시작할 때 정한다 */
  missionId: string
  scale: EngagementScale
  /** 자동(AI)이 맡는 쪽. 둘 다 켜면 AI 대 AI 관전 */
  ai: Record<Side, boolean>
  /** 각 쪽이 불러온 로스터 (분대는 로스터 그대로) */
  rosters?: Partial<Record<Side, ImportedRoster>>
  /** '무작위' 로스터로 둔 쪽: 게임을 시작할 때 무작위 로스터 그룹(지금 규모)에서 하나 고른다 */
  randomRoster?: Partial<Record<Side, RandomRosterRace | boolean>>
}

export const newTerrainSeed = () => Math.floor(Math.random() * 2 ** 31)
/** 시작 화면의 '무작위' 값: 판·임무·지형 테마를 게임을 시작할 때 정한다 */
export const RANDOM = 'random'
const isRandomTheme = (s: Pick<SetupState, 'terrainTheme'>) => !s.terrainTheme || s.terrainTheme === RANDOM
/** 이번 판 지형 테마: 무작위면 지형 시드로 정한다 (시작 전 미리 보기 대신 resolveRandom이 정한 값을 쓴다) */
export const themeFor = (s: Pick<SetupState, 'terrainTheme' | 'terrainSeed'>): TerrainThemeId =>
  s.terrainTheme && s.terrainTheme !== 'random' ? themeOf(s.terrainTheme).id : TERRAIN_THEMES[(s.terrainSeed >>> 3) % TERRAIN_THEMES.length].id

type Named = { ko: string; en: string }
/** 게임을 시작할 때 무작위로 정해진 것 (시작 직후 보여 준다) */
export interface RandomPicks {
  deployment?: Named
  mission?: Named
  theme?: Named
  /** 무작위로 정해진 로스터 (이름에 광물 한도가 붙어 있다) */
  rosters?: Partial<Record<Side, { name: Named; theme: boolean; faction?: Named }>>
}

/** 무작위 로스터를 어느 종족에서: 'any' = 모든 종족 */
export type RandomRosterRace = 'any' | 'terran' | 'zerg' | 'protoss'
export const RANDOM_ROSTER_RACES: RandomRosterRace[] = ['any', 'terran', 'zerg', 'protoss']
/** 이 쪽의 무작위 로스터 설정 (예전 저장값 true = 모든 종족). 무작위가 아니면 null */
export const randomRaceOf = (v: SetupState, s: Side): RandomRosterRace | null => {
  const x = v.randomRoster?.[s]
  return !x || v.rosters?.[s] ? null : x === true ? 'any' : x
}

/** 이 규모(국지전 = 1000, 정규전 = 2000)·종족의 무작위 로스터 그룹 */
export const randomRosterPool = (scale: EngagementScale, race: RandomRosterRace = 'any'): Roster[] =>
  RANDOM_ROSTER_GROUP.filter((r) => scaleForMineralCap(r.mineralCap) === scale && (race === 'any' || r.raceId === race))

/** 극단적인 테마 로스터(저글링만, 궤멸충만 등)가 나올 확률. 나머지는 유닛이 고르게 섞인 로스터 */
export const THEME_CHANCE = 0.25

/** 무작위 로스터 하나: 가끔(THEME_CHANCE) 테마 로스터, 보통은 고른 로스터 */
export function pickRandomRoster(scale: EngagementScale, rand: () => number = Math.random, race: RandomRosterRace = 'any'): Roster {
  const pool = randomRosterPool(scale, race)
  const themed = pool.filter((r) => RANDOM_ROSTER_INFO[r.id]?.theme)
  const plain = pool.filter((r) => !RANDOM_ROSTER_INFO[r.id]?.theme)
  const from = themed.length && (!plain.length || rand() < THEME_CHANCE) ? themed : plain
  return from[Math.floor(rand() * from.length)]
}

/** 이 쪽 로스터를 '무작위'로: 불러온 로스터를 비우고 시작할 때 정한다 */
export function withRandomRoster(v: SetupState, s: Side, race: RandomRosterRace = 'any'): SetupState {
  const rosters = { ...v.rosters }
  delete rosters[s]
  return { ...v, units: v.units.filter((u) => u.side !== s), rosters, randomRoster: { ...v.randomRoster, [s]: race } }
}

/**
 * 무작위로 둔 판·임무·지형 테마를 지금 정한다. 돌려준 설정은 모두 정해진 값이라
 * 판 기록(멀티 플레이·리플레이)에는 정해진 결과가 남는다.
 */
export function resolveRandom(s: SetupState, rand: () => number = Math.random): { setup: SetupState; picks: RandomPicks } {
  const one = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)]
  const picks: RandomPicks = {}
  let out = s
  for (const side of ['A', 'B'] as Side[]) {
    const race = randomRaceOf(s, side)
    if (!race) continue
    const roster = pickRandomRoster(s.scale, rand, race)
    const imp = importRoster(roster, side)
    if (!imp) continue
    out = withRoster(out, side, imp)
    const info = RANDOM_ROSTER_INFO[roster.id]
    const faction = RACE_DATA.find((r) => r.id === roster.raceId)?.factionCards.find((c) => c.id === roster.factionCardId)?.name
    picks.rosters = { ...picks.rosters, [side]: { name: { ko: roster.name, en: info?.en ?? roster.name }, theme: !!info?.theme, faction } }
  }
  if (s.presetId === RANDOM) {
    const dep = one(deploymentPresets(s.scale))
    out = { ...out, presetId: dep.id }
    picks.deployment = dep.name
  }
  if (s.missionId === RANDOM) {
    const m = one(MISSION_CARDS)
    out = { ...out, missionId: m.id }
    picks.mission = m.name
  }
  if (isRandomTheme(s)) {
    const th = one(PICKABLE_THEMES)
    out = { ...out, terrainTheme: th.id }
    picks.theme = th.name
  }
  return { setup: out, picks }
}

/** 처음 열면 이 기기에 저장된 로스터를 최근 것부터 양쪽에 넣어 둔다.
 *  내 쪽은 왼쪽(넓은 화면)·위(좁은 화면)에 오는 적색: 가장 최근 로스터를 넣고 직접 둔다. 오른쪽 청색이 자동.
 *  vsId: 로스터 앱의 '시뮬레이터에서 AI 상대로'로 열었을 때 자동(청색) 쪽에 넣을 로스터 (보통 공유받은 로스터) */
export function defaultSetup(vsId?: string | null): SetupState {
  const all = savedRosters()
  const saved = listedRosters(all)
  const vs = vsId ? all.find((r) => r.id === vsId) : undefined
  const base: SetupState = {
    races: { A: 'terran', B: 'zerg' },
    units: [],
    presetId: RANDOM,
    terrainSeed: newTerrainSeed(),
    missionId: RANDOM,
    terrainTheme: RANDOM,
    scale: 'skirmish',
    ai: { A: true, B: false },
    rosters: {},
  }
  const pairs: [Side, Roster | undefined][] = [
    ['B', saved.find((r) => r.id !== vs?.id) ?? saved[0]],
    ['A', vs ?? saved[1] ?? saved[0]],
  ]
  return pairs.reduce((s, [side, r]) => {
    const imp = r && importRoster(r, side)
    return imp ? withRoster(s, side, imp) : s
  }, base)
}

/** 불러온 로스터의 광물 한도로 교전 규모를 정한다 (1000 이하 국지전). 양쪽이 다르면 큰 쪽 */
function rosterScale(rosters: SetupState['rosters']): EngagementScale | null {
  const caps = Object.values(rosters ?? {}).map((r) => r?.roster.mineralCap ?? 0)
  return caps.length ? scaleForMineralCap(Math.max(...caps)) : null
}

export function withRoster(v: SetupState, s: Side, r: ImportedRoster): SetupState {
  const rosters = { ...v.rosters, [s]: r }
  const scale = rosterScale(rosters) ?? v.scale
  const randomRoster = v.randomRoster?.[s] ? { ...v.randomRoster, [s]: false } : v.randomRoster
  return { ...v, races: { ...v.races, [s]: r.raceId }, units: [...v.units.filter((u) => u.side !== s), ...r.units], rosters, scale, randomRoster }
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
    ...(() => {
      const lay = terrainLayout(preset.board, preset.markers, s.terrainSeed, themeFor(s), dep?.zones)
      return { terrain: lay.terrain, roads: lay.roads.length ? lay.roads : undefined }
    })(),
    terrainTheme: themeFor(s),
    zones: dep?.zones,
    deployment: dep ? { id: dep.id, name: dep.name } : undefined,
    mission: { id: mission.id, name: mission.name, side: mission.sides[s.scale] },
    players: { A: { name: raceName(s.races.A), race: race(s.races.A) }, B: { name: raceName(s.races.B), race: race(s.races.B) } },
  }
}


/** 플레이어 색 = 진영 카드 색 (협동전 팀 색, factionColors.ts). 둘이 비슷하면 적색(B) 쪽을 바꾼다 */
export function sideColorVars(races: Record<Side, string>, factions?: Partial<Record<Side, string | null>>): CSSProperties {
  const { A: a, B: b } = sideColors(races, factions)
  return { '--sim-A': a, '--sim-B': b, '--sim-A-bg': `${a}22`, '--sim-B-bg': `${b}22` } as CSSProperties
}

/** 불러온 로스터의 진영 카드 id (없으면 종족 색) */
export const setupFactions = (s: Pick<SetupState, 'rosters'>): Partial<Record<Side, string | null>> => ({
  A: s.rosters?.A?.roster.factionCardId,
  B: s.rosters?.B?.roster.factionCardId,
})

/** 판 미리 보기: 실제 지도와 같은 테마 색·지형 모양, 플레이어 색 영향권, 친화도 색 마커 */
export function BoardPreview({ value }: { value: SetupState }) {
  const artId = useTerrainArtId()
  // 무작위 판은 아직 모르니 빈 판(?)만, 무작위 테마는 지형 없이 판·영향권·마커만 그린다
  if (value.presetId === RANDOM) {
    return (
      <svg className="sim-preview-map sim-preview-unknown" viewBox="-0.5 -0.5 37 25" role="img">
        <rect className="sim-field sim-preview-table" x={0} y={0} width={36} height={24} />
        <text className="sim-preview-unknown-mark" x={18} y={15.5} textAnchor="middle">
          ?
        </text>
      </svg>
    )
  }
  const known = { ...value, missionId: value.missionId === RANDOM ? MISSION_CARDS[0].id : value.missionId }
  const full = buildConfig(known, (id) => id)
  const cfg = isRandomTheme(value) ? { ...full, terrain: [], roads: undefined, terrainTheme: undefined } : full
  const { w, h } = cfg.board
  const pts = (ps: { x: number; y: number }[]) => ps.map((p) => `${p.x},${p.y}`).join(' ')
  return (
    <svg className={`sim-preview-map sim-theme-${cfg.terrainTheme ?? 'lostTemple'}`} style={sideColorVars(value.races, setupFactions(value))} viewBox={`-0.5 -0.5 ${w + 1} ${h + 1}`} role="img">
      <rect className="sim-field sim-preview-table" x={0} y={0} width={w} height={h} />
      <TerrainGround w={w} h={h} id={artId} />
      {(cfg.roads ?? []).map((r, i) => (
        <polygon key={`road${i}`} className="sim-road" points={pts(r)} />
      ))}
      <TerrainArt terrain={cfg.terrain ?? []} id={artId} theme={cfg.terrainTheme ?? 'lostTemple'} />
      {(cfg.zones ?? []).map((z, i) => (
        <polygon key={i} className={`sim-zone sim-zone-${z.side}`} points={z.poly.map(([x, y]) => `${x},${y}`).join(' ')} />
      ))}
      {!cfg.zones && (
        <>
          <rect className="sim-zone sim-zone-B" x={0} y={0} width={w} height={1} />
          <rect className="sim-zone sim-zone-A" x={0} y={h - 1} width={w} height={1} />
        </>
      )}
      {cfg.markers.map((m) => (
        <g key={m.n}>
          <circle className={`sim-marker sim-marker-${markerColor(m.n)}`} cx={m.x} cy={m.y} r={MARKER_R * 1.3} strokeWidth={0.15} />
          <text className={`sim-marker-label sim-marker-label-${markerColor(m.n)} sim-preview-marker-label`} x={m.x} y={m.y + 0.4} textAnchor="middle">
            {m.n}
          </text>
        </g>
      ))}
    </svg>
  )
}

/** 친구와 대전에 들고 갈 내 쪽: 직접 두는 쪽 (둘 다면 왼쪽 적색). 방에서는 늘 청색(아래)으로 앉는다 */
export function inviteSide(s: SetupState): Side {
  if (!s.ai.B) return 'B'
  if (!s.ai.A) return 'A'
  return 'B'
}

/** 연습 로스터로 바로 한 판: 내 종족은 청색(아래), 상대 종족은 적색(위)·AI. 판·임무·지형은 지금 고른 그대로 */
export function quickSetup(v: SetupState, mine: 'terran' | 'zerg'): SetupState {
  const other = mine === 'terran' ? 'zerg' : 'terran'
  // 처음 하는 사람용: 임무는 튜토리얼에서 배운 최전선으로 고정 (유물 사냥 같은 특수 임무가 걸리지 않게)
  const base: SetupState = { ...v, units: [], rosters: {}, randomRoster: {}, ai: { A: false, B: true }, missionId: 'frontlines' }
  const a = importRoster(TUTORIAL_ROSTERS[mine], 'A')!
  const b = importRoster(TUTORIAL_ROSTERS[other], 'B')!
  return withRoster(withRoster(base, 'A', a), 'B', b)
}

export function SetupScreen({
  value,
  onChange,
  onStart,
  onInvite,
}: {
  value: SetupState
  onChange: (v: SetupState) => void
  onStart: (v?: SetupState) => void
  /** 친구와 대전: 청색 로스터로 방을 만들고 링크를 보낸다 */
  onInvite?: () => void
}) {
  const t = useT()
  const localize = useLocalize()
  const [linkFor, setLinkFor] = useState<Side | null>(null)
  const [linkText, setLinkText] = useState('')
  const [linkError, setLinkError] = useState(false)
  const saved = useMemo(() => listedRosters(savedRosters()), [])
  const shared = useMemo(() => sharedRosters(savedRosters()), [])
  const [drafting, setDrafting] = useState(false)
  const [detail, setDetail] = useState<ScenarioDetail | null>(null)
  const [picking, setPicking] = useState<Side | null>(null)
  // 좁은 화면: 로스터 내용은 접어 두고 요약만 (넓은 화면은 CSS가 늘 펼친다)
  const [sheetOpen, setSheetOpen] = useState<Record<Side, boolean>>({ A: false, B: false })
  const randomTheme = isRandomTheme(value)
  const theme = randomTheme ? null : themeOf(themeFor(value))

  const applyRoster = (s: Side, r: ImportedRoster | null) => r && onChange(withRoster(value, s, r))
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
  const randomLabelOf = (rc: RandomRosterRace) =>
    rc === 'any' ? t('🎲 무작위 로스터', '🎲 Random roster') : t(`🎲 무작위 ${raceLabel(rc)}`, `🎲 Random ${raceLabel(rc)}`)

  const side = (s: Side) => {
    const fromRoster = value.rosters?.[s]
    const randomRace = randomRaceOf(value, s)
    const random = !!randomRace
    const race = RACE_DATA.find((r) => r.id === fromRoster?.raceId)
    // 구조물(포탑·수정탑)은 카드 능력으로 놓으니 빠진 유닛이 아니다
    const left = (fromRoster?.skipped ?? []).filter((c) => !c.abilities.some((a) => a.kind === 'rule' && a.id === 'Structure'))
    return (
      <section className={`sim-setup-side sim-setup-side-${s}`}>
        <div className="sim-setup-side-head">
          <span className={`sim-side-dot sim-side-${s}`} />
          <b>{s === 'A' ? t('청색 (아래)', 'Blue (bottom)') : t('적색 (위)', 'Red (top)')}</b>
          <button
            type="button"
            className={`btn sim-ai-btn${value.ai[s] ? ' is-on' : ''}`}
            aria-pressed={value.ai[s]}
            title={t('컴퓨터가 이 쪽을 맡아요', 'The computer plays this side')}
            onClick={() => onChange({ ...value, ai: { ...value.ai, [s]: !value.ai[s] } })}
          >
            <Monitor size={15} aria-hidden="true" />
            {t('자동', 'AI')}
          </button>
        </div>
        <div className="sim-roster-row">
          <button
            type="button"
            className="roster-current-btn sim-roster-pick"
            style={fromRoster ? ({ '--roster-tab-color': RACE_THEME_COLORS[fromRoster.raceId] } as CSSProperties) : undefined}
            onClick={() => setPicking(s)}
            aria-haspopup="dialog"
          >
            <span className="roster-current-dot" aria-hidden="true" />
            <span className="roster-current-name">{fromRoster?.name ?? (randomRace ? randomLabelOf(randomRace) : t('로스터 고르기', 'Pick a roster'))}</span>
            <span className="roster-current-count">{saved.length}</span>
            <span className="roster-current-caret" aria-hidden="true">▾</span>
          </button>
          <button type="button" className="btn" onClick={() => { setLinkFor(linkFor === s ? null : s); setLinkError(false) }}>
            {t('공유 링크', 'Share link')}
          </button>
        </div>
        {linkFor === s && (
          <div className="sim-roster-link">
            <input
              type="url"
              value={linkText}
              placeholder={t('로스터 공유 링크', 'Roster share link')}
              onChange={(e) => { setLinkText(e.target.value); setLinkError(false) }}
            />
            <button type="button" className="btn sim-primary" disabled={!linkText.trim()} onClick={() => void loadLink(s)}>
              {t('불러오기', 'Load')}
            </button>
            {linkError && <p className="sim-bad">{t('링크를 읽지 못했어요.', 'Could not read that link.')}</p>}
          </div>
        )}
        {fromRoster && race ? (
          <>
            <button
              type="button"
              className="sim-setup-sheet-toggle"
              aria-expanded={sheetOpen[s]}
              onClick={() => setSheetOpen({ ...sheetOpen, [s]: !sheetOpen[s] })}
            >
              <span>
                {raceLabel(race.id)} · {t('유닛', 'Units')} {fromRoster.roster.units.length} · {t('전술 카드', 'Tactical cards')} {fromRoster.roster.tacticalCardIds.length}
              </span>
              <span className="sim-setup-sheet-caret">{sheetOpen[s] ? t('접기 ▴', 'Hide ▴') : t('자세히 ▾', 'Details ▾')}</span>
            </button>
            <div className={`sim-setup-sheet-wrap${sheetOpen[s] ? ' is-open' : ''}`}>
              <SetupRosterSheet race={race} roster={fromRoster.roster} />
            </div>
            {left.length > 0 && (
              <p className="sim-note">
                {t('아직 못 쓰는 유닛', 'Not supported yet')}: {left.map((c) => localize(c.name)).join(', ')}
              </p>
            )}
          </>
        ) : random ? (
          <p className="sim-setup-empty sim-setup-random-roster">
            {t(
              `게임을 시작할 때 ${localize(SCALE_LABEL[value.scale])} ${randomRace === 'any' ? '' : raceLabel(randomRace!) + ' '}로스터 ${randomRosterPool(value.scale, randomRace!).length}개 중에서 무작위로 골라요. ${randomRace === 'any' ? '종족·진영도 무작위고, ' : '진영도 무작위고, '}가끔 한 유닛만 잔뜩 넣은 극단적인 로스터도 나와요`,
              `Picked at start from ${randomRosterPool(value.scale, randomRace!).length} ${localize(SCALE_LABEL[value.scale])} ${randomRace === 'any' ? '' : raceLabel(randomRace!) + ' '}rosters. Now and then an extreme one (one unit spammed)`,
            )}
          </p>
        ) : (
          <p className="sim-setup-empty">
            {saved.length ? t('로스터를 불러오세요', 'Load a roster') : t("저장된 로스터가 없어요. '로스터 고르기'의 🎲 무작위로 바로 해 보거나, 로스터를 만들거나 공유 링크를 붙여 넣으세요", "No saved rosters. Try '🎲 Random' under 'Pick roster', build one, or paste a share link")}
          </p>
        )}
      </section>
    )
  }

  const mission = MISSION_CARDS.find((m) => m.id === value.missionId) ?? null
  const randomLabel = t('🎲 무작위 (시작할 때 정해요)', '🎲 Random (decided at start)')
  const deployId = value.presetId.startsWith('deploy:') ? value.presetId.slice('deploy:'.length) : null
  const ready = (s: Side) => (!!value.rosters?.[s] && value.units.some((u) => u.side === s)) || !!randomRaceOf(value, s)
  const canStart = ready('A') && ready('B')
  return (
    <div className="sim-setup">
      <div className="sim-setup-sides">
        {side('B')}
        {side('A')}
      </div>
      <section className="sim-setup-game">
        <div className="sim-seg sim-scale-seg" role="group" aria-label={t('규모', 'Scale')}>
          {(['skirmish', 'standard'] as EngagementScale[]).map((sc) => (
            <button key={sc} type="button" className={`btn ${value.scale === sc ? 'is-on' : ''}`} aria-pressed={value.scale === sc} onClick={() => onChange({ ...value, scale: sc })}>
              {localize(SCALE_LABEL[sc])}
            </button>
          ))}
        </div>
        <div className="sim-setup-row">
          <button type="button" className="btn sim-draft-btn" onClick={() => setDrafting(true)}>
            {t('카드 드래프트', 'Card draft')}
          </button>
          <label>
            {t('판', 'Table')}
            <span className="sim-setup-pick">
              <select value={value.presetId} onChange={(e) => onChange({ ...value, presetId: e.target.value, terrainSeed: newTerrainSeed() })}>
                <option value={RANDOM}>{randomLabel}</option>
                {[...deploymentPresets(value.scale), ...BOARD_PRESETS].map((p) => (
                  <option key={p.id} value={p.id}>
                    {t(p.label.ko, p.label.en)}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <label>
            {t('임무', 'Mission')}
            <span className="sim-setup-pick">
              <select value={value.missionId} onChange={(e) => onChange({ ...value, missionId: e.target.value })}>
                <option value={RANDOM}>{randomLabel}</option>
                {MISSION_CARDS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {localize(m.name)}
                  </option>
                ))}
              </select>
            </span>
          </label>
        </div>
        <div className="sim-setup-preview">
          <button
            type="button"
            className="sim-preview-board"
            title={deployId ? t('전장 카드 보기', 'Show deployment card') : undefined}
            onClick={() => (deployId ? setDetail({ kind: 'battlefield', id: deployId }) : undefined)}
          >
            <BoardPreview value={value} />
            {(value.presetId === RANDOM || randomTheme) && (
              <span className="sim-preview-random-note">
                {value.presetId === RANDOM ? t('판은 게임을 시작할 때 정해요', 'Table is decided at start') : t('지형은 게임을 시작할 때 놓아요', 'Terrain is placed at start')}
              </span>
            )}
          </button>
          <div className="sim-preview-side">
            {mission ? (
              <>
                <button type="button" className="sim-preview-mission" onClick={() => setDetail({ kind: 'mission', id: mission.id })}>
                  <MissionIcon id={mission.id} size={20} />
                  <b>{localize(mission.name)}</b>
                </button>
                <MissionStats card={mission} scale={value.scale} />
                <div className="sim-preview-scoring">
                  <ScenarioText text={localize(mission.sides[value.scale].scoring)} />
                </div>
              </>
            ) : (
              <p className="sim-preview-random">
                <b>{t('🎲 무작위 임무', '🎲 Random mission')}</b>
                <br />
                {t('게임을 시작할 때 정하고 알려 드려요.', 'Decided and shown when the game starts.')}
              </p>
            )}
            <label className="sim-setup-theme">
              {t('지형 테마', 'Terrain theme')}
              <select value={randomTheme ? RANDOM : themeOf(value.terrainTheme!).id} onChange={(e) => onChange({ ...value, terrainTheme: e.target.value as SetupState['terrainTheme'], terrainSeed: newTerrainSeed() })}>
                <option value={RANDOM}>{randomLabel}</option>
                {/* 숨긴 테마는 지금 골라져 있을 때만 (예전에 저장된 설정) */}
                {TERRAIN_THEMES.filter((th) => !th.hidden || (!randomTheme && themeOf(value.terrainTheme!).id === th.id)).map((th) => (
                  <option key={th.id} value={th.id}>
                    {localize(th.name)}
                  </option>
                ))}
              </select>
              {theme && <small>{localize(theme.blurb)}</small>}
            </label>
            {!randomTheme && value.presetId !== RANDOM && (
              <button type="button" className="btn sim-reroll" onClick={() => onChange({ ...value, terrainSeed: newTerrainSeed() })}>
                🎲 {t('지형 다시 놓기', 'Reroll terrain')}
              </button>
            )}
          </div>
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
            onChange({ ...value, missionId, presetId: `deploy:${battlefieldId}`, terrainSeed: newTerrainSeed() })
            setDrafting(false)
          }}
          onClose={() => setDrafting(false)}
        />
      )}
      {picking && (
        <Modal title={picking === 'A' ? t('청색 (아래) 로스터', 'Blue (bottom) roster') : t('적색 (위) 로스터', 'Red (top) roster')} onClose={() => setPicking(null)} className="modal-panel-narrow">
          <div className="sim-random-roster-box">
            <b>{t('🎲 무작위', '🎲 Random')}</b>
            <small>
              {t(
                `게임을 시작할 때 준비된 ${localize(SCALE_LABEL[value.scale])} 로스터 중 하나를 골라요`,
                `Picked at start from ready-made ${localize(SCALE_LABEL[value.scale])} rosters`,
              )}
            </small>
            <div className="sim-random-roster-races" role="group" aria-label={t('무작위 로스터 종족', 'Random roster race')}>
              {RANDOM_ROSTER_RACES.map((rc) => {
                const on = randomRaceOf(value, picking) === rc
                return (
                  <button
                    key={rc}
                    type="button"
                    className={`btn${on ? ' is-on' : ''}`}
                    aria-pressed={on}
                    style={rc === 'any' ? undefined : ({ '--roster-tab-color': RACE_THEME_COLORS[rc] } as CSSProperties)}
                    onClick={() => {
                      onChange(withRandomRoster(value, picking, rc))
                      setPicking(null)
                    }}
                  >
                    {rc === 'any' ? t('모든 종족', 'Any race') : raceLabel(rc)}
                    <span className="sim-random-roster-count">{randomRosterPool(value.scale, rc).length}</span>
                  </button>
                )
              })}
            </div>
          </div>
          <RosterPickList
            races={RACE_DATA}
            rosters={saved}
            shared={{ rosters: shared }}
            activeId={value.rosters?.[picking]?.roster.id}
            onSelect={(id) => {
              const r = [...saved, ...shared].find((x) => x.id === id)
              if (r) applyRoster(picking, importRoster(r, picking))
              setPicking(null)
            }}
          />
        </Modal>
      )}
      {detail && <ScenarioDetailModal detail={detail} scale={value.scale} onClose={() => setDetail(null)} />}
      <button type="button" className="btn sim-primary sim-start" disabled={!canStart} onClick={() => onStart()}>
        {canStart ? t('게임 시작', 'Start game') : t('양쪽 로스터를 고르면 시작할 수 있어요', 'Pick both rosters to start')}
      </button>
      {onInvite && (
        <button
          type="button"
          className="btn sim-invite"
          disabled={!value.rosters?.[inviteSide(value)]}
          title={value.rosters?.[inviteSide(value)] ? t('내 로스터로 방을 만들고 친구에게 링크를 보내요', 'Make a room with my roster and send a link') : t('내 로스터를 먼저 고르세요', 'Pick my roster first')}
          onClick={onInvite}
        >
          {t('멀티 대전 (내 로스터로, 링크 보내기)', 'Multiplayer (with my roster, send a link)')} <span className="sim-exp-tag">{t('실험', 'Experimental')}</span>
        </button>
      )}
    </div>
  )
}
