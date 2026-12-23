/**
 * 선택 기록 (멀티 플레이 1단계): 게임을 바꾸는 모든 일은 명령(Cmd) 하나로 적고, 명령은 applyCommand 하나로만 실행한다.
 * 명령에는 고른 것만 들어 있다 (유닛·무기·능력 id, 자리). 주사위는 엔진이 engineRng로 굴린다.
 * 그래서 같은 시드 + 같은 명령·반응 기록이면 어느 기기에서 돌려도 같은 판이 나온다 (리플레이·이어 하기·상대 기기).
 *
 * 누가 고르는지: 활성화 명령은 그 차례의 쪽, 반응은 묻는 쪽(FlowHooks.ask의 side), 'sys' 명령(굴림 대결·득점·다음 라운드)은
 * 고를 것이 없어 어느 쪽이 실행해도 같다. whoDecides가 지금 기다리는 쪽을 알려 준다.
 */
import type { WeaponProfile } from '../types'
import { aiFreeMove } from './ai'
import { activeOptions, placeTo, triggerTokens, hasFlag, placeDisplaced, type ActiveOption, type SummonPick } from './abilities'
import { chargeProblem } from './attack'
import {
  addLog,
  advance,
  afterDeploy,
  deployEntryPoint,
  applyMarkerControl,
  clearDropPoint,
  disengagePenaltyApplies,
  getUnit,
  nextRound,
  pass,
  placeUnit,
  resolveMarkers,
  rollOff,
  scoreRound,
  startFirstRound,
  updateUnit,
  type DeployRoute,
} from './game'
import { alive } from './geometry'
import { missionActions, placeDroppedRelic, type RelicPicks } from './missions'
import { engineRng } from './rng'
import { respawnAt } from './zerg'
import { roundScore } from './scoring'
import type { FlamePick, Game, Model, Side } from './types'
import { activateAbility, afterMove, afterPlace, attack, charge, dashTargets, drainHits, endActivation, gate, needsRoundStart, roundStart, type FlowHooks } from './flow'
import { chooseCards, type ReactionOption } from './reactions'

export interface XY {
  x: number
  y: number
  /** 긴 토큰(화염 벽·역장 방벽)을 놓을 때 방향 */
  rot?: number
}

/** 한 번의 선택. side는 고른 쪽 ('sys' 명령은 없음) */
export type Cmd =
  /* 시스템: 고를 것이 없다 */
  | { t: 'rollOff' }
  | { t: 'roundStart' }
  | { t: 'control' }
  /** gained: 득점 화면에서 사람이 고친 이번 라운드 승점 (없으면 계산한 값) */
  | { t: 'score'; picks?: RelicPicks; gained?: Record<Side, number> }
  | { t: 'nextRound' }
  /* 굴림 대결에서 이긴 쪽: 누가 먼저 활성화할지 (3.2) */
  | { t: 'first'; side: Side; goFirst: Side }
  /* 활성화 */
  | { t: 'pass'; side: Side }
  /**
   * 활성 능력 (10.2). id는 activeOptions의 id. manual이면 고른 사람이 배치(PLACE) 자리를 따로 정한다(다음 'place').
   * at은 자동 상대가 골라 둔 배치 자리, pickAt은 소환·설치 자리 (값을 치르고 바로 놓는다), respawnAt은 재생성으로 되돌릴 모형 자리
   */
  | { t: 'ability'; side: Side; unit: string; id: string; after?: boolean; manual?: boolean; at?: XY; pickAt?: XY; pickAts?: XY[]; respawnAt?: XY[]; payWith?: string[] }
  | { t: 'place'; side: Side; unit: string; models: Model[]; range: number }
  | { t: 'deploy'; side: Side; unit: string; models: Model[]; route: DeployRoute }
  /** free: 카드 효과의 짧은 이동 (자, 빨리빨리!, 행동 수에 안 셈). 앞선 'ability' 명령이 그 거리(Unit.freeMove)를 남겨 둔다 */
  | { t: 'move'; side: Side; unit: string; models: Model[]; how: 'move' | 'run' | 'disengage' | 'free' }
  | { t: 'pileIn'; side: Side; unit: string; models: Model[] }
  | { t: 'hold'; side: Side; unit: string }
  | { t: 'mission'; side: Side; unit: string; action: string }
  | { t: 'attack'; side: Side; unit: string; target: string; weapon: string; kind: 'ranged' | 'melee'; aim?: number; models?: number[]; flames?: FlamePick[] }
  /** targets: 다중 대상 돌격 (대상 모두, 첫 대상이 target) */
  | { t: 'charge'; side: Side; unit: string; target: string; targets?: string[] }
  | { t: 'end'; side: Side; unit: string }
  /* 유물 사냥: 떨어진 마커 놓기 (at이 없으면 자동 자리) */
  | { t: 'relicDrop'; side: Side; n: number; at?: XY }
  /* 라운드 종료 표지 옆 전개를 하지 않음 (8.9.4) */
  | { t: 'dropSkip'; side: Side; x: number; y: number }
  /** 까꿍!: 이 분신 옆에 노바를 놓지 않는다 (라운드 종료) */
  | { t: 'surpriseSkip'; side: Side; decoy: string }
  /** 위치 변환: 옮겨 둔 토큰 i를 at 쪽 접촉 자리로 (at이 없으면 자동 자리 그대로) */
  | { t: 'displace'; side: Side; i: number; at?: XY }

