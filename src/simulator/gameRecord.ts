/**
 * 게임 기록: 한 판의 진행(설정, 로그, AI 판단, 공격 굴림, 승점)을 모아 Firebase Storage에 JSON으로 올린다.
 * 경로: engine-logs/{uid}/{시작 시각}-{id}.json. 로그인한 사용자만 자기 폴더에 쓸 수 있다 (storage 규칙).
 * 나중에 이 기록을 모아 AI와 규칙 처리를 분석·보완한다.
 */
import { getStorage, ref, uploadString } from 'firebase/storage'
import { app, auth } from '../firebase'
import type { AiOption, AiPlan, AttackRoll, ChoiceEntry, ChoiceLog, Game, Side, UnitSetup } from '../engine'
import type { SetupState } from './SetupScreen'
import { saveBase } from './savedGame'

export interface AiDecision {
  seq: number
  round: number
  phase: string
  side: Side
  /** 고른 행동 */
  plan: unknown
  /** 가중치 높은 순 후보 (최대 8개) */
  options: { plan: unknown; weight: number }[]
  total: number
}

export interface GameRecord {
  version: 1
  id: string
  startedAt: string
  updatedAt: string
  finished: boolean
  /** commit: 배포한 main 커밋 (VITE_COMMIT, 2026-12-19부터) */
  app: { build: string; userAgent: string; commit?: string }
  setup: {
    ai: Record<Side, boolean>
    presetId: string
    missionId: string
    scale: string
    terrainSeed: number
    rosters: Partial<Record<Side, string>>
    units: { side: Side; card: string; models: number; upgrades: string[] }[]
    /** 다시 돌리기용: 양쪽 로스터(카드 포함, 압축)와 유닛을 넣은 쪽 순서. 로스터로 시작한 판만 (scripts/replay-logs.ts) */
    replay?: { rosters: Record<Side, string>; order: Side[] }
  }
  /** 시작할 때의 설정 (2026-12-19 전 기록은 끝 상태: 거대 유닛이 밀어 버린 지형이 빠져 있다) */
  config: Game['config']
  /** true면 config가 시작 상태 */
  initialConfig?: boolean
  /** 선택 기록 (명령·반응 답) + 주사위 시드: 처음 상태와 함께면 판 전체가 다시 나온다 */
  choices?: ChoiceLog
  decisions: AiDecision[]
  attacks: unknown[]
  log: Game['log']
  vp: Game['vp'] | null
  vpLog: Game['vpLog'] | null
  /** 끝났을 때(또는 마지막으로 올릴 때)의 유닛 상태 */
  units: { uid: string; side: Side; card: string; models: number; damage: number; onField: boolean }[]
}

const summarizeUnit = (u: UnitSetup) => ({ side: u.side, card: u.card.id, models: u.models, upgrades: (u.upgrades ?? []).map((x) => x.ability.id) })

/** 무기·능력 객체는 길어서 이름만 남긴다 */
export function planSummary(plan: AiPlan): unknown {
  const p = plan as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(p)) {
    if (k === 'weapon' && v && typeof v === 'object') out.weapon = (v as { id: string }).id
    else if (k === 'option' && v && typeof v === 'object') {
      const o = v as { id?: string; uid?: string; card?: string; weight?: number }
      out.option = { id: o.id, uid: o.uid, card: o.card, weight: o.weight }
    } else if (k === 'models' && Array.isArray(v)) out.models = v.map((m: { x: number; y: number }) => [Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10])
    else if (k === 'route' && v && typeof v === 'object') out.route = v
    else out[k] = v
  }
  return out
}

export class Recorder {
  rec: GameRecord
  private dirty = false
  private timer: number | null = null
  private lastRound = 0
  status: 'idle' | 'saving' | 'saved' | 'signedOut' | 'error' = 'idle'
  onStatus?: (s: Recorder['status']) => void
  /** 처음 상태 (리플레이·텍스트 기록: 여기서부터 선택 기록을 다시 돌린다). 올리지는 않는다 */
  readonly start: Game
  /** 판을 시작한 설정 (다시 보기 링크 공유: 로스터·판 설정) */
  readonly setup: SetupState
  /** 업그레이드 이름 (유닛 uid → 이름) */
  readonly upgrades: Record<string, { ko: string; en: string }[]>

