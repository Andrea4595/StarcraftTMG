/**
 * 리플레이·텍스트 기록 (멀티 플레이 4단계).
 * 처음 상태(newGame) + 주사위 시드 + 선택 기록(명령·반응 답)을 처음부터 다시 돌려 단계마다 상태를 남긴다.
 * - 리플레이 화면은 이 단계들을 앞뒤로 넘겨 본다 (ReplayView.tsx).
 * - 텍스트 기록은 같은 단계들을 사람이 읽는 줄로 적는다: 남에게 보여 주거나 AI에게 플레이 평가를 받는 용도.
 * 다시 돌리는 동안만 엔진 주사위를 이 판의 시드로 바꾸고, 끝나면 원래 주사위로 되돌린다 (진행 중인 판에 영향 없음).
 */
import {
  applyCommand,
  findReaction,
  seeded,
  setEngineRng,
  type AttackEvent,
  type AttackRoll,
  type ChargeRoll,
  type ChoiceEntry,
  type Cmd,
  type FlowHooks,
  type Game,
  type LogEntry,
  type Model,
  type Side,
} from '../engine'

export interface ReplayAttack {
  e: AttackEvent
  roll: AttackRoll
}

/** 리플레이 한 단계: 판에 보이는 일(게임 기록 줄)이 생긴 명령 하나 + 그 앞뒤로 보이는 일 없는 명령들 */
export interface ReplayFrame {
  game: Game
  /** 이 단계의 명령들 (처음 단계는 비어 있다) */
  cmds: Cmd[]
  /** 선택 기록에서 이 단계가 끝난 자리 (채팅 n과 맞춘다) */
  end: number
  /** 이 단계에서 새로 생긴 게임 기록 줄 */
  lines: LogEntry[]
  attacks: ReplayAttack[]
  charges: ChargeRoll[]
}

export interface Replay {
  frames: ReplayFrame[]
  /** 기록을 끝까지 다시 돌리지 못했으면 (다른 엔진 버전의 기록 등) 그 까닭 */
  error?: string
}

const INCOMPLETE = new Error('incomplete')

/** 기록을 처음부터 다시 돌려 단계를 만든다 */
export async function buildReplay(g0: Game, seed: number, entries: ChoiceEntry[]): Promise<Replay> {
  const frames: ReplayFrame[] = [{ game: g0, cmds: [], end: 0, lines: [], attacks: [], charges: [] }]
  let i = 0
  let cur: { attacks: ReplayAttack[]; charges: ChargeRoll[] } = { attacks: [], charges: [] }
  const hooks: FlowHooks = {
    ask: (side, _trig, options) => {
      // 진행 중인 판: 마지막 명령의 반응을 아직 고르는 중이면 그 명령 앞까지만
      if (i >= entries.length) throw INCOMPLETE
      const e = entries[i++]
      if (!e || !('r' in e) || e.r.side !== side) throw new Error(`reaction expected at ${i - 1}`)
      return findReaction(options, e.r)
    },
    placeCharge: () => {
      const e = entries[i]
      if (e && 'p' in e) {
        i++
        return e.p.models
      }
      return null
    },
    pickCasualties: () => {
      const e = entries[i]
      if (e && 'k' in e) {
        i++
        return e.k.ids
      }
      return null
    },
    onAttack: (e, roll) => cur.attacks.push({ e, roll }),
    showCharge: async (_g, roll) => {
      cur.charges.push(roll)
    },
  }
  const prev = setEngineRng(seeded(seed))
  let error: string | undefined
  try {
    let g = g0
    while (i < entries.length) {
      const e = entries[i++]
      if (!('c' in e)) throw new Error(`command expected at ${i - 1}`)
      cur = { attacks: [], charges: [] }
      const before = g.log.length
      g = await applyCommand(hooks, g, e.c)
      const lines = g.log.slice(before)
      const last = frames[frames.length - 1]
      if (lines.length || cur.attacks.length || frames.length === 1) frames.push({ game: g, cmds: [e.c], end: i, lines, attacks: cur.attacks, charges: cur.charges })
      else {
        // 보이는 일이 없는 명령 (활성화 끝, 라운드 시작 등)은 앞 단계에 붙인다
        last.game = g
        last.cmds.push(e.c)
        last.end = i
        last.charges.push(...cur.charges)
      }
    }
  } catch (err) {
    if (err !== INCOMPLETE) error = (err as Error).message
  } finally {
    setEngineRng(prev)
  }
  return { frames, error }
}