/** 반응형 능력 답 (10.4): 고른 선택지 id, 쓰지 않으면 null */
export interface ReactAnswer {
  side: Side
  id: string | null
  payWith?: string[]
}

/** 기록 한 줄: 명령이거나, 명령을 처리하는 동안 받은 반응 답 */
/** 돌격 뒤 사람이 고친 모형 자리 (8.7.7 4단계, FlowHooks.placeCharge) */
export interface PlaceAnswer {
  side: Side
  /** null이면 자동 자리 그대로 */
  models: Model[] | null
}

/** 방어자가 고른 사상자 (8.7.4 5단계, FlowHooks.pickCasualties). ids: 뺀 차례대로 모형 id, null이면 자동 */
export interface CasualtyAnswer {
  side: Side
  ids: number[] | null
}

export type ChoiceEntry = { c: Cmd } | { r: ReactAnswer } | { p: PlaceAnswer } | { k: CasualtyAnswer }

/** 한 판의 선택 기록. 처음 상태(newGame) + 시드 + 이것이면 판 전체가 다시 나온다 */
export interface ChoiceLog {
  v: 1
  seed: number
  entries: ChoiceEntry[]
}

const say = (g: Game, side: Side | null, l: { ko: string; en: string }) => addLog(g, side, l.ko, l.en)

/** 무기 id → 그 유닛 카드의 무기 */
export function weaponById(g: Game, uid: string, id: string): WeaponProfile {
  const w = getUnit(g, uid).card.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.id === id)
  if (!w) throw new Error(`no weapon ${id} on ${uid}`)
  return w
}

/** 기록된 능력 id → 지금 상태의 선택지 */
export function findActive(g: Game, uid: string, id: string, after?: boolean): ActiveOption {
  // 예전 기록은 문구가 들어간 id (legacyId)로 찾는다
  const hit = (x: ActiveOption) => x.id === id || x.legacyId === id
  const o = activeOptions(g, uid, !!after).find(hit) ?? activeOptions(g, uid, !after).find(hit)
  if (!o) throw new Error(`no active ${id} on ${uid}`)
  return o
}

/** 능력 선택지 → 명령 (자동 상대: 골라 둔 배치 자리 at까지) */
export function abilityCmd(side: Side, o: ActiveOption, extra: Partial<Extract<Cmd, { t: 'ability' }>> = {}): Extract<Cmd, { t: 'ability' }> {
  return { t: 'ability', side, unit: o.unit, id: o.id, ...(o.place?.at && !o.place.toward ? { at: o.place.at } : {}), ...(o.payWith ? { payWith: o.payWith } : {}), ...extra }
}

