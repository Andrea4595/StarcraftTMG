/**
 * 감 잡기 장: 1장(번갈아 하기와 선공)처럼 같은 판을 두 번 하고, 선택 하나만 바꿔 결과가 뒤집히는 걸 본다.
 * 주사위는 굴리지 않고 정해 둔 결과를 보여 준다 (Lesson.intercept·auto, 카드에 주사위 요약).
 *
 * 2 누구를 쏠까 (상성) · 3 무엇으로 이기나 (점령·승점) · 4 상대 차례에 끼어들기 (반응형 능력)
 */
import { addLog, alive, applyReaction, resolveMarkers, eligibleUnits, newGame, placeUnit, reactionOptions, rollCharge, updateUnit, type AttackRoll, type Cmd, type Game, type Side, type Trigger, type Unit, type UnitSetup } from '../../engine'
import { done, kill } from './conceptLessons'
import type { WeaponProfile } from '../../types'
import { RACE_DATA } from '../races'
import { card, placed, rows, smallConfig, type CoachLine, type DiceSummary, type Lesson, type LessonAuto } from './lessons'

const ME: Side = 'A'
const AGAIN = 'tut:again'
const LAST_SHOT = 'tut:lastShot'
const PAID_SEEN = 'tut:paidSeen'
const FAIL_SEEN = 'tut:failSeen'
const unitOf = (g: Game, side: Side, id: string) => g.units.find((u) => u.side === side && u.card.id === id)!
const again = (g: Game) => g.units.some((u) => (u.flags ?? []).includes(AGAIN))
const hasFlag = (u: Unit | undefined, f: string) => !!u && (u.flags ?? []).includes(f)
const flag = (g: Game, uid: string, f: string): Game => updateUnit(g, uid, { flags: [...(g.units.find((u) => u.uid === uid)!.flags ?? []), f] })
/** 같은 판으로 처음부터 (2회차 표시를 붙여서) */
function restart(l: { config: () => Lesson['config']; units: UnitSetup[]; build: (g: Game) => Game; cards?: Lesson['cards'] }): Game {
  const g = l.build(newGame(l.config(), l.units, l.cards?.()))
  return flag(g, g.units[0].uid, AGAIN)
}
const shotAt = (g: Game, side: Side, id: string, target: string) => hasFlag(unitOf(g, side, id), `tut:shot:${target}`)
const dice = (ko: string, en: string, d: Omit<DiceSummary, 'what'>): DiceSummary => ({ what: { ko, en }, ...d })
/** 사격 명령을 정해 둔 결과로: 대상 모형 n기 제거(+ 남는 피해), 쏜 유닛은 활성화 끝, 차례는 넘긴다 */
function shot(g: Game, cmd: Extract<Cmd, { t: 'attack' }>, removed: number, leftover: number, log: { ko: string; en: string }): Game {
  const tgt = g.units.find((u) => u.uid === cmd.target)!
  const me = g.units.find((u) => u.uid === cmd.unit)!
  let x = kill(g, tgt.uid, removed)
  if (leftover && alive(x.units.find((u) => u.uid === tgt.uid)!)) x = updateUnit(x, tgt.uid, { damage: leftover })
  x = flag(addLog(x, ME, log.ko, log.en), me.uid, `tut:shot:${tgt.card.id}`)
  // 마지막으로 쏜 유닛 (다음 장면 카드에 그 굴림을 보여 준다)
  x = { ...x, units: x.units.map((u) => (u.side === ME ? { ...u, flags: (u.flags ?? []).filter((f) => f !== LAST_SHOT).concat(u.uid === me.uid ? [LAST_SHOT] : []) } : u)) }
  // 번갈아 하기: 상대가 아직 패스하지 않았으면 상대 차례 (이 장들의 상대는 패스만 한다)
  return done(x, ME, [me.card.id], x.passed.includes('B') ? ME : 'B')
}

/** 저그는 패스 대신 위치 사수 (패스 안내가 시선을 뺏지 않게). 남은 유닛이 없을 때만 패스 */
function holdFirst(g: Game): Cmd[] {
  const u = eligibleUnits(g, 'B')[0]
  return u ? [{ t: 'hold', side: 'B', unit: u.uid }, { t: 'end', side: 'B', unit: u.uid }] : [{ t: 'pass', side: 'B' }]
}

/* ───────── 2. 누구를 쏠까 (상성) ───────── */