/* ───────── 텍스트 기록 ───────── */

export interface ReplayChat {
  side: Side | null
  text: string
  /** 보낼 때까지 실행한 선택 기록 줄 수 */
  n: number
}

export interface TextMeta {
  lang: 'ko' | 'en'
  /** 쪽 이름 (같은 종족이면 색을 붙인 이름) */
  sideName: (s: Side) => string
  /** 로스터 이름 */
  rosters?: Partial<Record<Side, string>>
  /** 업그레이드 이름 (유닛 uid → 이름들) */
  upgrades?: Record<string, string[]>
  date?: Date
  seed?: number
  /** 다시 돌리지 못한 까닭 */
  error?: string
}

const PHASE: Record<string, [string, string]> = {
  rolloff: ['굴림 대결', 'Roll-off'],
  movement: ['이동 단계', 'Movement Phase'],
  assault: ['공세 단계', 'Assault Phase'],
  combat: ['전투 단계', 'Combat Phase'],
  control: ['득점·정리', 'Scoring'],
  vp: ['득점·정리', 'Scoring'],
  gameOver: ['게임 종료', 'Game over'],
}

const r1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1)
const center = (ms: Model[]) => ({ x: ms.reduce((s, m) => s + m.x, 0) / ms.length, y: ms.reduce((s, m) => s + m.y, 0) / ms.length })
const dice = (d: number[]) => `[${d.join(' ')}]`

/** 유닛 자리 바뀜: 가장 많이 움직인 모형 거리와 새 중심 */
function moved(before: Game, after: Game, uid: string): { dist: number; at: { x: number; y: number } } | null {
  const a = after.units.find((u) => u.uid === uid)
  if (!a || !a.onField || !a.models.length) return null
  const b = before.units.find((u) => u.uid === uid)
  let dist = 0
  if (b?.onField)
    for (const m of a.models) {
      const o = b.models.find((x) => x.id === m.id)
      if (o) dist = Math.max(dist, Math.hypot(o.x - m.x, o.y - m.y))
    }
  return { dist: b?.onField ? dist : -1, at: center(a.models) }
}

function attackLines(a: ReplayAttack, ko: boolean): string[] {
  const r = a.roll
  const out: string[] = []
  const hit: string[] = []
  if (r.hitDice.length) hit.push(ko ? `명중 ${r.hitTarget}+ ${dice(r.hitDice)} → 명중 ${r.hits}` : `To hit ${r.hitTarget}+ ${dice(r.hitDice)} → ${r.hits} hit(s)`)
  else hit.push(ko ? `명중 ${r.hits}` : `${r.hits} hit(s)`)
  if (r.surged) hit.push(ko ? `상성 ${r.surged} (방어 없이 피해)` : `${r.surged} surge (no save)`)
  out.push(hit.join(', '))
  const def: string[] = []
  if (r.defDice.length) def.push(ko ? `방어 ${r.armTarget}+ ${dice(r.defDice)}` : `Save ${r.armTarget}+ ${dice(r.defDice)}`)
  if (r.evade?.dice.length) def.push(ko ? `회피 ${r.evade.target}+ ${dice(r.evade.dice)}` : `Evade ${r.evade.target}+ ${dice(r.evade.dice)}`)
  def.push(ko ? `피해 ${r.totalDamage}${r.damagePer > 1 ? ` (${r.damageDice}×${r.damagePer})` : ''}, ${r.removed}기 제거` : `${r.totalDamage} damage${r.damagePer > 1 ? ` (${r.damageDice}×${r.damagePer})` : ''}, ${r.removed} removed`)
  out.push(def.join(', '))
  return out
}

