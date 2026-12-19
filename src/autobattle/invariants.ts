/**
 * 불변식 검사기: 자동 대전의 매 상태가 규칙상 있을 수 없는 모습인지 본다.
 * AI를 학습시키기 전에 환경(엔진)이 정확한지 확인하는 용도. 위반은 버그 후보이고, 판·라운드·단계와 함께 남긴다.
 *
 * 검사 항목
 * - offBoard: 판 위 모형 베이스가 판 밖으로 나감 (8.5.3)
 * - overlap: 판 위 두 모형 베이스가 겹침 (8.5.3, 공중 유닛도 겹친 채 끝낼 수 없다)
 * - terrain: 지나갈 수 없는 지형·크기 0·1 지형·지붕 가장자리에 걸친 모형 (8.5.3, 11장)
 * - elevation: 한 유닛 모형들이 서로 다른 높이에 있는데 대형 연결선이 접근 지점으로 이어지지 않음
 *   (FAQ movement-5: 연결선이 접근 지점을 지나면 높이가 달라도 된다. 지형을 넘나드는 랩터 변종은 뺀다)
 * - coherency: 움직인 뒤 대형 거리·대형 연결선이 깨짐 (4.4). 사상자로 깨진 것은 규칙상 허용이라 뺀다
 * - doubleActivation: 한 단계에 같은 유닛이 두 번 활성화됨 (명령·카사르 디 템플라리처럼 활성화 마커를 치운 만큼은 허용)
 * - damage: 피해 마커가 음수거나, 모형 없는 유닛에 피해가 남음
 * - engage: 움직이거나 새로 놓인 유닛이 돌격이 아닌데 적의 교전 범위(1″) 안에서 끝남 (8.5.3, 7.2). 전투 단계의 근접 이동, 돌격 성공·자리 조정은 허용
 * - supply: 전장의 현재 인구수 합이 보급품 한도를 넘음 (6.2, 8.5.5, 11장 SUMMON)
 * - alternation: 상대에게 활성화할 유닛이 남았는데 같은 플레이어가 잇달아 활성화함 (8.4). 추가 활성화(카사르 등)는 뺀다
 * - firstActivation: 단계의 첫 활성화가 선공 마커를 가진 플레이어가 아님 (8.4). 선공 쪽에 활성화할 유닛이 없으면 뺀다
 * - oncePerGame: 게임당 한 번 능력을 같은 유닛(또는 같은 플레이어)이 두 번 씀 (2.7.1)
 */
import { CONTACT, alive, coherencyLinked, engagedWith, inCoherency, isFlying, onBoard } from '../engine/geometry'
import { availableSupply, eligibleUnits } from '../engine/game'
import { baseDist } from '../engine/shape'
import { overlapsTerrain, standOn } from '../engine/terrain'
import { hasAbility, hasFlag } from '../engine/abilities'
import type { Game, Unit } from '../engine/types'

export type InvariantKind =
  | 'offBoard'
  | 'overlap'
  | 'terrain'
  | 'elevation'
  | 'coherency'
  | 'doubleActivation'
  | 'damage'
  | 'engage'
  | 'supply'
  | 'alternation'
  | 'firstActivation'
  | 'oncePerGame'

export interface Violation {
  kind: InvariantKind
  round: number
  phase: string
  uid: string
  /** 사람이 읽는 설명 */
  detail: string
}

const field = (g: Game) => g.units.filter((u) => u.onField && alive(u))
const posKey = (u: Unit) => u.models.map((m) => `${m.id}:${m.x.toFixed(3)},${m.y.toFixed(3)}`).join(';')
const idsKey = (u: Unit) => u.models.map((m) => m.id).join(',')

/**
 * 상태를 차례로 받아 새로 생긴 위반만 돌려주는 검사기를 만든다.
 * 같은 유닛의 같은 위반은 그대로 이어지는 동안 한 번만 센다.
 */