const surgeUnits: UnitSetup[] = [
  { side: 'A', card: card('terran', 'Marine'), models: 6 },
  { side: 'A', card: card('terran', 'Marauder'), models: 2 },
  { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
  { side: 'B', card: card('zerg', 'Roach'), models: 2 },
]
const surgeBuild = (g: Game) =>
  placed(g, [rows(6, 10.4, 6, 1.3, 3), rows(15, 10.3, 2, 2.2), rows(14, 3, 8, 1.3, 4, -1.3), rows(6, 3.2, 2, 2.2)], { phase: 'assault', round: 1 })

/** 회차마다 맞는 짝: 1회차는 가까운 적 (왼쪽 해병 → 왼쪽 바퀴, 오른쪽 불곰 → 오른쪽 저글링), 2회차는 상성대로 X자로 엇갈려 */
const surgePair = (g: Game, shooter: string) => (again(g) ? (shooter === 'Marine' ? 'Zergling' : 'Roach') : shooter === 'Marine' ? 'Roach' : 'Zergling')
const KO_NAME: Record<string, string> = { Marine: '해병', Marauder: '불곰', Zergling: '저글링', Roach: '바퀴' }
/** 받침 따라 조사: 해병을·바퀴를, 해병이·바퀴가 */
const batchim = (w: string) => (w.charCodeAt(w.length - 1) - 0xac00) % 28 > 0
const eul = (id: string) => KO_NAME[id] + (batchim(KO_NAME[id]) ? '을' : '를')
const iga = (id: string) => KO_NAME[id] + (batchim(KO_NAME[id]) ? '이' : '가')

const SURGE_RESULT: Record<string, { removed: number; leftover: number; dice: DiceSummary; ko: string; en: string }> = {
  'Marine>Roach': {
    removed: 0,
    leftover: 3,
    dice: dice('해병 사격 → 바퀴', 'Marines → Roaches', { n: 12, hit: 9, blocked: 6, dmg: 3, hitOn: 3, armOn: 3 }),
    ko: '바퀴는 방어(3+)가 단단해서 명중 대부분을 막았어요. 한 기도 못 쓰러뜨렸어요.',
    en: 'Roaches have tough Armour (3+) and blocked most hits. None fell.',
  },
  'Marauder>Zergling': {
    removed: 4,
    leftover: 0,
    dice: dice('불곰 사격 → 저글링', 'Marauders → Zerglings', { n: 6, hit: 5, blocked: 1, dmg: 4, hitOn: 3, armOn: 6 }),
    ko: '불곰은 주사위가 6개뿐이라 저글링 8기 가운데 4기만 쓰러뜨렸어요.',
    en: 'The Marauders roll only 6 dice, so just 4 of 8 Zerglings fell.',
  },
  'Marine>Zergling': {
    removed: 8,
    leftover: 0,
    dice: dice('해병 사격 → 저글링', 'Marines → Zerglings', { n: 12, hit: 9, surge: 3, blocked: 1, dmg: 8, hitOn: 3, armOn: 6 }),
    ko: '해병 소총의 상성은 경장갑이에요. 저글링은 경장갑이라 명중 일부가 방어 없이 바로 피해가 됐어요. 저글링 8기가 모두 쓰러졌어요.',
    en: 'The Marine rifle Surges against Light. Zerglings are Light, so some hits went straight to damage. All 8 Zerglings fell.',
  },
  'Marauder>Roach': {
    removed: 1,
    leftover: 1,
    dice: dice('불곰 사격 → 바퀴', 'Marauders → Roaches', { n: 6, hit: 5, surge: 3, blocked: 0, dmg: 5, hitOn: 3, armOn: 3 }),
    ko: '불곰 유탄의 상성은 장갑이에요. 단단한 바퀴도 상성 명중은 막지 못해 1기가 쓰러졌어요.',
    en: 'The Marauder grenades Surge against Armoured. Even Roaches cannot block Surge hits: one fell.',
  },
}

function surgeAuto(g: Game): LessonAuto | null {
  const both = ['Marine', 'Marauder'].every((id) => unitOf(g, ME, id).activated)
  if (!both) return null
  const twice = again(g)
  const lastId = (['Marine', 'Marauder'] as const).find((id) => hasFlag(unitOf(g, ME, id), LAST_SHOT))
  const lastDice = lastId ? SURGE_RESULT[`${lastId}>${surgePair(g, lastId)}`].dice : undefined
  if (!twice)
    return {
      line: {
        dice: lastDice,
        stage: 1,
        ko: '두 번 쏴서 저글링 4기만 쓰러뜨렸어요. 바퀴는 피해 3만 입고 한 기도 안 쓰러졌고, 저글링도 반이 남아 곧 몰려와요. 이번엔 같은 판에서 쏠 상대를 바꿔 볼까요?',
        en: 'Two volleys, only 4 Zerglings down. The Roaches took just 3 damage, none fell, and half the Zerglings are coming. Same board again, swapping targets?',
        ref: '8.7.4',
      },
      button: { ko: '다시 해볼까요?', en: 'Try again?' },
      next: () => restart({ config: () => smallConfig(), units: surgeUnits, build: surgeBuild }),
    }
  return {
    line: {
      dice: lastDice,
      stage: 2,
      ko: '같은 주사위 수로 저글링 8기와 바퀴 1기를 쓰러뜨렸어요. 상성이 맞는 상대를 쏘면 훨씬 세요.',
      en: 'Same dice, but 8 Zerglings and a Roach fell. Shooting the Surge match is far stronger.',
      ref: '8.7.4',
    },
    button: { ko: '정리 보기', en: 'Wrap up' },
    next: (x) => ({ ...x, phase: 'control' }),
  }
}

export const FEEL_SURGE: Lesson = {
  id: 'feelSurge',
  no: 0,
  part: 1,
  title: { ko: '누구를 쏠까', en: 'Who to shoot' },
  summary: { ko: '같은 사격도 상대에 따라 결과가 크게 달라요. 같은 판을 두 번 쏴 봐요.', en: 'The same shot does very different things to different targets. Shoot the same board twice.' },
  goals: [
    { ko: '무기마다 잘 잡는 상대(상성)가 있어요.', en: 'Each weapon has targets it is good against (Surge).' },
    { ko: '1회차는 가까운 적을, 2회차는 상성이 맞는 적을 쏴서 비교해요.', en: 'Round one: shoot the nearest. Round two: shoot the Surge match. Compare.' },
    { ko: '이 장은 주사위 없이 결과를 정해 두고 보여 줘요.', en: 'This chapter shows fixed results without dice.' },
  ],
  rounds: 1,
  seed: 111,
  stages: [
    { ko: '사격 결과는 상대마다 달라요', en: 'Results depend on the target' },
    { ko: '가까운 적부터', en: 'Nearest first' },
    { ko: '상성이 맞는 짝', en: 'Matched (Surge)' },
  ],
  units: surgeUnits,
  config: smallConfig(),
  build: surgeBuild,
  aiPasses: () => true,
  // 패스 대신 위치 사수: 패스 안내가 시선을 뺏지 않게 (남은 유닛이 없을 때만 패스)
  aiCmds: holdFirst,
  over: (g) => again(g) && g.phase === 'control',
  auto: surgeAuto,
  targetOk: (g, me, tgt) => tgt.card.id === surgePair(g, me.card.id),
  intercept: (g, cmd) => {
    if (cmd.t !== 'attack') return null
    const me = g.units.find((u) => u.uid === cmd.unit)!
    const tgt = g.units.find((u) => u.uid === cmd.target)!
    const want = surgePair(g, me.card.id)
    if (tgt.card.id !== want)
      return { refuse: again(g) ? { ko: `이번엔 ${iga(me.card.id)} 상성이 맞는 ${eul(want)} 쏴 봐요`, en: `This time shoot the ${want} (Surge match)` } : { ko: `1회차는 ${iga(me.card.id)} 가까운 ${eul(want)} 쏴 봐요 (2회차와 비교해요)`, en: `Round one: shoot the ${want} (to compare later)` } }
    const r = SURGE_RESULT[`${me.card.id}>${tgt.card.id}`]
    return { game: shot(g, cmd, r.removed, r.leftover, { ko: `${KO_NAME[me.card.id]} 사격 → ${KO_NAME[tgt.card.id]} ${r.removed}기 쓰러짐`, en: `${me.card.name.en} shoot: ${r.removed} ${tgt.card.name.en} down` }) }
  },
  coach: (g, ui) => {
    const twice = again(g)
    const stage = twice ? 2 : 1
    const last = (['Marine', 'Marauder'] as const).find((id) => unitOf(g, ME, id).activated && !['Marine', 'Marauder'].every((x) => unitOf(g, ME, x).activated))
    const lastLine = (): CoachLine | null => {
      if (!last) return null
      const target = surgePair(g, last)
      const r = SURGE_RESULT[`${last}>${target}`]
      const next = last === 'Marine' ? 'Marauder' : 'Marine'
      return { stage, ko: r.ko, en: r.en, dice: r.dice, do: { ko: `이제 ${eul(next)} 골라 ${eul(surgePair(g, next))} 쏘세요.`, en: `Now pick the ${next}s and shoot the ${surgePair(g, next)}.` }, ref: '8.7.4' }
    }
    if (ui.mode === 'shoot') {
      const id = ui.selected?.card.id ?? 'Marine'
      return { stage, ko: '', en: '', do: { ko: `${eul(surgePair(g, id))} 누르세요.`, en: `Tap the ${surgePair(g, id)}.` }, ref: '8.7.3' }
    }
    if (ui.selected) return { stage, ko: '', en: '', do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' }, ref: '8.7.3' }
    const l = lastLine()
    if (l) return l
    if (twice)
      return {
        stage: 2,
        ko: '같은 판이에요. 이번엔 멀어도 상성이 맞는 상대를 엇갈려 쏴요. 해병 소총은 경장갑(저글링), 불곰 유탄은 장갑(바퀴)에 상성이 있어요. 상성이 맞으면 명중 일부가 방어 없이 바로 피해가 돼요.',
        en: 'Same board. This time cross over to the Surge matches, even if farther: Marine rifles Surge vs Light (Zerglings), Marauder grenades vs Armoured (Roaches). Matching Surge sends some hits straight to damage.',
        do: { ko: '해병이나 불곰을 고르세요.', en: 'Pick the Marines or the Marauders.' },
        ref: '8.7.4',
      }
    return {
      stage: 0,
      ko: '테란이 먼저 쏠 차례예요. 적은 저글링 8기(가볍고 방어 6+)와 바퀴 2기(단단하고 방어 3+)예요. 1회차는 눈앞의 적을 쏴요: 해병은 가까운 바퀴, 불곰은 가까운 저글링.',
      en: 'Terran shoots first. Enemies: 8 Zerglings (Light, Armour 6+) and 2 Roaches (Armoured, Armour 3+). Round one shoots whatever is closest: Marines at the Roaches, Marauders at the Zerglings.',
      do: { ko: '해병이나 불곰을 고르세요.', en: 'Pick the Marines or the Marauders.' },
      ref: '8.7.3',
    }
  },
  block: (_g, _me, _sel, act) => (act === 'shoot' ? null : { ko: '이 장에서는 사격만 해 봐요', en: 'Only shoot in this chapter' }),
  recap: [
    { ko: '무기마다 상성 유형이 있어요 (해병: 경장갑, 불곰: 장갑).', en: 'Each weapon has a Surge type (Marine: Light, Marauder: Armoured).', ref: '8.7.4' },
    { ko: '상성이 맞으면 명중 일부가 방어 굴림 없이 바로 피해가 돼요.', en: 'With a Surge match, some hits skip Armour and go straight to damage.', ref: '8.7.4' },
    { ko: '방어가 단단한 적은 상성 무기로, 많고 가벼운 적은 주사위 많은 무기로 쏘세요.', en: 'Use Surge weapons on tough targets and high-volume weapons on swarms.', ref: '8.7.4' },
  ],
}

/* ───────── 3. 무엇으로 이기나 (점령·승점) ───────── */

const scoreUnits: UnitSetup[] = [
  { side: 'A', card: card('terran', 'Marine'), models: 6 },
  { side: 'B', card: card('zerg', 'Roach'), models: 2 },
  { side: 'B', card: card('zerg', 'Zergling'), models: 7 },
]
/** 2라운드 공세: 마커 5(가운데)는 저그 것. 해병 6(인구수 1)과 피해 3을 입은 바퀴 2(인구수 1, 1기만 더 잃으면 0)가 마커에서 맞서고,
 *  활성화를 마친 저글링 7은 왼쪽 옆 (마커 3″ 밖) */
const scoreBuild = (g: Game) => {
  const x = placed(g, [rows(10.7, 9.6, 6, 1.3, 3), rows(10.9, 3.6, 2, 2.2), rows(2.5, 6.2, 7, 1.3, 4, -1.3)], { phase: 'assault', round: 2 })
  const R = unitOf(x, 'B', 'Roach')
  const L = unitOf(x, 'B', 'Zergling')
  return { ...done(updateUnit(x, R.uid, { damage: 3 }), 'B', [L.card.id], ME), markerControl: { ...g.markerControl, 5: 'B' as Side } }
}
/** 1회차는 가깝고 많은 저글링, 2회차는 마커를 막고 있는 다친 바퀴 */
const scoreWant = (g: Game) => (again(g) ? 'Roach' : 'Zergling')

const SCORE_SHOT: Record<string, { removed: number; leftover: number; dice: DiceSummary; ko: string; en: string }> = {
  Roach: {
    removed: 1,
    leftover: 1,
    dice: dice('해병 사격 → 바퀴', 'Marines → Roaches', { n: 12, hit: 9, blocked: 7, dmg: 2, hitOn: 3, armOn: 3 }),
    ko: '다친 바퀴가 쓰러져 1기만 남았어요. 바퀴 인구수가 1 → 0으로 떨어져, 쓰러뜨린 인구수 1이에요. 이제 마커 근처 저그 인구수는 0이에요.',
    en: 'The wounded Roach fell, leaving one. Roach supply drops 1 → 0: 1 supply destroyed, and Zerg has no supply near the marker.',
  },
  Zergling: {
    removed: 7,
    leftover: 0,
    dice: dice('해병 사격 → 저글링', 'Marines → Zerglings', { n: 12, hit: 9, surge: 3, blocked: 1, dmg: 8, hitOn: 3, armOn: 6 }),
    ko: '저글링 7기가 모두 쓰러졌어요. 쓰러뜨린 인구수 1이에요. 하지만 마커 곁 바퀴는 그대로예요.',
    en: 'All 7 Zerglings fell: 1 supply destroyed. But the Roaches by the marker are untouched.',
  },
}

/** 이번 판에서 승점을 반영했나 (실제 득점 창의 '승점 반영' 뒤) */
const scored = (g: Game) => (g.vpLog ?? []).some((e) => e.round === g.round)
const WRAPPED = 'tut:wrapped'

function scoreAuto(g: Game): LessonAuto | null {
  const M = unitOf(g, ME, 'Marine')
  if (!M.activated) return null
  const twice = again(g)
  const target = shotAt(g, ME, 'Marine', 'Roach') ? 'Roach' : 'Zergling'
  // ① 사격 결과 → 라운드 끝 득점으로 (점령 결정·승점 획득은 실제 득점 창에서 내역까지 본다)
  if (g.phase === 'assault') {
    const r = SCORE_SHOT[target]
    return {
      line: { stage: twice ? 2 : 1, ko: `${r.ko} 이제 라운드 끝 득점을 볼까요?`, en: `${r.en} Now the end-of-round scoring.`, dice: r.dice, ref: '8.9' },
      button: { ko: '득점 보기', en: 'See scoring' },
      next: (x) => ({ ...x, phase: 'control', turn: x.firstPlayer, passed: [] }),
    }
  }
  // ② 점령·승점 창은 실제 득점 창 그대로 (auto 없음)
  if (g.phase !== 'vp' || !scored(g)) return null
  if (!twice)
    return {
      line: {
        stage: 1,
        ko: '저글링을 잔뜩 잡았지만 마커는 저그가 지켜서 1 : 1이에요. 이번엔 마커를 막고 있는 다친 바퀴를 쏴 볼까요?',
        en: 'Lots of Zerglings down, but Zerg kept the marker: 1 : 1. Try the wounded Roaches blocking the marker?',
        ref: '8.9.1',
      },
      button: { ko: '다시 해볼까요?', en: 'Try again?' },
      next: () => restart({ config: () => smallConfig(), units: scoreUnits, build: scoreBuild }),
    }
  return {
    line: {
      stage: 2,
      ko: '바퀴 1기만 잡았는데 테란이 마커를 빼앗아 4 : 0이에요. 적을 많이 잡는 것보다 임무 카드의 점수가 중요해요.',
      en: 'Just one Roach down, yet Terran took the marker: 4 : 0. The mission card matters more than kills.',
      ref: '8.9.2',
    },
    button: { ko: '정리 보기', en: 'Wrap up' },
    next: (x) => flag(x, M.uid, WRAPPED),
  }
}

export const FEEL_SCORE: Lesson = {
  id: 'feelScore',
  no: 0,
  part: 1,
  title: { ko: '무엇으로 이기나', en: 'How you win' },
  summary: { ko: '적을 잡는 것보다 임무 카드의 점수가 승패를 가려요. 같은 판을 두 번 쏴 봐요.', en: 'Mission points, not kills, decide games. Shoot the same board twice.' },
  goals: [
    { ko: '승점은 임무 카드대로 받아요 (최전선: 마커 점령, 쓰러뜨린 인구수).', en: 'VP come from the mission card (Frontlines: markers, destroyed supply).' },
    { ko: '마커는 근처(3″)에 인구수가 더 많은 쪽이 점령해요.', en: 'Whoever has more supply within 3″ controls a marker.' },
    { ko: '이 장은 주사위 없이 결과를 정해 두고 보여 줘요.', en: 'This chapter shows fixed results without dice.' },
  ],
  rounds: 2,
  seed: 112,
  stages: [
    { ko: '마커와 인구수', en: 'Markers and supply' },
    { ko: '적을 잡아서 얻는 점수', en: 'Points for kills' },
    { ko: '마커를 빼앗아 얻는 점수', en: 'Points for markers' },
  ],
  units: scoreUnits,
  config: smallConfig(),
  build: scoreBuild,
  supplyView: true,
  aiPasses: () => true,
  aiCmds: holdFirst,
  over: (g) => again(g) && hasFlag(unitOf(g, ME, 'Marine'), WRAPPED),
  holdAfterScore: true,
  auto: scoreAuto,
  targetOk: (g, _me, tgt) => tgt.card.id === scoreWant(g),
  intercept: (g, cmd) => {
    if (cmd.t !== 'attack') return null
    const tgt = g.units.find((u) => u.uid === cmd.target)!
    const want = scoreWant(g)
    if (tgt.card.id !== want) return { refuse: again(g) ? { ko: '이번엔 마커 곁 바퀴를 쏴 봐요', en: 'This time shoot the Roaches by the marker' } : { ko: '1회차는 가까운 저글링을 쏴 봐요 (2회차와 비교해요)', en: 'Round one: shoot the nearby Zerglings (to compare later)' } }
    const r = SCORE_SHOT[want]
    return { game: shot(g, cmd, r.removed, r.leftover, { ko: `해병 사격 → ${KO_NAME[want]} ${r.removed}기 쓰러짐`, en: `Marines shoot: ${r.removed} ${tgt.card.name.en} down` }) }
  },
  coach: (g, ui) => {
    const twice = again(g)
    const stage = twice ? 2 : 1
    if (g.phase === 'control') {
      const r = resolveMarkers(g).find((x) => x.n === 5)
      const a = r?.totals.A ?? 0
      const b = r?.totals.B ?? 0
      return {
        stage,
        ko: `라운드 끝, 먼저 마커 점령을 정해요. 마커 5 근처(3″) 인구수 테란 ${a} : 저그 ${b}. ${a > b ? '테란이 많아서 저그 것이던 마커를 빼앗아요.' : a === b ? '같아서 원래 주인인 저그가 지켜요.' : '저그가 많아서 저그가 지켜요.'} 점령만으로는 아직 점수가 없어요.`,
        en: `Round end: Control first. Near marker 5 (3″), Supply is Terran ${a} : Zerg ${b}. ${a > b ? 'Terran has more and takes it.' : a === b ? 'A tie, so Zerg keeps it.' : 'Zerg has more and keeps it.'} Control alone scores nothing yet.`,
        do: { ko: "유닛별 인구수 칸을 보고 '다음: 승점 획득'을 누르세요.", en: "Check each unit's supply tier, then press 'Next: score VPs'." },
        ref: '8.9.1',
      }
    }
    if (g.phase === 'vp')
      return {
        stage,
        ko: '승점은 임무 카드(최전선)대로 받아요: 쓰러뜨린 적 인구수, 점령한 마커 1점, 이번 라운드에 빼앗은 마커는 3점.',
        en: 'VP follow the mission card (Frontlines): enemy supply destroyed, 1 per controlled marker, 3 for a marker taken this round.',
        do: { ko: "탭을 차례로 넘겨 보고 '승점 반영'을 누르세요.", en: "Step through the tabs, then press 'Apply VPs'." },
        ref: '8.9.2',
      }
    if (ui.mode === 'shoot') return { stage: twice ? 2 : 1, ko: '', en: '', do: { ko: twice ? '마커 곁 바퀴를 누르세요.' : '왼쪽 저글링을 누르세요.', en: twice ? 'Tap the Roaches by the marker.' : 'Tap the Zerglings on the left.' }, ref: '8.7.3' }
    if (ui.selected) return { stage: twice ? 2 : 1, ko: '', en: '', do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' }, ref: '8.7.3' }
    if (twice)
      return {
        stage: 2,
        ko: '같은 판이에요. 이번엔 마커 곁 다친 바퀴를 쏴요. 바퀴가 1기만 남으면 인구수가 0이 돼서, 마커 근처 인구수는 테란이 더 많아져요.',
        en: 'Same board. Shoot the wounded Roaches by the marker. Down to one model, their supply drops to 0, so Terran has more supply near the marker.',
        do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' },
        ref: '8.9.1',
      }
    return {
      stage: 0,
      ko: '2라운드예요. 마커 5는 지금 저그 것이에요. 라운드가 끝날 때 마커 근처(3″) 인구수가 많은 쪽이 점령하고, 같으면 원래 주인이 지켜요. 유닛 이름 옆에 인구수, 마커 위에 3″ 안 인구수 합이 보여요. 지금은 해병 1 : 바퀴 1이에요. 바퀴는 2기라야 인구수 1이라, 1기만 더 잃으면 0이 돼요. 왼쪽 저글링은 이미 활성화를 마쳤어요. 1회차는 가깝고 많은 저글링을 쏴 봐요.',
      en: 'Round 2. Marker 5 is Zerg’s. At round end, more supply within 3″ controls it; on a tie the owner keeps it. Each unit shows its supply, and the marker shows the totals within 3″: Marines 1 : Roaches 1. Roaches need 2 models for supply 1, so losing one more makes it 0. The Zerglings on the left have already activated. Round one: shoot the many, nearby Zerglings.',
      do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' },
      ref: '8.9.1',
    }
  },
  block: (_g, _me, _sel, act) => (act === 'shoot' ? null : { ko: '이 장에서는 사격만 해 봐요', en: 'Only shoot in this chapter' }),
  recap: [
    { ko: '승점은 임무 카드대로 받아요. 적을 많이 잡는다고 이기는 게 아니에요.', en: 'VP follow the mission card; kills alone do not win.', ref: '8.9.2' },
    { ko: '마커는 근처(3″) 인구수가 더 많은 쪽이 점령하고, 같으면 원래 주인이 지켜요.', en: 'More supply within 3″ controls a marker; ties stay with the owner.', ref: '8.9.1' },
    { ko: '모형 수가 줄어 인구수 단계가 떨어지면, 그만큼 쓰러뜨린 인구수로 쳐요.', en: 'Dropping a squad tier counts as destroyed supply.', ref: '8.9.2' },
  ],
}

/* ───────── 4. 상대 차례에 끼어들기 (반응형 능력) ───────── */

const reactUnits: UnitSetup[] = [
  { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
  { side: 'B', card: card('zerg', 'Zergling'), models: 6 },
  { side: 'A', card: card('terran', 'Marine'), models: 6 },
  { side: 'A', card: card('terran', 'Marauder'), models: 2 },
  { side: 'B', card: card('zerg', 'Queen'), models: 1 },
]
/**
 * 공세 단계, 저그 먼저. 먼 저글링(8)과 해병 사이는 7″쯤: 속도 4 + 주사위 4면 닿고, 충격탄(속도 −2)이면 못 닿는다.
 * 가까운 저글링(6)은 3″쯤이라 주사위 2로도 닿는다. 여왕은 그 저글링 4″ 안에 (수혈)
 */
const reactBuild = (g: Game) => ({
  ...placed(g, [rows(7.6, 0.8, 8, 1.3, 4, 1.3), rows(4.2, 6.6, 6, 1.3, 3, 1.3), rows(6.5, 11.3, 6, 1.3, 6), rows(15.5, 10.6, 2, 2.2), [[1.9, 8.2]]], { phase: 'assault', round: 1 }),
  turn: 'B' as Side,
  firstPlayer: 'B' as Side,
})

const tactical = (race: 'terran' | 'zerg', id: string) => RACE_DATA.find((r) => r.id === race)!.tacticalCards.find((c) => c.id === id)!
/** 테란: 충격탄 비용(1 CP)을 낼 병영 + 보병 장갑이 적힌 공학 연구소. 저그: 수혈 비용(1 BM)을 낼 진화장 */
const reactCards = () => ({ A: [tactical('terran', 'Barracks'), tactical('terran', 'Engineering Bay')], B: [tactical('zerg', 'Evolution Chamber')] })
const cardKey = (g: Game, side: Side, id: string) => (g.cards?.[side] ?? []).find((c) => c.card.id === id)!.key

/** 대본용 피해 받기 직전 트리거 (수혈) */
function damageTrig(attacker: Unit, target: Unit, totalDamage: number): Trigger {
  const weapon = attacker.card.abilities.find((x): x is WeaponProfile => x.kind === 'weapon') ?? null
  return { kind: 'damage', roll: { attacker: attacker.uid, target: target.uid, weapon, hits: totalDamage, surged: 0, damagePer: 1, totalDamage } as unknown as AttackRoll }
}

/** 대본용 방어 굴림 직전 트리거 (반응 고르는 창에 띄울 만큼만) */
function armourTrig(attacker: Unit, target: Unit, hits: number, surged: number): Trigger {
  const weapon = attacker.card.abilities.find((x): x is WeaponProfile => x.kind === 'weapon') ?? null
  const roll = { attacker: attacker.uid, target: target.uid, weapon, hits, surged, armTarget: parseInt(target.card.stat.arm) || 6, damagePer: 1, totalDamage: hits - surged } as unknown as AttackRoll
  return { kind: 'beforeArmour', roll }
}

const IMPACT_SEEN = 'tut:impactSeen'
const IMPACT_DICE = dice('파괴적인 돌진: 충격(1) 5+', 'Devastating Charge: IMPACT (1) 5+', { n: 6, hit: 4, blocked: 1, tough: 1, impact: true, dmg: 3, hitOn: 5, armOn: 5 })
const SHOT_DICE = dice('해병 사격 → 저글링', 'Marines → Zerglings', { n: 10, hit: 7, surge: 3, blocked: 1, evaded: 2, dmg: 4, hitOn: 3, armOn: 6, evadeOn: 4, why: { ko: '교전 중이라 사격을 회피할 수 있어요', en: 'Engaged, so it may Evade shooting' } })
const SHOT_SEEN = 'tut:shotSeen'
const HITS_SEEN = 'tut:hitsSeen'

function reactAuto(g: Game): LessonAuto | null {
  const [far, near] = g.units.filter((u) => u.side === 'B' && u.card.id === 'Zergling')
  const M = unitOf(g, ME, 'Marine')
  const Mr = unitOf(g, ME, 'Marauder')
  // ① 먼 저글링 돌격 선언 → 충격탄
  if (!far.activated) {
    const trig: Trigger = { kind: 'chargeDeclared', unit: far.uid, target: M.uid }
    const options = reactionOptions(g, ME, trig).filter((o) => o.ability.id === 'Concussive Shells')
    return {
      line: {
        stage: 0,
        ko: '저그 차례: 멀리 있는 저글링이 해병에게 돌격을 선언했어요. 바로 이 순간, 불곰은 반응형 능력 충격탄을 쓸 수 있어요. 시뮬레이터는 이렇게 쓸 수 있는 순간마다 물어봐요.',
        en: 'Zerg turn: the far Zerglings declare a charge on the Marines. Right now the Marauders may use the Reaction Concussive Shells. The simulator asks you at every such moment.',
        do: { ko: "'충격탄'을 누르세요.", en: 'Press Concussive Shells.' },
        ref: '2.7.3',
      },
      button: { ko: '알겠어요', en: 'Got it' },
      next: (x) => x,
      ask: {
        trig,
        options,
        pick: (x, o) => {
          if (!o) return { refuse: { ko: '충격탄을 써 봐요', en: 'Use Concussive Shells' } }
          const y = addLog(applyReaction(x, { ...o, payWith: [cardKey(x, ME, 'Barracks')] }), 'B', '저글링 → 해병 돌격 실패 (2 + 4 = 6″, 약 7″ 필요)', 'Zerglings fail to charge (2 + 4 = 6″, about 7″ needed)')
          return { game: { ...y, units: y.units.map((u) => (u.uid === far.uid ? { ...u, activated: true } : u)), turn: 'B' } }
        },
      },
    }
  }
  if (!hasFlag(Mr, PAID_SEEN))
    return {
      line: {
        stage: 0,
        ko: '충격탄 비용은 1 CP예요. 테란은 전술 카드를 소모해서 CP를 만들어요. 그래서 병영 카드가 소모(뒷면)됐어요. 소모한 카드는 라운드 끝 정리 및 갱신 때 다시 준비돼요.',
        en: 'Concussive Shells costs 1 CP. Terran makes CP by exhausting tactical cards, so the Barracks card is now exhausted (face down). It readies again at Cleanup.',
        ref: '10.5.2',
      },
      button: { ko: '돌격 굴림 보기', en: 'See the charge roll' },
      next: (x) => flag(x, Mr.uid, PAID_SEEN),
    }
  if (!hasFlag(Mr, FAIL_SEEN))
    return {
      line: {
        stage: 0,
        ko: '주사위 4가 나왔지만 속도가 2라 6″, 해병까지 약 7″라 돌격이 실패했어요. 충격탄이 없었다면 4 + 4 = 8″로 닿았을 거예요.',
        en: 'A 4, but with Speed 2 that is only 6″, short of the ~7″ needed: the charge fails. Without the shells, 4 + 4 = 8″ would have reached.',
        charge: { die: 4, speed: 2, need: 7, pre: { ko: '충격탄으로 저글링 속도가 4에서 2로 줄었어요. 돌격 거리는 주사위 1개 + 속도예요. 굴려 볼까요?', en: 'Concussive Shells cut the Zerglings’ Speed from 4 to 2. Charge distance is one die + Speed. Roll it.' } },
        ref: '2.7.3',
      },
      button: { ko: '다음 저글링', en: 'Next Zerglings' },
      next: (x) => flag(x, Mr.uid, FAIL_SEEN),
    }
  // ② 가까운 저글링 돌격 성공 → 파괴적인 돌진 충격 → 보병 장갑
  if (!near.activated) {
    const engaged = g.units.find((u) => u.uid === near.uid)!.models.some((m) => M.models.some((n) => Math.hypot(m.x - n.x, m.y - n.y) < 1.6))
    if (!engaged)
      return {
        line: {
          stage: 1,
          ko: '주사위 2가 나왔지만 약 3″만 필요해서 닿았어요. 저글링이 해병에게 붙었어요.',
          en: 'Only a 2, but just ~3″ was needed: they reach the Marines.',
          charge: { die: 2, speed: 4, need: 3, pre: { ko: '이번엔 가까운 저글링이 해병에게 돌격해요. 충격탄은 한 라운드에 유닛마다 한 번이라 다시 쓸 수 없어요.', en: 'Now the near Zerglings charge the Marines. Concussive Shells works once per round per unit, so it is spent.' } },
          ref: '2.7.3',
        },
        button: { ko: '파괴적인 돌진', en: 'Devastating Charge' },
        next: (x) => {
          const r = rollCharge(x, near.uid, M.uid, () => 0.2)
          const y = r.models ? placeUnit(x, near.uid, r.models) : x
          return addLog(y, 'B', '저글링 → 해병 돌격 성공 (2 + 4 = 6″)', 'Zerglings charge the Marines (2 + 4 = 6″)')
        },
      }
    const trig = armourTrig(near, M, 4, 0)
    const options = reactionOptions(g, ME, trig).filter((o) => o.ability.id === 'Infantry Armor')
    return {
      line: {
        stage: 1,
        ko: '파괴적인 돌진: 돌격에 성공하면 바로 충격 굴림을 해요. 명중 4개. 해병이 방어 굴림을 하기 직전인 지금, 보병 장갑을 쓸 수 있어요: 실패한 방어 주사위 1개를 성공으로 바꿔요(강인함 1).',
        en: 'Devastating Charge: a successful charge rolls IMPACT right away. 4 hits. Now, just before the Marines’ Armour Roll, Infantry Armor can turn one failed save into a success (TOUGH 1).',
        dice: { ...IMPACT_DICE, upTo: 'hit' },
        do: { ko: "'보병 장갑'을 누르세요.", en: 'Press Infantry Armor.' },
        ref: '8.7.7',
      },
      button: { ko: '알겠어요', en: 'Got it' },
      next: (x) => x,
      ask: {
        trig,
        options,
        pick: (x, o) => {
          if (!o) return { refuse: { ko: '보병 장갑을 써 봐요', en: 'Use Infantry Armor' } }
          let y = applyReaction(x, o)
          y = kill(y, M.uid, 1)
          y = updateUnit(y, M.uid, { damage: 1 })
          y = addLog(y, 'B', '파괴적인 돌진: 해병 1기 쓰러짐, 1기 부상', 'Devastating Charge: 1 Marine down, 1 wounded')
          return { game: done(y, 'B', ['Zergling'], ME) }
        },
      },
    }
  }
  if (!hasFlag(M, IMPACT_SEEN))
    return {
      line: {
        stage: 1,
        ko: '방어 5+는 하나도 안 나왔지만, 보병 장갑으로 1개를 막았어요. 피해 3: 해병 1기가 쓰러지고 1기는 부상이에요. 안 썼다면 2기가 쓰러졌어요. 공학 연구소도 소모됐어요(이 카드 능력은 카드 소모가 비용이에요).',
        en: 'No 5+ saves, but Infantry Armor blocked one. 3 damage: one Marine down, one wounded. Without it, two would have fallen. Engineering Bay is exhausted (exhausting it is the cost).',
        dice: { ...IMPACT_DICE, prev: 'hit' },
        ref: '2.7.3',
      },
      button: { ko: '해병 차례', en: 'Marines’ turn' },
      next: (x) => flag(x, M.uid, IMPACT_SEEN),
    }
  // ③ 해병 반격 사격: 명중 → 방어·회피 → 피해 받기 직전 여왕의 수혈
  if (!hasFlag(M, SHOT_SEEN)) {
    const Q = unitOf(g, 'B', 'Queen')
    const used = (g.cards?.B ?? []).every((c) => !c.ready)
    if (!hasFlag(M, HITS_SEEN))
      return {
        line: {
          stage: 2,
          ko: '테란 차례: 해병이 붙어 온 저글링을 쏴요. 명중 7개, 그중 3개는 상성이라 방어 없이 피해가 돼요.',
          en: 'Terran turn: the Marines shoot the Zerglings on them. 7 hits, 3 of them Surge (no save).',
          dice: { ...SHOT_DICE, upTo: 'surge' },
          ref: '8.7.4',
        },
        button: { ko: '방어·회피 굴림', en: 'Armour and Evade' },
        next: (x) => flag(x, M.uid, HITS_SEEN),
      }
    if (!used)
      return {
        line: {
          stage: 2,
          ko: '방어 1개, 붙어 있어서 회피 2개를 했어요. 저글링이 피해 4를 받으려는 순간, 근처 여왕이 끼어들 수 있어요.',
          en: 'One save, and being engaged they Evaded two. Just as the Zerglings are about to take 4 damage, the nearby Queen can step in.',
          dice: { ...SHOT_DICE, prev: 'surge' },
          ref: '8.7.4',
        },
        button: { ko: '저그 반응 보기', en: 'Zerg reacts' },
        next: (x) => {
          const o = reactionOptions(x, 'B', damageTrig(M, near, 4)).find((r) => r.ability.id === 'Transfusion' && r.unit === Q.uid)
          let y = o ? applyReaction(x, o) : x
          y = addLog(y, 'B', '여왕 수혈: 저글링이 받는 피해 −2', 'Queen Transfusion: Zerglings take 2 less damage')
          y = addLog(kill(y, near.uid, 2), ME, '해병 → 저글링 사격: 저글링 2기 쓰러짐', 'Marines shoot the Zerglings: 2 down')
          return done(y, ME, ['Marine'], ME)
        },
      }
    return {
      line: {
        stage: 2,
        ko: '여왕의 수혈: 4″ 안의 아군 생체 유닛이 받는 피해를 2 줄여요. 진화장 카드를 소모해 BM 1을 냈어요. 피해 4가 2로 줄어 저글링은 2기만 쓰러지고 4기가 남았어요. 한 번 부딪히는 동안 양쪽이 반응형 능력을 세 번 썼어요.',
        en: 'Queen’s Transfusion: a friendly Biological unit within 4″ takes 2 less damage. Evolution Chamber was exhausted for 1 BM. 4 damage became 2: only two Zerglings fell, four remain. One clash, three Reactions from both sides.',
        ref: '2.7.3',
      },
      button: { ko: '정리 보기', en: 'Wrap up' },
      next: (x) => ({ ...flag(x, M.uid, SHOT_SEEN), phase: 'control' }),
    }
  }
  return null
}

export const FEEL_REACT: Lesson = {
  id: 'feelReact',
  no: 0,
  part: 1,
  title: { ko: '상대 차례에 끼어들기', en: 'Interrupting the opponent' },
  summary: { ko: '반응형 능력은 상대 차례에도 정해진 순간에 써요. 한 번의 교전에서 반응 세 번을 봐요.', en: 'Reactions fire at set moments, even on the opponent’s turn. See three in one clash.' },
  goals: [
    { ko: '반응형 능력은 상대 차례라도 정해진 순간(돌격 선언 등)에 끼어들어 써요.', en: 'Reactions interrupt at set moments (a charge declaration…), even on the opponent’s turn.' },
    { ko: '충격탄(돌격 선언), 보병 장갑(내 방어 직전), 수혈(상대가 피해 받기 직전)를 차례로 봐요.', en: 'Concussive Shells (charge declared), Infantry Armor (before my save), Transfusion (before they take damage).' },
    { ko: '이 장은 주사위 없이 결과를 정해 두고 보여 줘요.', en: 'This chapter shows fixed results without dice.' },
  ],
  rounds: 1,
  seed: 113,
  stages: [
    { ko: '돌격을 막는 반응', en: 'Stopping a charge' },
    { ko: '피해를 막는 반응', en: 'Saving against damage' },
    { ko: '상대도 반응해요', en: 'The opponent reacts too' },
  ],
  units: reactUnits,
  config: smallConfig(),
  build: reactBuild,
  cards: reactCards,
  over: (g) => g.phase === 'control',
  auto: reactAuto,
  coach: () => ({ stage: 0, ko: '', en: '' }),
  block: () => ({ ko: '버튼을 눌러 장면을 넘겨 보세요', en: 'Use the button to go on' }),
  recap: [
    { ko: '반응형 능력은 카드에 적힌 순간(돌격 선언, 공격 대상 지정 등)에만, 상대 차례에도 써요.', en: 'Reactions fire only at their trigger (charge declared, targeted…), even on the opponent’s turn.', ref: '2.7.3' },
    { ko: '충격탄: 8″ 안의 아군에게 적이 돌격을 선언하면, 그 적에게 속도(2) 약화.', en: 'Concussive Shells: when an enemy declares a charge on a friendly unit within 8″, it gets Speed (2) weakened.', ref: '2.7.3' },
    { ko: '보병 장갑 같은 전술 카드 반응은 카드를 소모하는 것이 비용이에요. 방어 굴림 직전에 강인함(1)을 줘요.', en: 'Tactical-card Reactions like Infantry Armor cost exhausting the card; it gives TOUGH (1) before an Armour Roll.', ref: '10.5' },
    { ko: '여왕의 수혈: 4″ 안의 다른 아군 생체 유닛이 피해를 받을 때 최종 피해 −2 (1 BM).', en: 'Queen’s Transfusion: when another friendly Biological unit within 4″ suffers damage, −2 Total Damage (1 BM).', ref: '2.7.3' },
    { ko: '한 활성화에 플레이어마다 반응은 하나, 같은 유닛의 같은 반응은 라운드에 한 번이에요.', en: 'One Reaction per player per Activation; a unit uses a named Reaction once per Round.', ref: '2.7.3' },
    { ko: '실제 게임에서 놓치기 쉬우니, 시뮬레이터가 물어볼 때마다 어떤 능력을 쓸 수 있는지 익혀 두세요.', en: 'They are easy to miss in real games; learn them as the simulator prompts you.', ref: '2.7.3' },
    { ko: '능력은 세 가지예요: 발동형(내 유닛 활성화 중에 골라 씀), 반응형(정해진 순간에 끼어듦), 지속형(늘 적용).', en: 'Abilities come in three kinds: Active (used during your activation), Reaction (at a trigger), Passive (always on).', ref: '2.7' },
    { ko: '비용은 카드를 소모해 만든 자원(테란 CP, 저그 BM, 프로토스 PE)으로 내요. 소모한 카드는 정리 및 갱신 때 다시 준비돼요.', en: 'Costs are paid with resources made by exhausting cards (Terran CP, Zerg BM, Protoss PE). Exhausted cards ready again at Cleanup.', ref: '10.5.2' },
  ],
}