/** 한 단계의 자세한 줄: 움직인 거리·자리, 돌격 굴림, 공격 주사위 */
export function frameDetails(before: Game, f: ReplayFrame, ko: boolean, coords = true): string[] {
  const T = (k: string, e: string) => (ko ? k : e)
  const out: string[] = []
  // 자리: 전개·이동·배치·돌격한 유닛의 새 자리
  const shown = new Set<string>()
  for (const c of f.cmds) {
    const uid = c.t === 'deploy' || c.t === 'move' || c.t === 'place' || c.t === 'pileIn' || c.t === 'charge' ? c.unit : null
    if (!uid || shown.has(uid)) continue
    shown.add(uid)
    const m = moved(before, f.game, uid)
    if (!m || (m.dist >= 0 && m.dist < 0.05)) continue
    const dist = m.dist >= 0 ? T(`최대 ${r1(m.dist)}″ 움직임`, `moved up to ${r1(m.dist)}″`) : ''
    const at = coords ? `${T('중심', 'centre')} (${r1(m.at.x)}, ${r1(m.at.y)})` : ''
    if (dist || at) out.push([dist, at].filter(Boolean).join(', '))
  }
  for (const ch of f.charges)
    out.push(`${T(`돌격 굴림 ${ch.die}${ch.extraDie !== undefined ? `·${ch.extraDie}` : ''} → ${r1(ch.distance)}″ (필요 ${r1(ch.need)}″) ${ch.success ? '성공' : '실패'}`, `Charge roll ${ch.die}${ch.extraDie !== undefined ? `·${ch.extraDie}` : ''} → ${r1(ch.distance)}″ (needed ${r1(ch.need)}″) ${ch.success ? 'success' : 'fail'}`)}`)
  for (const a of f.attacks) out.push(...attackLines(a, ko))
  return out
}