export function invariantChecker(): (g: Game) => Violation[] {
  const prevPos = new Map<string, string>()
  const prevIds = new Map<string, string>()
  const prevActivated = new Map<string, boolean>()
  const activations = new Map<string, number>()
  const resets = new Map<string, number>()
  const open = new Set<string>()
  const prevEngaged = new Map<string, Set<string>>()
  let logLen = 0
  let lastAbility = ''
  let stage = ''
  // 직전 상태: 플레이어별 활성화할 수 있는 유닛 수, 추가 활성화 여부
  let prevEligible: Record<'A' | 'B', number> | null = null
  let prevExtra = false
  /** 잇단 활성화(집행자의 의지 등): 받은 쪽이 첫 활성화를 마치면 bonusTurn이 지워지니, 그다음 같은 쪽 활성화 한 번을 뺀다 */
  let prevBonus: 'A' | 'B' | null = null
  let bonusNext: 'A' | 'B' | null = null
  let prevFirst: 'A' | 'B' | null = null
  let lastActor: 'A' | 'B' | null = null
  /** 직전 상태의 차례. 상대 유닛을 '활성화한 것으로' 만드는 능력(Crushing Grip, Admiral of the Infested)은 번갈아 보기에서 뺀다 */
  let prevTurn: 'A' | 'B' | null = null

  return (g) => {
    const out: Violation[] = []
    const now = new Set<string>()
    const flag = (kind: InvariantKind, u: Unit, detail: string) => {
      const key = `${kind}|${u.uid}|${detail}`
      now.add(key)
      if (!open.has(key)) out.push({ kind, round: g.round, phase: g.phase, uid: u.uid, detail })
    }
    const st = `${g.round}:${g.phase}`
    if (st !== stage) {
      stage = st
      activations.clear()
      resets.clear()
      prevActivated.clear()
      lastActor = null
    }
    const units = field(g)
    for (const u of units) {
      for (const m of u.models) if (!onBoard(g, m, u.base)) flag('offBoard', u, `model ${m.id}`)
      for (const m of u.models) {
        const t = overlapsTerrain(g, u, m)
        if (t) flag('terrain', u, `model ${m.id} on ${t.kind}${t.size}`)
      }
      // 대형: 이번 상태에서 움직였고 모형 수는 그대로일 때만 (사상자로 끊긴 대형은 위반이 아니다)
      const moved = prevPos.has(u.uid) && prevPos.get(u.uid) !== posKey(u) && prevIds.get(u.uid) === idsKey(u)
      // 높이: 지붕 위와 아래에 나뉜 모형이 접근 지점으로 이어지지 않으면 위반. 새로 놓였거나 움직였을 때만
      if ((moved || !prevPos.has(u.uid)) && !isFlying(u) && u.models.length > 1 && !hasAbility(u, 'Raptor Strain')) {
        const tops = new Set(u.models.map((m) => standOn(g, m)?.id ?? 'ground'))
        if (tops.size > 1 && !coherencyLinked(g, u, u.models)) flag('elevation', u, [...tops].join('/'))
      }
      if (moved && u.models.length > 1) {
        if (!inCoherency(u)) flag('coherency', u, 'distance')
        else if (!coherencyLinked(g, u, u.models)) flag('coherency', u, 'link')
      }
      if (u.damage < 0) flag('damage', u, `damage ${u.damage}`)
    }
    const actors: Unit[] = []
    for (const u of g.units) {
      if (!alive(u) && u.damage > 0) flag('damage', u, `dead with damage ${u.damage}`)
      // 활성화: 이번 단계에 false → true로 바뀐 횟수
      const was = prevActivated.get(u.uid)
      if (!u.activated && was === true) resets.set(u.uid, (resets.get(u.uid) ?? 0) + 1)
      if (u.activated && was === false) {
        const n = (activations.get(u.uid) ?? 0) + 1
        activations.set(u.uid, n)
        if (n > 1 + (resets.get(u.uid) ?? 0)) flag('doubleActivation', u, `${n} times`)
        if (!prevTurn || u.side === prevTurn) actors.push(u)
      }
      prevActivated.set(u.uid, u.activated)
      // 게임당 한 번
      const used = u.gameUsed ?? []
      const dup = used.find((id, i) => used.indexOf(id) !== i)
      // Microfactory: Scarab은 매번 다시 쓸 수 있다
      if (dup && !(/Scarab$/.test(dup) && hasAbility(u, 'Microfactory'))) flag('oncePerGame', u, dup)
    }
    const once = g.onceUsed ?? []
    const dupOnce = once.find((id, i) => once.indexOf(id) !== i)
    const anyUnit = g.units[0]
    if (dupOnce && anyUnit) flag('oncePerGame', anyUnit, dupOnce)
    // 번갈아 활성화 (8.4): 한 상태에 한 유닛만 새로 활성화될 때 본다 (반응으로 함께 활성화되는 경우는 뺀다)
    if (actors.length === 1 && prevEligible && ['movement', 'assault', 'combat'].includes(g.phase)) {
      const u = actors[0]
      const foe = u.side === 'A' ? 'B' : 'A'
      // 첫 라운드 이동 단계는 굴림 대결 승자가 먼저 할 쪽을 고를 수 있어 뺀다 (8.1)
      const chosen = g.round === 1 && g.phase === 'movement'
      if (lastActor === null && !chosen && prevFirst && u.side !== prevFirst && prevEligible[prevFirst] > 0 && !prevExtra) flag('firstActivation', u, `first player ${prevFirst}`)
      // 활성화 마커를 치우고 다시 활성화(명령 등)한 것은 추가 활성화다
      const again = (resets.get(u.uid) ?? 0) > 0
      const bonus = bonusNext === u.side
      if (lastActor === u.side && prevEligible[foe] > 0 && !prevExtra && !again && !bonus) flag('alternation', u, `${u.side} twice while ${foe} had ${prevEligible[foe]}`)
      bonusNext = prevBonus === u.side && !g.bonusTurn ? u.side : null
      lastActor = u.side
    } else if (actors.length) lastActor = actors[actors.length - 1].side
    // 교전 범위: 이번 상태에 움직였거나 새로 놓인 유닛이 새 적과 교전하게 됐는데 돌격이 아니면 위반
    const fresh = g.log.slice(Math.min(logLen, g.log.length))
    // 사이오닉 전송(그림자 자리로 이동)은 교전 범위 안에 끝나도 된다 (#321)
    const charged = fresh.some((l) => / charges |charge position|Explosive Charge|Proximity Detonation|Psionic Transfer: .* moves to the token/.test(l.en))
    // 공세 단계의 배치(PLACE)는 교전 범위 안에 놓아도 된다 (11장 PLACE)
    for (const l of fresh) if (l.use === 'ability' || l.use === 'card') lastAbility = l.en
    for (const u of units) {
      const now = new Set(engagedWith(g, u).map((e) => e.uid))
      const before = prevEngaged.get(u.uid) ?? new Set<string>()
      const movedNow = !prevPos.has(u.uid) || prevPos.get(u.uid) !== posKey(u)
      const added = [...now].filter((x) => !before.has(x))
      const placed = g.phase === 'assault' && lastAbility.includes(u.card.name.en) && /PLACE/.test(lastAbility)
      if (added.length && movedNow && g.phase !== 'combat' && !charged && !placed && !hasFlag(u, 'explode')) flag('engage', u, `ends within 1″ of ${added.join(', ')}`)
    }
    // 보급품 한도
    for (const side of ['A', 'B'] as const) {
      const left = availableSupply(g, side)
      const any = units.find((u) => u.side === side)
      if (left < 0 && any) flag('supply', any, `side ${side} over by ${-left}`)
    }
    // 겹침: 판 위 모든 모형 쌍
    const all = units.flatMap((u) => u.models.map((m) => ({ u, m })))
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i]
        const b = all[j]
        if (Math.hypot(a.m.x - b.m.x, a.m.y - b.m.y) > a.u.r + b.u.r) continue
        if (baseDist(a.m, a.u.base, b.m, b.u.base) < -CONTACT) flag('overlap', a.u, `${a.m.id} × ${b.u.uid}#${b.m.id}`)
      }
    for (const u of units) {
      prevPos.set(u.uid, posKey(u))
      prevIds.set(u.uid, idsKey(u))
      prevEngaged.set(u.uid, new Set(engagedWith(g, u).map((e) => e.uid)))
    }
    for (const uid of [...prevPos.keys()]) if (!units.some((u) => u.uid === uid)) {
      prevPos.delete(uid)
      prevEngaged.delete(uid)
    }
    // 패스한 쪽은 더 활성화하지 않는다 (8.2.1)
    const can = (side: 'A' | 'B') => (g.passed.includes(side) ? 0 : eligibleUnits(g, side).length)
    prevEligible = { A: can('A'), B: can('B') }
    prevExtra = !!(g.bonusTurn || g.forcedNext || g.firstClaim)
    prevBonus = (g.bonusTurn as 'A' | 'B' | undefined) ?? null
    prevFirst = g.firstPlayer
    prevTurn = (g.turn as 'A' | 'B' | undefined) ?? null
    logLen = g.log.length
    open.clear()
    for (const k of now) open.add(k)
    return out
  }
}
