/**
 * 2장 주사위와 피해: 공세 단계에서 이미 맞붙은 판으로 시작해, 사격 두 번으로 주사위가
 * 명중 → 상성 → 방어 → 회피 → 피해로 어떻게 줄어드는지 한 단계씩 본다 (8.7.4).
 *
 * 1. 해병 → 저글링 (교전 중 아님): 상성 유형(경장갑)이 맞아 상성 주사위만큼 바로 피해, 회피 없음.
 * 2. 불곰 → 붙어 있는 저글링: 상성 유형(중장갑)이 안 맞아 상성 주사위는 버리고, 교전 중이라 회피 굴림.
 */
import { alive, eligibleUnits, type Game, type Side, type Unit } from '../../engine'
import { canShoot, card, evadeText, frontlines, terranVsZerg, type CoachLine, type Lesson, type LessonUi } from './lessons'

const ME: Side = 'A'

const stages = [
  { ko: '주사위 수', en: 'Dice count' },
  { ko: '명중', en: 'Hit' },
  { ko: '상성', en: 'Surge' },
  { ko: '방어', en: 'Armour' },
  { ko: '회피', en: 'Evade' },
  { ko: '피해', en: 'Damage' },
]
const STAGE_OF = { cards: 0, hit: 1, surge: 2, defense: 3, evade: 4, damage: 5 } as const

const isMarine = (u: Unit) => u.card.id === 'Marine'
const myUnit = (g: Game, id: string) => g.units.find((u) => u.side === ME && u.card.id === id)

/** 판에 미리 놓는다: 해병은 왼쪽, 저글링 한 무리는 5″쯤 위, 불곰은 오른쪽에서 다른 저글링과 맞붙어 있다 */
function build(g0: Game): Game {
  const units = g0.units.map((u) => ({ ...u, models: u.models.map((m) => ({ ...m })), onField: true }))
  const put = (u: Unit, spots: [number, number][]) => u.models.forEach((m, i) => Object.assign(m, { x: spots[i][0], y: spots[i][1] }))
  const [marine, marauder, lings, lings2] = units
  put(marine, [[3, 10.2], [4.2, 10.2], [5.4, 10.2], [3.6, 9], [4.8, 9], [6, 9]])
  put(lings, [[2.6, 2.6], [3.8, 2.6], [5, 2.6], [6.2, 2.6], [3.2, 3.8], [4.4, 3.8], [5.6, 3.8], [6.8, 3.8]])
  const my = 9.6
  put(marauder, [[16, my], [17.8, my]])
  // 불곰 베이스와 닿게 (교전 범위 1″ 안)
  const gap = marauder.r + lings2.r + 0.1
  put(lings2, [[15.2, my - gap], [16.2, my - gap - 0.3], [17.2, my - gap - 0.3], [18.4, my - gap], [15.7, my - gap - 1.3], [17.7, my - gap - 1.3]])
  return { ...g0, units, phase: 'assault', round: 1, turn: ME, firstPlayer: ME, passed: [], roundAsked: 1 }
}

const NEXT = { ko: '아래 버튼을 눌러 다음 단계로 가요.', en: 'Press the button below to go on.' }

