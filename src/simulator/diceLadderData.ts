import type { AttackRoll } from '../engine'

/** 주사위 사다리(DiceLadder)에 그릴 값. 엔진 굴림이 없어도(튜토리얼) 이것만 만들면 그린다 */
export interface LadderRoll {
  /** 열 순서 그대로의 눈 */
  dice: number[]
  /** 성공한 열 (명중 / 막음 / 회피) */
  ok: boolean[]
  /** n 이상이면 성공 (줄 이름 옆에 표시) */
  target: number
}

export interface LadderData {
  /** 명중 굴림 (충격이면 충격 굴림) */
  hit: LadderRoll & { label?: { ko: string; en: string } }
  /** 같이 굴린 상성 주사위 */
  surge?: { value: number; applies: boolean }
  /** 명중한 열 중 방어 굴림 없이 바로 피해로 가는 열 (상성·치명타) */
  skip: number[]
  /** 방어 굴림. dice는 방어 굴림을 하는 열(명중 − skip) 순서대로 */
  armour: LadderRoll
  /** 회피 굴림. dice는 못 막은 열(+skip) 순서대로 */
  evade?: LadderRoll & { why?: { ko: string; en: string } }
  /** 피해 주사위 한 개당 피해 */
  damagePer: number
}

/** 줄 이름 = 이 줄이 처음 보이는 단계 */
export type LadderStep = 'hit' | 'surge' | 'defense' | 'evade' | 'damage'
export const ORDER: LadderStep[] = ['hit', 'surge', 'defense', 'evade', 'damage']

export function ladderFromRoll(roll: AttackRoll): LadderData {
  const hitOk = roll.hitDice.map((v, i) => v >= (roll.hitTargets?.[i] ?? roll.hitTarget) || !!roll.precisionIdx?.includes(i))
  const hitCols = hitOk.flatMap((ok, i) => (ok ? [i] : []))
  const armN = roll.defDice.length
  // 방어 굴림은 앞쪽 명중 열부터, 상성·치명타로 바로 피해가 되는 건 뒤쪽 열
  const skip = hitCols.slice(armN, armN + Math.max(0, roll.surged))
  return {
    hit: { dice: roll.hitDice, ok: hitOk, target: roll.hitTarget, label: roll.kind === 'impact' ? { ko: '충격', en: 'Impact' } : undefined },
    surge: roll.surge ? { value: roll.surge.value, applies: roll.surge.applies } : undefined,
    skip,
    armour: { dice: roll.defDice, ok: roll.defDice.map((v, i) => v >= roll.armTarget || !!roll.toughIdx?.includes(i)), target: roll.armTarget },
    evade:
      roll.evade && roll.evade.dice.length
        ? { dice: roll.evade.dice, ok: roll.evade.dice.map((v) => v >= roll.evade!.target), target: roll.evade.target, why: roll.evadeWhy }
        : undefined,
    damagePer: roll.damagePer,
  }
}