/** 반응 선택지 → 기록 */
export const reactAnswer = (side: Side, pick: ReactionOption | null): ReactAnswer => ({ side, id: pick?.id ?? null, ...(pick?.payWith ? { payWith: pick.payWith } : {}) })

/** 기록된 반응 답 → 지금 선택지 */
export function findReaction(options: ReactionOption[], a: ReactAnswer): ReactionOption | null {
  if (a.id === null) return null
  const o = options.find((x) => x.id === a.id)
  if (!o) throw new Error(`no reaction ${a.id}`)
  return a.payWith ? { ...o, payWith: a.payWith } : o
}

/** 번개 질주: 첫 돌격 뒤 두 번째 돌격을 기다리는 대상 (charge 명령이 'dashing'으로 바꿔 둔다) */
export function pendingDash(g: Game, uid: string): string[] {
  const me = g.units.find((u) => u.uid === uid)
  if (!me || !hasFlag(me, 'dashing') || hasFlag(me, 'dashDone') || !me.onField || !alive(me)) return []
  return g.units.filter((e) => e.side !== me.side && !chargeProblem(g, me, e)).map((e) => e.uid)
}

/** 다음에 고를 쪽: 활성화 차례·첫 라운드 굴림 대결 승자. null이면 시스템 단계 (누가 실행해도 같다) */
export function whoDecides(g: Game): Side | null {
  if (g.phase === 'rolloff') return g.rolled ? g.rolled.winner : null
  if ((g.phase === 'movement' || g.phase === 'assault' || g.phase === 'combat') && !needsRoundStart(g) && !g.passed.includes(g.turn)) return g.turn
  return null
}

function placeAndTokens(g0: Game, side: Side, uid: string, models: Model[], entry: { x: number; y: number } | null = null): Game {
  const before = getUnit(g0, uid)
  const tk = triggerTokens(placeUnit(g0, uid, models, 'move', entry), uid, before.onField ? before.models : [])
  let x = tk.game
  for (const l of tk.lines) x = say(x, side, l)
  return x
}

/**
 * 비용을 낼 카드를 명령에 적어 둔다 (사람이 고르지 않았을 때 자동으로 고른 카드). 자동 고르기 규칙이 바뀌어도
 * 기록을 다시 돌리면 같은 카드를 쓴다.
 */
function pinPay(g: Game, cmd: Cmd): Cmd {
  if (cmd.t !== 'ability' || cmd.payWith) return cmd
  let o: ActiveOption
  try {
    o = findActive(g, cmd.unit, cmd.id, cmd.after)
  } catch {
    return cmd
  }
  if (!(o.cost > 0)) return cmd
  const pay = chooseCards(g, getUnit(g, o.unit).side, o.cost, o.card)
  return pay ? { ...cmd, payWith: pay.map((c) => c.key) } : cmd
}

/** 명령 하나를 실행한다. 기록(h.onChoice)도 여기서 남긴다 */
/** 지금 돌고 있는 가장 바깥 명령과 그 직전 판 (반응 한 수 앞 보기가 같은 명령을 판 복사본에서 다시 돌린다) */
let cmdDepth = 0
let cmdCtx: { g: Game; cmd: Cmd } | null = null
export const currentCommand = () => cmdCtx

export async function applyCommand(h: FlowHooks, g: Game, cmd0: Cmd): Promise<Game> {
  if (cmdDepth === 0) cmdCtx = { g, cmd: cmd0 }
  cmdDepth++
  try {
    return await applyCommandIn(h, g, cmd0)
  } finally {
    cmdDepth--
  }
}

