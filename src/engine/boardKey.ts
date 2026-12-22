/**
 * 판 위 배치의 지문 (자리·경로 계산 캐시용). 한 수 앞 보기는 같은 배치를 판 복사본마다 다시 계산한다
 * (표본마다 같은 수를 돌리면 판이 같다): 판 객체가 달라도 배치가 같으면 같은 답을 쓴다.
 * 모형 자리·상태·표시·토큰·단계를 담고, 지형은 config 객체로 나눈다 (거대 유닛이 지형을 밀면 config가 바뀐다).
 */
import type { Game, Unit } from './types'

const keys = new WeakMap<Game, string>()

/** 유닛 하나의 지문 (자리·상태·표시) */
export function unitKey(u: Unit): string {
  let s = `${u.uid}|${u.side}|${u.onField ? 1 : 0}|${u.base.a},${u.base.b}|${u.freeMove ?? ''}|${u.disengaged ? 1 : 0}|${(u.statuses ?? []).join(',')}|${(u.flags ?? []).join(',')}|`
  for (const m of u.models) s += `${m.id}:${m.x},${m.y},${m.rot ?? ''};`
  return s
}

/** 판 전체 배치의 지문 (판 객체마다 한 번 만든다) */
export function boardKey(g: Game): string {
  let k = keys.get(g)
  if (k === undefined) {
    k = `${g.phase}|${JSON.stringify(g.tokens ?? [])}|${g.units.map(unitKey).join('/')}`
    keys.set(g, k)
  }
  return k
}

/**
 * 배치 지문으로 찾는 캐시: 지형(config)마다 따로, limit개를 넘으면 가장 먼저 넣은 것부터 버린다.
 * 값은 같은 배치에서 다시 계산해도 같은 결과여야 한다 (무작위·판 밖 상태를 쓰지 않는 계산만)
 */
export function boardCache<V>(limit = 4000) {
  const byConfig = new WeakMap<object, Map<string, V>>()
  return {
    get(g: Game, key: string): V | undefined {
      return byConfig.get(g.config)?.get(key)
    },
    set(g: Game, key: string, v: V) {
      let m = byConfig.get(g.config)
      if (!m) byConfig.set(g.config, (m = new Map()))
      if (m.size >= limit) m.delete(m.keys().next().value!)
      m.set(key, v)
    },
  }
}
