/**
 * 4장 능력과 반응: 2라운드 이동 단계, 이미 놓인 판에서 시작한다. 테란은 병영 두 장(자원 1씩)을 가지고 있다.
 * 1. 해병이 발동형 능력 '전투 자극제'(비용 1)를 쓰고 움직인다: 자원은 전술 카드를 소모해서 낸다 (2.7.1, 10.5.1).
 * 2. 공세 단계에 저글링이 돌격을 선언하면, 불곰의 반응형 능력 '충격탄'을 쓸지 묻는다 (2.7.3).
 * 3. 지속형 능력(저글링 분대, 파괴적인 돌진)은 따로 쓰지 않아도 늘 켜져 있다 (2.7.2).
 */
import { eligibleUnits, type Game, type Side, type Unit } from '../../engine'
import { RACE_DATA } from '../races'
import { canShoot, card, frontlines, terranVsZerg, type CoachLine, type Lesson, type LessonUi } from './lessons'

const ME: Side = 'A'

const stages = [
  { ko: '발동형', en: 'Active' },
  { ko: '반응형', en: 'Reaction' },
  { ko: '사격', en: 'Shoot' },
  { ko: '전투', en: 'Combat' },
]

const stimUsed = (g: Game) => g.log.some((l) => l.side === ME && l.use === 'ability' && l.en.includes('Stimpack'))
const isMarine = (u: Unit) => u.card.id === 'Marine'

/** 해병은 왼쪽 아래, 불곰은 해병 옆, 저글링은 위쪽 가운데 (이동 뒤 돌격 거리) */
function build(g0: Game): Game {
  const units = g0.units.map((u) => ({ ...u, models: u.models.map((m) => ({ ...m })), onField: true }))
  const put = (u: Unit, spots: [number, number][]) => u.models.forEach((m, i) => Object.assign(m, { x: spots[i][0], y: spots[i][1] }))
  const [marine, marauder, lings] = units
  put(marine, [[6, 10.3], [7.3, 10.3], [8.6, 10.3], [6.65, 9], [7.95, 9], [9.25, 9]])
  put(marauder, [[12, 10], [14.1, 10]])
  put(lings, [[10, 1.6], [11.3, 1.6], [12.6, 1.6], [13.9, 1.6], [10.65, 2.9], [11.95, 2.9], [13.25, 2.9], [14.55, 2.9]])
  return { ...g0, units, phase: 'movement', round: 2, turn: ME, firstPlayer: ME, passed: [], roundAsked: 2 }
}