function coach(g: Game, ui: LessonUi): CoachLine {
  const marine = myUnit(g, 'Marine')
  const r = ui.roll
  if (ui.pending === 'attack' && r) {
    // 상성 유형이 안 맞으면 상성 단계가 없다: 방어 단계에서 알려 준다
    const mismatch = !r.surge?.applies && g.units.find((u) => u.uid === r.attacker)?.card.id === 'Marauder'
    const step = ui.diceStep ?? 'cards'
    const st = STAGE_OF[step]
    switch (step) {
      case 'cards':
        return {
          stage: st,
          ko: `주사위 수 = 공격하는 모형 수 × 무기 타수 (${r.models} × ${r.perModel}).`,
          en: `Attacking models × Rate of Attack gives the dice (${r.models} × ${r.perModel}). Only models with a visible enemy in range roll.`,
          do: NEXT,
          ref: '8.7.4',
        }
      case 'hit':
        return {
          stage: st,
          ko: `명중 수치(${r.hitTarget}+) 이상이면 맞아요. 빗나간 주사위는 버려요.`,
          en: `Each die at or above the Hit value (${r.hitTarget}+) succeeds. Misses are discarded; hits go on.`,
          do: NEXT,
          ref: '8.7.4',
        }
      case 'surge':
        return r.surge?.applies
          ? {
              stage: st,
              ko: `상성: 해병 총은 경장갑에 강하고, 저글링은 경장갑이에요. 그래서 상성 주사위(${r.surge.die})가 나온 수만큼 명중이 방어를 건너뛰고 바로 피해가 돼요.`,
              en: `The target's type matches the weapon's Surge type, so as many hits as the Surge die (${r.surge.die}) shows skip the armour roll and become damage.`,
              do: NEXT,
          ref: '8.7.4',
            }
          : {
              stage: st,
              ko: '상성이 안 맞아요: 불곰 무기는 중장갑에 강한데 저글링은 경장갑이에요. 그래서 상성 주사위는 버리고, 명중은 모두 방어 굴림으로 가요.',
              en: "The target's type does not match the Surge type, so the Surge die is ignored and every hit goes to the armour roll.",
              do: NEXT,
          ref: '8.7.4',
            }
      case 'defense':
        return {
          stage: st,
          ko: `${mismatch ? '상성이 안 맞아 상성 주사위는 버렸어요. ' : ''}맞는 쪽이 방어 수치(${r.armTarget}+)로 굴려요. 성공하면 막고, 실패하면 피해 주사위가 돼요.`,
          en: `${mismatch ? "The Surge type (Armoured) doesn't match Light Zerglings, so the Surge die was ignored. " : ''}The defender rolls the remaining dice against Armour (${r.armTarget}+). Saves are discarded; failures become damage dice.`,
          do: NEXT,
          ref: '8.7.4',
        }
      case 'evade':
        return {
          stage: st,
          ...evadeText(r),
          do: NEXT,
          ref: '8.7.4',
        }
      case 'damage':
        return {
          stage: st,
          ko: `피해 = 남은 주사위 × 무기 피해(${r.damagePer}). 체력이 다 찬 모형부터 하나씩 제거해요.`,
          en: `Damage dice × weapon Damage (${r.damagePer}). Each time a model's HP is filled it is removed; the rest stays as a damage marker.`,
          do: NEXT,
          ref: '8.7.4',
        }
    }
  }
  if (g.phase !== 'assault') return { stage: 5, ko: '', en: '' }
  const myTurn = g.turn === ME && !g.passed.includes(ME)
  if (!myTurn)
    return {
      stage: 0,
      ko: '상대 차례예요. 상대도 같은 순서로 주사위를 굴려요.',
      en: "Opponent's turn. It rolls in the same order; when your unit is hit, you roll its armour.",
      ref: '8.7.4',
    }
  const sel = ui.selected
  if (ui.mode === 'shoot') return { stage: 0, ko: '', en: '', do: { ko: '쏠 저글링을 판에서 누르세요.', en: 'Tap the Zerglings to shoot.' }, ref: '8.7.3' }
  if (sel && isMarine(sel))
    return {
      stage: 0,
      ko: '해병 총은 저글링 같은 경장갑에 강해요 (상성).',
      en: "The Marines' rifle is strong against Light units like Zerglings (Surge).",
      do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' },
      ref: '8.7.3',
    }
  if (sel)
    return {
      stage: 0,
      ko: '불곰은 저글링과 붙어 있어요 (교전 중). 붙어 있는 저글링만 쏠 수 있어요.',
      en: 'The Marauders are Engaged, so they can only shoot the Zerglings they touch.',
      do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' },
      ref: '8.7.3',
    }
  if (marine && !marine.activated && alive(marine))
    return { stage: 0, ko: '주사위가 어디로 가는지 한 단계씩 봐요.', en: 'Follow each die step by step.', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.7.4' }
  return {
    stage: 0,
    ko: '이번엔 불곰이 붙어 있는 저글링을 쏴요. 무엇이 달라지는지 봐요.',
    en: 'Now the Marauders shoot the Zerglings they touch. See what changes.',
    do: { ko: '불곰을 고르세요.', en: 'Pick the Marauders.' },
    ref: '8.7.4',
  }
}

export const DICE_LESSON: Lesson = {
  id: 'dice',
  no: 2,
  title: { ko: '주사위와 피해', en: 'Dice and damage' },
  summary: {
    ko: '사격 두 번으로 주사위가 명중 → 상성 → 방어 → 회피 → 피해로 어디로 가는지 천천히 봐요.',
    en: 'Two shots, step by step: hit → surge → armour → evade → damage.',
  },
  rounds: 1,
  seed: 21,
  stages,
  goals: [
    { ko: '주사위는 명중 → 상성 → 방어 → 회피 → 피해 순서로 굴려요.', en: 'Dice go Hit → Surge → Armour → Evade → Damage.' },
    { ko: '무기와 대상이 맞으면(상성) 일부 명중이 방어를 건너뛰어요.', en: 'A matching Surge lets some hits skip armour.' },
    { ko: '붙어 있는(교전 중인) 유닛을 쏘면 맞는 쪽이 회피 굴림을 해요.', en: 'Shooting an Engaged unit gives it an Evade roll.' },
  ],
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 6 },
    { side: 'A', card: card('terran', 'Marauder'), models: 2 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 6 },
  ],
  config: {
    board: { w: 24, h: 12 },
    markers: [{ n: 5, x: 12, y: 6 }],
    terrain: [],
    mission: { id: frontlines.id, name: frontlines.name, side: frontlines.sides.skirmish },
    players: terranVsZerg(),
  },
  build,
  coach,
  recap: [
    { ko: '공격 주사위 = 사거리 안 모형 수 × 타수. 명중 수치 이상이면 성공이에요.', en: 'Attack dice = models in range × Rate of Attack; at or above Hit succeeds.', ref: '8.7.4' },
    { ko: '상성 유형이 대상 전투 분류와 맞으면, 상성 주사위만큼 방어 굴림 없이 바로 피해가 돼요. 안 맞으면 버려요.', en: 'If the Surge type matches the target, that many hits skip armour; otherwise the Surge die is ignored.', ref: '8.7.4' },
    { ko: '방어 굴림에 실패한 주사위가 피해 주사위가 돼요.', en: 'Failed armour saves become damage dice.', ref: '8.7.4' },
    { ko: '교전 중인 유닛을 사격하면 맞는 쪽은 회피 굴림도 해요.', en: 'Shooting an Engaged unit gives it an Evade roll.', ref: '8.7.4' },
    { ko: '피해 = 피해 주사위 × 무기 피해. 체력을 채운 만큼 모형을 하나씩 제거해요.', en: 'Damage = damage dice × weapon Damage; remove models as their HP fills.', ref: '8.7.4' },
  ],
  /** 해병부터, 그리고 사격만 */
  block: (g, me, sel, act) => {
    if (g.phase !== 'assault') return null
    if (act === 'pass') return eligibleUnits(g, me).length ? { ko: '먼저 남은 유닛으로 쏴 봐요', en: 'Shoot with your remaining units first' } : null
    if (!sel) return null
    const marine = myUnit(g, 'Marine')
    if (!isMarine(sel) && marine && !marine.activated && alive(marine)) return { ko: '먼저 해병으로 쏴 봐요', en: 'Shoot with the Marines first' }
    if (act !== 'shoot' && canShoot(g, sel)) return { ko: '이번 장은 사격만 해요', en: 'Only shooting in this chapter' }
    return null
  },
  /** 내 두 유닛이 다 쏘면 끝 */
  over: (g) => g.phase !== 'assault' || g.units.filter((u) => u.side === ME && alive(u)).every((u) => u.activated),
}