/** 판 전체를 사람이 읽는 텍스트로 (채팅은 보낸 자리에 끼운다) */
export function replayText(rp: Replay, chat: ReplayChat[], meta: TextMeta): string {
  const ko = meta.lang === 'ko'
  const T = (k: string, e: string) => (ko ? k : e)
  const L = (l: { ko: string; en: string }) => (ko ? l.ko : l.en)
  const g0 = rp.frames[0].game
  const end = rp.frames[rp.frames.length - 1].game
  const cfg = g0.config
  const side = (s: Side | null) => (s ? meta.sideName(s) : T('공통', 'System'))
  const out: string[] = []
  out.push(T('StarCraft TMG 시뮬레이터 게임 기록', 'StarCraft TMG simulator game record'))
  if (meta.date) out.push(`${T('날짜', 'Date')}: ${meta.date.toISOString().slice(0, 16).replace('T', ' ')} UTC`)
  out.push(`${T('임무', 'Mission')}: ${L(cfg.mission.name)}${cfg.deployment ? ` / ${T('전장', 'Battlefield')}: ${L(cfg.deployment.name)}` : ''} / ${T('라운드', 'Rounds')}: ${cfg.mission.side.length}`)
  out.push(T(`판: ${cfg.board.w}×${cfg.board.h}″, 좌표는 왼쪽 위 (0, 0)에서 인치`, `Board: ${cfg.board.w}×${cfg.board.h}″, coordinates in inches from top-left (0, 0)`))
  for (const s of ['A', 'B'] as Side[]) {
    const z = cfg.zones?.find((x) => x.side === s)
    const c = z ? center(z.poly.map(([x, y]) => ({ x, y }) as Model)) : { x: cfg.board.w / 2, y: s === 'A' ? cfg.board.h : 0 }
    out.push(T(`${meta.sideName(s)} 영향권 중심: (${r1(c.x)}, ${r1(c.y)})`, `${meta.sideName(s)} zone centre: (${r1(c.x)}, ${r1(c.y)})`))
  }
  if (cfg.markers.length) out.push(`${T('마커', 'Markers')}: ${cfg.markers.map((m) => `${m.n} (${r1(m.x)}, ${r1(m.y)})`).join(', ')}`)
  if (cfg.terrain?.length) {
    const kinds: Record<string, [string, string]> = {
      wall: ['벽', 'wall'],
      building: ['건물', 'building'],
      crates: ['상자', 'crates'],
      grass: ['수풀', 'bush'],
      rock: ['바위', 'rock'],
      barricade: ['방벽', 'barricade'],
      ruin: ['폐허', 'ruin'],
    }
    out.push(
      `${T('지형', 'Terrain')}: ` +
        cfg.terrain
          .map((tr) => {
            const c = center(tr.poly as Model[])
            const k = tr.look === 'rubble' ? T('잔해', 'rubble') : tr.look === 'cracked' ? T('금 간 벽', 'cracked wall') : tr.look === 'debris' ? T('잔해 더미', 'debris') : L({ ko: kinds[tr.kind]?.[0] ?? tr.kind, en: kinds[tr.kind]?.[1] ?? tr.kind })
            return `${k}${T(' 크기 ', ' size ')}${tr.size}${tr.top ? T('(고지대)', ' (high ground)') : ''} (${r1(c.x)}, ${r1(c.y)})`
          })
          .join(', '),
    )
  }
  out.push(`${T('주사위 시드', 'Dice seed')}: ${meta.seed ?? '-'}`)
  for (const s of ['A', 'B'] as Side[]) {
    out.push('')
    out.push(`[${side(s)}] ${s === 'A' ? T('청색', 'Blue') : T('적색', 'Red')}${meta.rosters?.[s] ? ` · ${T('로스터', 'Roster')} "${meta.rosters[s]}"` : ''}`)
    for (const u of g0.units.filter((x) => x.side === s)) {
      const up = meta.upgrades?.[u.uid]
      out.push(`  - ${L(u.card.name)} ×${u.models.length}${up?.length ? ` (${T('업그레이드', 'upgrades')}: ${up.join(', ')})` : ''}`)
    }
    const cards = g0.cards?.[s] ?? []
    if (cards.length) out.push(`  ${T('카드', 'Cards')}: ${cards.map((c) => L(c.card.name)).join(', ')}`)
  }

  // 채팅: 보낸 자리 (선택 기록 줄 수) 뒤의 첫 단계 끝에
  const chatAt = new Map<number, ReplayChat[]>()
  const lastFrame = rp.frames.length - 1
  for (const c of chat) {
    let k = rp.frames.findIndex((f) => f.end >= c.n)
    if (k < 0) k = lastFrame
    chatAt.set(k, [...(chatAt.get(k) ?? []), c])
  }
  const sayChat = (k: number) => {
    for (const c of chatAt.get(k) ?? []) out.push(`  💬 ${side(c.side)}: ${c.text}`)
  }

  let round = 0
  let phase = ''
  sayChat(0)
  for (let k = 1; k < rp.frames.length; k++) {
    const f = rp.frames[k]
    const before = rp.frames[k - 1].game
    for (const l of f.lines) {
      if (l.round !== round) {
        round = l.round
        phase = ''
        out.push('')
        out.push(T(`===== ${round}라운드 =====`, `===== Round ${round} =====`))
      }
      if (l.phase !== phase) {
        phase = l.phase
        out.push(`-- ${L({ ko: PHASE[phase]?.[0] ?? phase, en: PHASE[phase]?.[1] ?? phase })} --`)
      }
      out.push(`[${side(l.side)}] ${L(l)}`)
    }
    for (const d of frameDetails(before, f, ko)) out.push(`    ${d}`)
    sayChat(k)
  }

  out.push('')
  out.push(T('===== 결과 =====', '===== Result ====='))
  if (end.phase === 'gameOver') {
    const w = end.vp.A === end.vp.B ? null : end.vp.A > end.vp.B ? 'A' : 'B'
    out.push(`${side('A')} ${end.vp.A} : ${end.vp.B} ${side('B')} — ${w ? T(`${side(w)} 승리`, `${side(w)} wins`) : T('무승부', 'Draw')}`)
  } else out.push(T(`진행 중 (${end.round}라운드), 승점 ${end.vp.A} : ${end.vp.B}`, `In progress (round ${end.round}), VP ${end.vp.A} : ${end.vp.B}`))
  for (const e of end.vpLog ?? []) out.push(`  ${T(`${e.round}R`, `R${e.round}`)} ${side(e.side)} +${e.vp} ${L(e)}`)
  for (const s of ['A', 'B'] as Side[]) {
    const left = end.units.filter((u) => u.side === s && u.models.length > 0)
    out.push(`  ${side(s)} ${T('남은 유닛', 'units left')}: ${left.length ? left.map((u) => `${L(u.card.name)} ×${u.models.length}${u.onField ? '' : T(' (예비)', ' (reserve)')}`).join(', ') : T('없음', 'none')}`)
  }
  if (meta.error) out.push(T(`(기록 일부를 다시 돌리지 못함: ${meta.error})`, `(Could not replay part of the record: ${meta.error})`))
  return out.join('\n') + '\n'
}

/** 텍스트 파일 내려받기 */
export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