  constructor(setup: SetupState, game: Game, seed?: number) {
    const now = new Date()
    this.start = game
    this.setup = setup
    this.upgrades = {}
    // newGame은 setup.units 순서대로 유닛을 만든다
    setup.units.forEach((u, k) => {
      const g = game.units[k]
      if (g && g.card.id === u.card.id && u.upgrades?.length) this.upgrades[g.uid] = u.upgrades.map((x) => x.ability.name)
    })
    this.rec = {
      version: 1,
      id: Math.random().toString(36).slice(2, 10),
      startedAt: now.toISOString(),
      updatedAt: now.toISOString(),
      finished: false,
      app: { build: import.meta.env.MODE, userAgent: navigator.userAgent, ...(import.meta.env.VITE_COMMIT ? { commit: String(import.meta.env.VITE_COMMIT) } : {}) },
      setup: {
        ai: setup.ai,
        presetId: setup.presetId,
        missionId: setup.missionId,
        scale: setup.scale,
        terrainSeed: setup.terrainSeed,
        rosters: { A: setup.rosters?.A?.name, B: setup.rosters?.B?.name },
        units: setup.units.map(summarizeUnit),
        ...(saveBase(setup) ? { replay: saveBase(setup)! } : {}),
      },
      config: game.config,
      initialConfig: true,
      ...(seed !== undefined ? { choices: { v: 1 as const, seed, entries: [] } } : {}),
      decisions: [],
      attacks: [],
      log: [],
      vp: null,
      vpLog: null,
      units: [],
    }
  }

  decision(game: Game, side: Side, plan: AiPlan, options: AiOption[]) {
    const sorted = [...options].sort((a, b) => b.weight - a.weight)
    this.rec.decisions.push({
      seq: this.rec.decisions.length,
      round: game.round,
      phase: game.phase,
      side,
      plan: planSummary(plan),
      options: sorted.slice(0, 8).map((o) => ({ plan: planSummary(o.plan), weight: Math.round(o.weight * 1000) / 1000 })),
      total: Math.round(options.reduce((n, o) => n + o.weight, 0) * 1000) / 1000,
    })
    this.dirty = true
  }

  choice(e: ChoiceEntry) {
    this.rec.choices?.entries.push(e)
    this.dirty = true
  }

  attack(game: Game, roll: AttackRoll) {
    const r = { ...roll, weapon: roll.weapon?.id ?? null, impact: roll.impact?.name?.en ?? null, round: game.round, phase: game.phase } as Record<string, unknown>
    delete r.stream
    delete r.template
    this.rec.attacks.push(r)
    this.dirty = true
  }

  /** 게임 상태가 바뀔 때마다: 라운드가 넘어가거나 끝나면 바로, 아니면 조금 모아서 올린다 */
  update(game: Game) {
    this.rec.log = game.log
    this.rec.vp = game.vp
    this.rec.vpLog = game.vpLog ?? null
    this.rec.units = game.units.map((u) => ({ uid: u.uid, side: u.side, card: u.card.id, models: u.models.length, damage: u.damage, onField: u.onField }))
    this.rec.finished = game.phase === 'gameOver'
    this.dirty = true
    if (game.phase === 'gameOver' || game.round !== this.lastRound) {
      this.lastRound = game.round
      void this.flush()
    } else this.schedule()
  }

  private schedule() {
    if (this.timer !== null) return
    this.timer = window.setTimeout(() => {
      this.timer = null
      void this.flush()
    }, 30000)
  }

  private setStatus(s: Recorder['status']) {
    this.status = s
    this.onStatus?.(s)
  }

  async flush() {
    if (!this.dirty) return
    const user = auth.currentUser
    if (!user) {
      this.setStatus('signedOut')
      return
    }
    this.dirty = false
    this.rec.updatedAt = new Date().toISOString()
    const stamp = this.rec.startedAt.replace(/[:.]/g, '-')
    try {
      this.setStatus('saving')
      const path = `engine-logs/${user.uid}/${stamp}-${this.rec.id}.json`
      await uploadString(ref(getStorage(app), path), JSON.stringify(this.rec), 'raw', { contentType: 'application/json' })
      this.setStatus('saved')
    } catch (e) {
      console.warn('game record upload failed', e)
      this.dirty = true
      this.setStatus('error')
    }
  }
}