function coach(g: Game, ui: LessonUi): CoachLine {
  if (ui.prompt)
    return ui.prompt.abilities.includes('Concussive Shells')
      ? {
          stage: 1,
          ko: '반응형 능력은 상대 차례에도 정해진 순간에 끼어들어 써요. 지금 충격탄을 쓰면 저글링 속도가 2 줄어 돌격이 짧아져요.',
          do: { ko: '충격탄을 고르세요 (비용 1은 남은 병영으로 내요).', en: 'Pick Concussive Shells (pay 1 with the other Barracks).' },
          en: "Reactions interrupt the opponent at a set moment. The Zerglings just declared a Charge: Concussive Shells gives them -2 Speed, shortening the charge. Pay 1 with the other Barracks.",
          ref: '2.7.3',
        }
      : { stage: 1, ko: '반응형 능력을 쓸 수 있는 순간이에요.', en: 'A Reaction can be used now.', do: { ko: '쓸지 말지 고르세요.', en: 'Use it or not.' }, ref: '2.7.3' }
  if (ui.pending === 'charge')
    return { stage: 1, ko: '돌격 굴림: 속도 + 주사위 1개. 충격탄을 썼다면 저글링 속도가 2 줄어 있어요.', en: 'Charge roll: Speed + 1D6. With Concussive Shells the Zerglings have -2 Speed.', ref: '8.7.7' }
  if (ui.pending === 'attack')
    return {
      stage: g.phase === 'combat' ? 3 : 2,
      ko: '전투 자극제를 쓴 해병은 빗나간 주사위 3개까지 명중으로 바꿔요 (정밀 3).',
      do: { ko: '아래 버튼을 눌러 다음 단계로 가요.', en: 'Press the button below to go on.' },
      en: 'Follow the dice. Stimmed Marines have PRECISION (3): up to 3 misses become hits. Passive abilities like Devastating Charge are always on.',
      ref: '2.7.2',
    }
  const myTurn = g.turn === ME && !g.passed.includes(ME)
  const sel = ui.selected
  if (g.phase === 'movement') {
    if (!myTurn) return { stage: 0, ko: '상대 차례예요. 저글링이 다가와요.', en: "Opponent's turn. The Zerglings close in.", ref: '8.4' }
    if (!stimUsed(g)) {
      if (sel && isMarine(sel))
        return {
          stage: 0,
          ko: '발동형 능력은 내 유닛이 행동하기 전이나 뒤에 써요. 비용 1은 전술 카드(병영) 한 장을 눕혀서(소모) 내요.',
          do: { ko: "'전투 자극제'를 누르세요.", en: 'Press Stimpack.' },
          en: "Press the Stimpack ability. An Active ability is used by the activated unit before or after its action. Its cost of 1 is paid by exhausting a ready tactical card (Barracks), which readies again at round end.",
          ref: '10.5.1',
        }
      return { stage: 0, ko: '능력에 드는 비용은 전술 카드로 내요. 지금 병영 카드 두 장이 있어요.', en: 'Ability costs are paid with tactical cards. You have two Barracks.', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '2.7' }
    }
    if (ui.mode === 'move') return { stage: 0, ko: '전투 자극제로 속도가 3 늘었어요 (빨간 2는 모형이 죽지 않는 피해예요).', en: 'Stimpack gave +3 Speed (the red 2 is damage that kills no model).', do: { ko: '해병을 앞으로 옮기세요.', en: 'Move the Marines forward.' }, ref: '8.5.3' }
    if (sel && isMarine(sel)) return { stage: 0, ko: '능력을 써도 행동은 따로 하나 해요.', en: 'Using an ability still leaves your action.', do: { ko: "'이동'을 누르세요.", en: 'Press Move.' }, ref: '2.7.1' }
    if (!eligibleUnits(g, ME).length) return { stage: 0, ko: '', en: '', do: { ko: "'패스'를 누르세요.", en: 'Press Pass.' }, ref: '8.4.2' }
    if (sel) return { stage: 0, ko: '불곰은 제자리에서 저글링을 기다려요.', en: 'The Marauders wait for the Zerglings.', do: { ko: "'위치 사수'를 누르세요.", en: 'Press Hold.' }, ref: '8.5.6' }
    return { stage: 0, ko: '불곰의 충격탄은 반응형이라 나중에 알맞은 순간에 물어봐요.', en: "The Marauders' Concussive Shells is a Reaction; you'll be asked at the right moment.", do: { ko: '불곰을 고르세요.', en: 'Pick the Marauders.' }, ref: '2.7.3' }
  }
  if (g.phase === 'assault') {
    if (!myTurn) return { stage: 1, ko: '상대 차례예요. 저글링이 돌격하면 반응형 능력을 쓸지 물어봐요.', en: "Opponent's turn. If the Zerglings charge, you'll be asked about your Reaction.", ref: '2.7.3' }
    if (ui.mode === 'shoot') return { stage: 2, ko: '', en: '', do: { ko: '쏠 저글링을 누르세요.', en: 'Tap the Zerglings.' }, ref: '8.7.3' }
    if (sel && canShoot(g, sel)) return { stage: 2, ko: '', en: '', do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' }, ref: '8.7.3' }
    if (sel) return { stage: 2, ko: '쏠 적이 없어요.', en: 'No target.', do: { ko: "'위치 사수'를 누르세요.", en: 'Press Hold.' }, ref: '8.7.2' }
    if (!eligibleUnits(g, ME).length) return { stage: 2, ko: '', en: '', do: { ko: "'패스'를 누르세요.", en: 'Press Pass.' }, ref: '8.6.2' }
    return { stage: 2, ko: '', en: '', do: { ko: '유닛을 골라 저글링을 쏘세요.', en: 'Pick a unit and shoot the Zerglings.' }, ref: '8.7.3' }
  }
  if (g.phase === 'combat') {
    const T = { stage: 3, ko: '붙어 있는 유닛끼리 근접 공격해요.', en: 'Engaged units fight.', ref: '8.8' }
    if (!myTurn) return { ...T, ko: '상대 차례예요. 붙어 있는 저글링이 근접 공격해요.', en: "Opponent's turn. The engaged Zerglings fight." }
    if (!eligibleUnits(g, ME).length) return { ...T, do: { ko: "'패스'를 누르세요.", en: 'Press Pass.' } }
    if (ui.mode === 'pilein') return { ...T, do: { ko: '건너뛰거나 모형을 붙이세요.', en: 'Skip, or move models in.' }, ref: '8.8.1' }
    if (ui.mode === 'melee') return { ...T, do: { ko: '저글링을 누르세요.', en: 'Tap the Zerglings.' }, ref: '8.8.1' }
    if (sel) return { ...T, do: { ko: '근접 공격을 고르세요.', en: 'Pick the melee attack.' }, ref: '8.8.1' }
    return { ...T, do: { ko: '붙어 있는 유닛을 고르세요.', en: 'Pick an engaged unit.' } }
  }
  return { stage: 3, ko: '', en: '' }
}

export const ABILITY_LESSON: Lesson = {
  id: 'abilities',
  no: 0,
  part: 5,
  phaseNotes: true,
  title: { ko: '능력과 반응', en: 'Abilities and reactions' },
  summary: {
    ko: '전투 자극제(발동형)와 충격탄(반응형)을 직접 써 봐요. 능력 비용은 전술 카드를 소모해서 내요.',
    en: 'Use Stimpack (Active) and Concussive Shells (Reaction). Costs are paid by exhausting tactical cards.',
  },
  rounds: 2,
  seed: 44,
  stages,
  goals: [
    { ko: '발동형 능력: 내 유닛이 행동 전이나 뒤에 직접 써요.', en: 'Active abilities: used by your unit before or after its action.' },
    { ko: '반응형 능력: 상대 차례에도 정해진 순간에 끼어들어 써요.', en: 'Reactions: interrupt at a set moment, even on the opponent’s turn.' },
    { ko: '능력 비용은 전술 카드를 소모해서 내요.', en: 'Costs are paid by exhausting tactical cards.' },
  ],
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 6 },
    { side: 'A', card: card('terran', 'Marauder'), models: 2 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
  ],
  cards: () => {
    const barracks = RACE_DATA.find((r) => r.id === 'terran')!.tacticalCards.find((c) => c.id === 'Barracks')!
    return { A: [barracks, barracks] }
  },
  abilities: ['Marine:Stimpack'],
  config: {
    board: { w: 24, h: 12 },
    markers: [{ n: 5, x: 12, y: 6 }],
    terrain: [],
    mission: { id: frontlines.id, name: frontlines.name, side: frontlines.sides.skirmish },
    players: terranVsZerg(),
  },
  build,
  coach,
  block: (g, me, sel, act) => {
    if (g.phase === 'movement') {
      if (sel && isMarine(sel) && !stimUsed(g) && (act === 'move' || act === 'hold')) return { ko: '먼저 전투 자극제를 써 봐요', en: 'Use Stimpack first' }
      if (act === 'pass' && eligibleUnits(g, me).length) return { ko: '먼저 남은 유닛을 활성화해 봐요', en: 'Activate your remaining units first' }
      return null
    }
    if (g.phase === 'assault') {
      if (act === 'pass') return eligibleUnits(g, me).length ? { ko: '먼저 남은 유닛을 활성화해 봐요', en: 'Activate your remaining units first' } : null
      if (sel && act !== 'shoot' && canShoot(g, sel)) return { ko: '지금은 사격해 봐요', en: 'Shoot this time' }
    }
    return null
  },
  recap: [
    { ko: '발동형 능력: 활성화한 유닛이 행동 바로 전이나 바로 뒤에 직접 써요.', en: 'Active: used by the activated unit right before or after its action.', ref: '2.7.1' },
    { ko: '지속형 능력: 따로 쓰지 않아도 늘 켜져 있어요.', en: 'Passive: always on.', ref: '2.7.2' },
    { ko: '반응형 능력: 상대 차례라도 정해진 순간(돌격 선언, 공격 대상 지정 등)에 끼어들어 써요.', en: 'Reaction: interrupts at its trigger (charge declared, targeted…), even on the opponent’s turn.', ref: '2.7.3' },
    { ko: '능력 비용은 준비된 전술·진영 카드를 소모해 내고, 카드는 라운드가 끝나면 다시 준비돼요.', en: 'Costs are paid by exhausting ready cards, which ready again at round end.', ref: '10.5.2' },
  ],
}
