/**
 * 불변식 검사기: 자동 대전의 매 상태가 규칙상 있을 수 없는 모습인지 본다.
 * AI를 학습시키기 전에 환경(엔진)이 정확한지 확인하는 용도. 위반은 버그 후보이고, 판·라운드·단계와 함께 남긴다.
 *
 * 검사 항목
 * - offBoard: 판 위 모형 베이스가 판 밖으로 나감 (8.5.3)
 * - overlap: 판 위 두 모형 베이스가 겹침 (8.5.3, 공중 유닛도 겹친 채 끝낼 수 없다)
 * - terrain: 지나갈 수 없는 지형·크기 0·1 지형·지붕 가장자리에 걸친 모형 (8.5.3, 11장)
 * - elevation: 한 유닛 모형들이 서로 다른 높이에 있음 (엔진 가정. 지형을 넘나드는 랩터 변종은 뺀다)
 * - coherency: 움직인 뒤 대형 거리·대형 연결선이 깨짐 (4.4). 사상자로 깨진 것은 규칙상 허용이라 뺀다
 * - doubleActivation: 한 단계에 같은 유닛이 두 번 활성화됨 (명령·카사르 디 템플라리처럼 활성화 마커를 치운 만큼은 허용)
 * - damage: 피해 마커가 음수거나, 모형 없는 유닛에 피해가 남음
 * - engage: 움직이거나 새로 놓인 유닛이 돌격이 아닌데 적의 교전 범위(1″) 안에서 끝남 (8.5.3, 7.2). 전투 단계의 근접 이동, 돌격 성공·자리 조정은 허용
 * - supply: 전장의 현재 인구수 합이 보급품 한도를 넘음 (6.2, 8.5.5, 11장 SUMMON)
 */
import { CONTACT, alive, coherencyLinked, engagedWith, inCoherency, isFlying, onBoard } from '../engine/geometry'
import { availableSupply } from '../engine/game'
import { baseDist } from '../engine/shape'
import { overlapsTerrain, standOn } from '../engine/terrain'
import { hasAbility, hasFlag } from '../engine/abilities'
import type { Game, Unit } from '../engine/types'

export type InvariantKind = 'offBoard' | 'overlap' | 'terrain' | 'elevation' | 'coherency' | 'doubleActivation' | 'damage' | 'engage' | 'supply'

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
    }
    const units = field(g)
    for (const u of units) {
      for (const m of u.models) if (!onBoard(g, m, u.base)) flag('offBoard', u, `model ${m.id}`)
      for (const m of u.models) {
        const t = overlapsTerrain(g, u, m)
        if (t) flag('terrain', u, `model ${m.id} on ${t.kind}${t.size}`)
      }
      if (!isFlying(u) && u.models.length > 1 && !hasAbility(u, 'Raptor Strain')) {
        const tops = new Set(u.models.map((m) => standOn(g, m)?.id ?? 'ground'))
        if (tops.size > 1) flag('elevation', u, [...tops].join('/'))
      }
      // 대형: 이번 상태에서 움직였고 모형 수는 그대로일 때만
      const moved = prevPos.has(u.uid) && prevPos.get(u.uid) !== posKey(u) && prevIds.get(u.uid) === idsKey(u)
      if (moved && u.models.length > 1) {
        if (!inCoherency(u)) flag('coherency', u, 'distance')
        else if (!coherencyLinked(g, u, u.models)) flag('coherency', u, 'link')
      }
      if (u.damage < 0) flag('damage', u, `damage ${u.damage}`)
    }
    for (const u of g.units) {
      if (!alive(u) && u.damage > 0) flag('damage', u, `dead with damage ${u.damage}`)
      // 활성화: 이번 단계에 false → true로 바뀐 횟수
      const was = prevActivated.get(u.uid)
      if (!u.activated && was === true) resets.set(u.uid, (resets.get(u.uid) ?? 0) + 1)
      if (u.activated && was === false) {
        const n = (activations.get(u.uid) ?? 0) + 1
        activations.set(u.uid, n)
        if (n > 1 + (resets.get(u.uid) ?? 0)) flag('doubleActivation', u, `${n} times`)
      }
      prevActivated.set(u.uid, u.activated)
    }
    // 교전 범위: 이번 상태에 움직였거나 새로 놓인 유닛이 새 적과 교전하게 됐는데 돌격이 아니면 위반
    const fresh = g.log.slice(Math.min(logLen, g.log.length))
    const charged = fresh.some((l) => / charges |charge position|Explosive Charge|Proximity Detonation/.test(l.en))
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
    logLen = g.log.length
    open.clear()
    for (const k of now) open.add(k)
    return out
  }
}