async function applyCommandIn(h: FlowHooks, g: Game, cmd0: Cmd): Promise<Game> {
  const cmd = pinPay(g, cmd0)
  h.onChoice?.({ c: cmd })
  // 위치 변환 자리 고르기는 바로 다음 명령까지만 기다린다 (자동 상대는 자동 자리 그대로)
  if (g.displaced && cmd.t !== 'displace') g = { ...g, displaced: undefined }
  // 명령 안에서 능력·카드·토큰이 낸 명중 X(Y)·피해는 쌓았다가 반응을 물으며 굴린다 (단계 종료 시 담즙·폭풍·추적 미사일 등은 명령 끝에)
  const ran = await drainHits(h, await run(h, { ...g, deferHits: true }, cmd))
  const next = { ...ran }
  delete next.deferHits
  h.onGame?.(next)
  return next
}

async function run(h: FlowHooks, g: Game, cmd: Cmd): Promise<Game> {
  const nm = (uid: string) => getUnit(g, uid).card.name
  switch (cmd.t) {
    case 'rollOff': {
      const r = rollOff(engineRng)
      return { ...g, rolled: { round: g.round, A: r.A, B: r.B, winner: r.winner } }
    }
    case 'first': {
      const r = g.rolled
      const a = r ? r.A[0] + r.A[1] : 0
      const b = r ? r.B[0] + r.B[1] : 0
      const x = addLog(g, cmd.side, `굴림 대결 승리 (${a} : ${b}), ${g.config.players[cmd.goFirst].name}부터 활성화`, `Wins the roll-off (${a}:${b}); ${g.config.players[cmd.goFirst].name} activates first`)
      return startFirstRound(x, cmd.side, cmd.goFirst)
    }
    case 'roundStart':
      return roundStart(h, g)
    case 'control':
      return applyMarkerControl(g, resolveMarkers(g))
    case 'score': {
      const s = roundScore(g)
      const gained = cmd.gained ?? s.total
      return addLog(scoreRound(g, gained, s.lines, cmd.picks), null, `${g.round}라운드 승점 +${gained.A} : +${gained.B}`, `Round ${g.round} VPs +${gained.A} : +${gained.B}`)
    }
    case 'nextRound': {
      if (g.phase === 'gameOver') return g
      const r0 = nextRound(g, engineRng)
      // 라운드 종료 시 예비 병력에서 들어온 유닛 (표지·수송선·까꿍!): 광자 과충전 등
      let entered = r0.game
      for (const u of r0.game.units.filter((v) => v.onField && alive(v) && !g.units.find((w) => w.uid === v.uid)?.onField && g.units.some((w) => w.uid === v.uid)))
        entered = (await gate(h, entered, { kind: 'entered', unit: u.uid })).game
      // 라운드 종료 시 효과(8.9.4)는 정리·갱신(8.9.5) 전이라, 여기서 쓴 카드는 다시 준비 상태로
      if (entered.cards) entered = { ...entered, cards: r0.game.cards }
      const r = { ...r0, game: entered }
      const x = addLog(
        r.game,
        r.game.firstPlayer,
        r.rolloff ? `승점이 같아 굴림 대결 (${r.rolloff.A}:${r.rolloff.B}), 선공 마커` : '승점이 적어 선공 마커',
        r.rolloff ? `Tied VPs, roll-off (${r.rolloff.A}:${r.rolloff.B}), First Player` : 'Fewer VPs: First Player',
      )
      return { ...x, rolled: r.rolloff ? { round: x.round, A: r.rolloff.dice.A, B: r.rolloff.dice.B, winner: x.firstPlayer } : undefined }
    }
    case 'pass':
      return advance(pass(g, cmd.side))
    case 'ability': {
      const o0 = findActive(g, cmd.unit, cmd.id, cmd.after)
      const o = cmd.payWith ? { ...o0, payWith: cmd.payWith } : o0
      const pts = cmd.pickAts ?? (cmd.pickAt ? [cmd.pickAt] : null)
      if (pts && o.pick) {
        // 소환·설치: 값을 치르고 고른 자리에 놓는다. 여러 개면 (모형마다 토큰 하나) 차례로
        const r = await activateAbility(h, g, { ...o, apply: (x) => x, ends: false }, false)
        let x = r.game
        let pk: SummonPick | null = o.pick
        for (const p of pts) {
          if (!pk) break
          x = pk.apply(x, p)
          pk = pk.more?.(x) ?? null
        }
        return x
      }
      if (cmd.respawnAt && o.respawn) {
        // 재생성: 값을 치르고 사람이 고른 자리에 되돌린다
        const r = await activateAbility(h, g, { ...o, apply: (x) => x, ends: false }, false)
        const res = respawnAt(r.game, o.respawn.unit, o.respawn.x, cmd.respawnAt)
        const n = nm(o.respawn.unit)
        return addLog(res.game, cmd.side, `${n.ko} 재생성(${o.respawn.x}): ${res.n}기 복귀`, `${n.en} RESPAWN (${o.respawn.x}): ${res.n} returned`)
      }
      if (cmd.manual && o.freeMove !== undefined) {
        // 짧은 이동: 값을 치르고 그 거리를 남겨 둔다 (자리는 다음 'move' free 명령)
        const r = await activateAbility(h, g, { ...o, apply: (x) => x, ends: false }, false)
        return updateUnit(r.game, o.moveUnit ?? cmd.unit, { freeMove: o.freeMove })
      }
      if (o.freeMove !== undefined && !o.moveUnit) {
        // 자동 상대의 짧은 이동: 대표 모형 dist″ + 대형 안 재배치로 가장 나은 자리 (aiFreeMove)
        const models = aiFreeMove(g, cmd.unit, o.freeMove)
        const r = await activateAbility(h, g, { ...o, apply: (x) => x, ends: false }, false)
        if (!models) return r.game
        const n = nm(cmd.unit)
        return addLog(placeAndTokens(r.game, cmd.side, cmd.unit, models), cmd.side, `${n.ko} ${o.freeMove}″ 이동 (행동 수에 안 셈)`, `${n.en} moves ${o.freeMove}″ (free)`)
      }
      if (cmd.manual) {
        // 사람이 둔다: 자동으로 골라 둔 자리는 버린다 (자리는 다음 'place' 명령)
        const o1 = o.place?.at && !o.place.toward ? { ...o, place: { ...o.place, at: undefined } } : o
        return (await activateAbility(h, g, o1, false)).game
      }
      const o2 = cmd.at && o.place && !o.place.toward ? { ...o, place: { ...o.place, at: cmd.at } } : o
      return (await activateAbility(h, g, o2, true)).game
    }
    case 'place': {
      const n = nm(cmd.unit)
      const placed = addLog(placeUnit(g, cmd.unit, cmd.models, getUnit(g, cmd.unit).flags?.includes('runPlace') ? 'move' : 'place'), cmd.side, `${n.ko} 배치(${cmd.range})`, `${n.en} PLACE (${cmd.range})`)
      return afterPlace(h, placed, cmd.unit)
    }
    case 'deploy': {
      const n = nm(cmd.unit)
      const route = cmd.route
      if (route.kind === 'surprise') {
        // 까꿍! (라운드 종료): 노바를 분신과 대형 유지 상태로 놓는다. 이동이 아니라 놓기라 역장·점막을 건드리지 않는다
        const was = getUnit(g, cmd.unit).onField
        let x = updateUnit(placeUnit(g, cmd.unit, cmd.models, 'place'), cmd.unit, { onField: true })
        x = updateUnit(x, route.via, { flags: [...(getUnit(x, route.via).flags ?? []), 'surpriseDone'] })
        x = addLog(x, cmd.side, `까꿍!: ${n.ko}를 홀로그램 분신 옆에 놓음`, `Surprise!: ${n.en} set next to the Holo Decoy`)
        return was ? x : (await gate(h, x, { kind: 'entered', unit: cmd.unit })).game
      }
      const entry = getUnit(g, cmd.unit).onField ? null : deployEntryPoint(g, getUnit(g, cmd.unit), route, cmd.models[0])
      let x = afterDeploy(placeAndTokens(g, cmd.side, cmd.unit, cmd.models, entry), cmd.unit, route)
      if (route.kind === 'drop') {
        x = addLog(clearDropPoint(x, route), cmd.side, `${n.ko}가 표지 옆에 전개 (라운드 종료)`, `${n.en} deploys at the indicator (End of Round)`)
        return (await gate(h, x, { kind: 'entered', unit: cmd.unit })).game
      }
      const via = route.kind === 'gate' || route.kind === 'reinforce' ? nm(route.via) : null
      x = addLog(
        x,
        cmd.side,
        `${n.ko} 전개${route.kind === 'ambush' ? ' (잠복 기습)' : route.kind === 'reinforce' && via ? ` (신속 증원: ${via.ko}에서)` : via ? ` (${via.ko}에서)` : route.kind === 'flank' ? ' (옆 경계)' : ''}`,
        `${n.en} deploys${route.kind === 'ambush' ? ' (Burrow Ambush)' : route.kind === 'reinforce' && via ? ` (Rapid Reinforcements from ${via.en})` : via ? ` (from ${via.en})` : route.kind === 'flank' ? ' (flank)' : ''}`,
      )
      // 자기 진입 경계가 아닌 곳으로 들어왔다 (광자 과충전: 들어온 즉시)
      if (getUnit(x, cmd.unit).flags?.includes('offEdge')) {
        h.onGame?.(x)
        x = (await gate(h, x, { kind: 'entered', unit: cmd.unit })).game
      }
      return x
    }
    case 'move': {
      const n = nm(cmd.unit)
      if (cmd.how === 'free') {
        const before = getUnit(g, cmd.unit)
        const moved = Math.max(0, ...cmd.models.map((m) => { const o = before.models.find((x) => x.id === m.id); return o ? Math.hypot(o.x - m.x, o.y - m.y) : 0 }))
        // 대표 모형만 그 거리를 가고 나머지는 대형 거리 안에서 다시 놓으므로 (사용자 2026-12-18), 다시 놓인 모형이 더 멀리 간 거리는 적지 않는다
        const d = Math.round(Math.min(moved, before.freeMove ?? moved) * 10) / 10
        const stayed = moved < 1e-6
        const x = updateUnit(placeAndTokens(g, cmd.side, cmd.unit, cmd.models), cmd.unit, { freeMove: undefined })
        return stayed ? x : addLog(x, cmd.side, `${n.ko} ${d}″ 이동 (행동 수에 안 셈)`, `${n.en} moves ${d}″ (free)`)
      }
      // 0″ 이동·질주는 위치 사수로 본다 (FAQ movement-6)
      const was = getUnit(g, cmd.unit)
      if (cmd.how !== 'disengage' && was.onField && cmd.models.every((m) => was.models.some((o) => o.id === m.id && Math.hypot(o.x - m.x, o.y - m.y) < 1e-6)))
        return addLog(g, cmd.side, `${n.ko} 위치 사수 (움직이지 않음)`, `${n.en} holds (did not move)`)
      let x = placeAndTokens(g, cmd.side, cmd.unit, cmd.models)
      if (cmd.how === 'disengage') {
        const penalty = disengagePenaltyApplies(g, getUnit(g, cmd.unit))
        x = updateUnit(x, cmd.unit, { disengaged: penalty })
        x = addLog(x, cmd.side, `${n.ko} 이탈${penalty ? ' (이번 공세 단계 사격·돌격 불가)' : ''}`, `${n.en} disengages${penalty ? ' (no shooting or charging this Assault Phase)' : ''}`)
      } else x = addLog(x, cmd.side, `${n.ko} ${cmd.how === 'run' ? '질주' : '이동'}`, `${n.en} ${cmd.how === 'run' ? 'runs' : 'moves'}`)
      h.onGame?.(x)
      return afterMove(h, x, cmd.unit)
    }
    case 'pileIn': {
      const n = nm(cmd.unit)
      return addLog(placeUnit(g, cmd.unit, cmd.models), cmd.side, `${n.ko} 대열 정비`, `${n.en} piles in`)
    }
    case 'hold': {
      const n = nm(cmd.unit)
      return addLog(g, cmd.side, `${n.ko} 위치 사수`, `${n.en} holds`)
    }
    case 'mission': {
      const a = missionActions(g, getUnit(g, cmd.unit)).find((m) => m.id === cmd.action)
      return a ? a.apply(g) : g
    }
    case 'attack':
      return attack(h, g, cmd.unit, cmd.target, weaponById(g, cmd.unit, cmd.weapon), cmd.kind, cmd.aim, cmd.models, cmd.flames)
    case 'charge': {
      const dashing = hasFlag(getUnit(g, cmd.unit), 'dashing')
      const x = (await charge(h, g, cmd.unit, cmd.target, cmd.targets)).game
      // 번개 질주: 두 번째 돌격을 마쳤으면 끝, 첫 돌격 뒤 갈 데가 있으면 'dashing'으로 (pendingDash)
      if (dashing) {
        const me = x.units.find((u) => u.uid === cmd.unit)
        return me ? updateUnit(x, cmd.unit, { flags: [...(me.flags ?? []), 'dashDone'] }) : x
      }
      const d = dashTargets(x, cmd.unit)
      return d.targets.length ? d.game : x
    }
    case 'end':
      return endActivation(h, g, cmd.unit)
    case 'relicDrop':
      return placeDroppedRelic(g, cmd.n, cmd.at)
    case 'dropSkip':
      return clearDropPoint(g, cmd)
    case 'displace':
      return placeDisplaced(g, cmd.i, cmd.at)
    case 'surpriseSkip':
      return addLog(updateUnit(g, cmd.decoy, { flags: [...(getUnit(g, cmd.decoy).flags ?? []), 'surpriseDone'] }), cmd.side, '까꿍!: 노바를 놓지 않음', 'Surprise!: no Nova set')
  }
}

/** 고른 자리로 배치할 수 있는지 (화면: 누른 자리 검사) */
export const placeModels = (g: Game, uid: string, at: XY, range: number) => placeTo(g, uid, at.x, at.y, range)

/* ───────── 기록 다시 돌리기 ───────── */

/**
 * 기록을 처음부터 다시 돌린다. 시드는 불러온 쪽이 setEngineRng(seeded(log.seed))로 맞춰 둔다.
 * 반응은 기록에 적힌 답으로, 기록이 어긋나면 (다른 엔진 버전 등) 오류를 던진다.
 */
export async function replayChoices(g0: Game, entries: ChoiceEntry[], h: FlowHooks = {}): Promise<Game> {
  let i = 0
  const hooks: FlowHooks = {
    ...h,
    ask: (side, _trig, options) => {
      const e = entries[i++]
      if (!e || !('r' in e)) throw new Error(`replay: expected reaction at ${i - 1}`)
      if (e.r.side !== side) throw new Error(`replay: reaction side ${e.r.side} ≠ ${side} at ${i - 1}`)
      return findReaction(options, e.r)
    },
    // 돌격 자리 답은 화면에서 둔 판에만 있다 (다음 줄이 { p }일 때만)
    placeCharge: () => {
      const e = entries[i]
      if (e && 'p' in e) {
        i++
        return e.p.models
      }
      return null
    },
    // 사상자 답도 화면에서 둔 판에만 있다 (다음 줄이 { k }일 때만)
    pickCasualties: () => {
      const e = entries[i]
      if (e && 'k' in e) {
        i++
        return e.k.ids
      }
      return null
    },
  }
  let g = g0
  while (i < entries.length) {
    const e = entries[i++]
    if (!('c' in e)) throw new Error(`replay: expected command at ${i - 1}`)
    g = await applyCommand(hooks, g, e.c)
  }
  return g
}
