/**
 * 개념별 짧은 장: 한 장에 개념 하나, 1~3번 누르면 끝난다. 판은 이미 놓인 채로 시작하고 (placed),
 * 상대는 그 개념에 필요한 행동만 한다 (대개 패스만: aiPasses).
 *
 * 기초: 번갈아 하기와 패스 · 전개 · 이동 · 사격
 * 공격과 주사위: 명중·방어·피해 · 돌격과 충격 · 근접 전투 · 회피 · 상성
 */
import { addLog, alive, eligibleUnits, getUnit, isEngaged, newGame, placeUnit, rollCharge, speedOf, updateUnit, type Game, type Model, type Side, type Unit, type UnitSetup } from '../../engine'
import { canCharge, canShoot, card, evadeText, placed, rows, smallConfig, zergVsTerran, type CoachLine, type Lesson, type LessonAuto, type LessonUi } from './lessons'

const ME: Side = 'A'
const NEXT = { ko: '아래 버튼을 눌러 다음 단계로 가요.', en: 'Press the button below to go on.' }
const WAIT = { ko: '상대가 움직이는 걸 지켜보세요.', en: 'Watch the opponent.' }
const PASS = { ko: "'패스'를 누르세요.", en: 'Press Pass.' }
const mine = (g: Game, id: string) => g.units.find((u) => u.side === ME && u.card.id === id)
const myTurn = (g: Game) => g.turn === ME && !g.passed.includes(ME)
const activated = (g: Game, id: string) => !!mine(g, id)?.activated
const lastLog = (g: Game) => g.log[g.log.length - 1]?.ko ?? ''
const notAllowed = { ko: '이 장에서는 다른 걸 해 봐요', en: 'Try the other action in this chapter' }
const passBlock = (g: Game) => (eligibleUnits(g, ME).length ? { ko: '먼저 남은 유닛을 활성화해 봐요', en: 'Activate your remaining units first' } : null)

/** 주사위 창 단계마다 한 줄 (개념 장 공통). surge는 장마다 다르게 말할 수 있다 */
function diceStepLine(stage: number, ui: LessonUi, surge?: { ko: string; en: string }): CoachLine {
  const r = ui.roll
  switch (ui.diceStep) {
    case 'hit':
      return { stage, ko: `명중 수치${r ? `(${r.hitTarget}+)` : ''} 이상이 나온 주사위만 맞아요. 빗나간 주사위는 버려요.`, en: `Dice at or above the Hit value${r ? ` (${r.hitTarget}+)` : ''} hit; misses are discarded.`, do: NEXT, ref: '8.7.4' }
    case 'surge':
      return { stage, ...(surge ?? { ko: '상성은 ‘상성’ 장에서 봐요. 지금은 넘어가요.', en: 'Surge comes in a later chapter. Skip it for now.' }), do: NEXT, ref: '8.7.4' }
    case 'defense':
      return { stage, ko: `맞는 쪽이 방어 굴림을 해요. 방어 수치${r?.armTarget ? `(${r.armTarget}+)` : ''} 이상이면 그 명중을 막아요.`, en: `The target rolls Armour; at or above${r?.armTarget ? ` ${r.armTarget}+` : ''} blocks a hit.`, do: NEXT, ref: '8.7.4' }
    case 'evade':
      return { stage, ...evadeText(r), do: NEXT, ref: '8.7.4' }
    case 'damage':
      return { stage, ko: '막지 못한 주사위만큼 피해를 줘요. 체력이 다 찬 모형을 하나씩 제거해요.', en: 'Each unblocked die deals damage; models whose HP fills are removed.', do: NEXT, ref: '8.7.4' }
    default:
      return { stage, ko: r ? `주사위 수 = 공격하는 모형 수 × 무기 타수 (${r.models} × ${r.perModel}).` : '', en: r ? `Dice = attacking models × Rate of Attack (${r.models} × ${r.perModel}).` : '', do: NEXT, ref: '8.7.4' }
  }
}

/* ───────── 1. 번갈아 하기와 패스 (선공권) ─────────
 * 같은 판을 두 번 한다. 1회차: 테란이 두 유닛을 다 움직이는 사이 저그가 먼저 패스 → 공세 단계 저그 먼저 → 저글링 돌격·파괴적인 돌진,
 * 해병 사격은 붙어 있어 잘 막히고, 전투 단계에서 해병이 쓸려 나간다. 2회차('다시 해볼까요?'): 테란이 불곰을 남긴 채 먼저 패스 →
 * 공세 단계 테란 먼저 → 해병이 저글링을 먼저 쏴서 모두 잡는다. 이동 단계만 직접 하고, 공세·전투는 주사위 없이 정해 둔 결과를 보여 준다.
 */

const AGAIN = 'tut:again'
const zerglings = (g: Game) => g.units.find((u) => u.side === 'B' && u.card.id === 'Zergling')!
const again = (g: Game) => !!mine(g, 'Marauder')?.flags?.includes(AGAIN)
const radius = (u: Unit) => Math.max(u.base.a, u.base.b)
/** 두 유닛 모형 사이 가장 가까운 베이스 간격 */
function gapBetween(a: Unit, am: Model[], b: Unit): number {
  let best = Infinity
  for (const m of am) for (const n of b.models) best = Math.min(best, Math.hypot(m.x - n.x, m.y - n.y) - radius(a) - radius(b))
  return best
}
const centre = (ms: Model[]) => ({ x: ms.reduce((s, m) => s + m.x, 0) / ms.length, y: ms.reduce((s, m) => s + m.y, 0) / ms.length })
/** 저글링이 해병 쪽으로 곧장 다가간다: 속도만큼, 테란 유닛과 1.6″ 넘게 떨어진 채로 (교전 범위 1″ 밖) (판 안) */
function approach(g: Game): Model[] | null {
  const L = zerglings(g)
  const M = mine(g, 'Marine')!
  const foes = g.units.filter((u) => u.side === ME && u.onField && alive(u))
  const c = centre(L.models)
  const t = centre(M.models)
  const len = Math.hypot(t.x - c.x, t.y - c.y) || 1
  const dx = (t.x - c.x) / len
  const dy = (t.y - c.y) / len
  const r = radius(L)
  let best = 0
  for (let s = 0.1; s <= speedOf(L, g) + 1e-6; s += 0.1) {
    const ms = L.models.map((m) => ({ ...m, x: m.x + dx * s, y: m.y + dy * s }))
    if (ms.some((m) => m.x < r || m.y < r || m.x > g.config.board.w - r || m.y > g.config.board.h - r)) break
    if (foes.some((f) => gapBetween(L, ms, f) < 1.6)) break
    best = s
  }
  return best < 0.5 ? null : L.models.map((m) => ({ ...m, x: m.x + dx * best, y: m.y + dy * best }))
}
/** n기를 쓰러뜨린다: 적에게서 가장 먼 모형부터 (붙어 있는 모형은 남아 교전이 이어진다) */
export function kill(g: Game, uid: string, n: number): Game {
  const u = getUnit(g, uid)
  const foes = g.units.filter((o) => o.side !== u.side && o.onField && alive(o)).flatMap((o) => o.models)
  const near = (m: Model) => Math.min(...foes.map((f) => Math.hypot(f.x - m.x, f.y - m.y)))
  const gone = new Set([...u.models].sort((a, b) => near(b) - near(a)).slice(0, n).map((m) => m.id))
  return updateUnit(g, uid, { models: u.models.filter((m) => !gone.has(m.id)), damage: 0 })
}
export const done = (g: Game, side: Side, ids: string[], turn: Side): Game => ({ ...g, turn, units: g.units.map((u) => (u.side === side && ids.includes(u.card.id) ? { ...u, activated: true } : u)) })

const turnsUnits: UnitSetup[] = [
  { side: 'A', card: card('terran', 'Marine'), models: 6 },
  { side: 'A', card: card('terran', 'Marauder'), models: 2 },
  { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
]
const turnsBuild = (g: Game) => placed(g, [rows(6.5, 10.4, 6, 1.3, 3), rows(17, 10.3, 2, 2.2), rows(6, 1.2, 8, 1.3, 4, 1.3)], { phase: 'movement', round: 1 })

function turnsAuto(g: Game): LessonAuto | null {
  const L = zerglings(g)
  const M = mine(g, 'Marine')!
  const twice = again(g)
  if (g.phase === 'assault' && !twice) {
    if (!L.activated)
      return {
        line: { stage: 1, ko: '이동 단계에서 저그가 먼저 패스했으니, 공세 단계는 저그가 먼저예요. 저글링이 해병에게 돌격해요. 저글링은 돌격에 성공하면 파괴적인 돌진으로 바로 피해를 줘요.', en: 'Zerg passed first in Movement, so Zerg goes first in Assault. The Zerglings charge the Marines, and Devastating Charge hits right away.', ref: '8.4.2' },
        button: { ko: '돌격 보기', en: 'Watch the charge' },
        next: (x) => {
          const r = rollCharge(x, L.uid, M.uid, () => 0.999)
          let y = r.models ? placeUnit(x, L.uid, r.models) : x
          y = addLog(y, 'B', '저글링 → 해병 돌격 성공', 'Zerglings charge the Marines')
          y = addLog(kill(y, M.uid, 2), 'B', '파괴적인 돌진: 해병 2기 쓰러짐', 'Devastating Charge: 2 Marines down')
          return done(y, 'B', ['Zergling'], 'A')
        },
      }
    if (!M.activated)
      return {
        line: { dice: { what: { ko: '파괴적인 돌진: 충격(1) 5+', en: 'Devastating Charge: IMPACT (1) 5+' }, n: 8, hit: 4, blocked: 0, dmg: 4, hitOn: 5, armOn: 5 }, stage: 1, ko: '해병 2기가 쓰러졌어요. 이제 테란 차례예요. 붙어 있는 해병이 저글링을 쏴요. 불곰은 못 쏴요: 교전 중이 아닌 유닛은 교전 중인 적을 노릴 수 없어요.', en: 'Two Marines are down. Now Terran: the engaged Marines shoot the Zerglings. The Marauders cannot: an unengaged unit cannot target an Engaged unit.', ref: '8.7.3' },
        button: { ko: '사격 보기', en: 'Watch the shooting' },
        next: (x) => done(addLog(addLog(kill(x, L.uid, 1), 'A', '해병 사격: 저글링 1기만 쓰러짐', 'Marines shoot: only 1 Zergling down'), 'A', '불곰: 교전 중인 적은 노릴 수 없어 사격 못 함', 'Marauders: cannot target an Engaged unit'), 'A', ['Marine', 'Marauder'], 'B'),
      }
    return {
      line: { dice: { what: { ko: '해병 사격', en: 'Marines shoot' }, n: 8, hit: 6, blocked: 1, evaded: 4, dmg: 1, hitOn: 3, armOn: 6, evadeOn: 4, why: { ko: '교전 중이라 사격을 회피할 수 있어요', en: 'Engaged, so it may Evade shooting' } }, stage: 1, ko: '저글링은 1기만 쓰러졌어요. 적과 붙어 있는(교전 중인) 유닛은 사격을 회피로 쉽게 막아요. 그래서 먼저 붙는 쪽이 유리해요.', en: 'Only one Zergling fell. Engaged units easily Evade shooting, so getting in first pays off.', ref: '8.7.4' },
      button: { ko: '전투 단계로', en: 'On to Combat' },
      next: (x) => ({ ...x, phase: 'combat', firstPlayer: 'B', turn: 'B', passed: [], units: x.units.map((u) => ({ ...u, activated: false })) }),
    }
  }
  if (g.phase === 'combat' && !twice) {
    if (alive(M))
      return {
        line: { stage: 1, ko: '전투 단계에서는 붙어 있는 유닛끼리 근접 공격해요. 저글링은 근접 전투에 강해요.', en: 'In Combat, engaged units fight in melee. Zerglings are strong up close.', ref: '8.8' },
        button: { ko: '근접 공격 보기', en: 'Watch the melee' },
        next: (x) => done(addLog(kill(x, M.uid, M.models.length), 'B', '저글링 근접 공격: 해병 모두 쓰러짐', 'Zerglings fight: all Marines down'), 'B', ['Zergling'], 'A'),
      }
    return {
      line: { dice: { what: { ko: '저글링 근접 공격', en: 'Zerglings fight' }, n: 14, hit: 10, blocked: 2, dmg: 8, hitOn: 4, armOn: 5 }, stage: 1, ko: '해병이 모두 쓰러졌어요. 저그가 먼저 패스해서 공세 단계를 먼저 시작한 덕이에요. 이번엔 테란이 먼저 패스해 볼까요?', en: 'All Marines are gone, because Zerg passed first and started the Assault. This time, let Terran pass first.', ref: '8.4.2' },
      button: { ko: '다시 해볼까요?', en: 'Try again?' },
      next: () => {
        const y = turnsBuild(newGame(smallConfig(), turnsUnits))
        return { ...y, units: y.units.map((u) => (u.card.id === 'Marauder' ? { ...u, flags: [...(u.flags ?? []), AGAIN] } : u)) }
      },
    }
  }
  if (g.phase === 'assault' && twice) {
    if (alive(L))
      return {
        line: { stage: 2, ko: '이번엔 테란이 먼저 패스했으니, 공세 단계는 테란이 먼저예요. 저글링이 돌격하기 전에 해병이 먼저 쏴요.', en: 'Terran passed first this time, so Terran goes first in Assault. The Marines shoot before the Zerglings can charge.', ref: '8.4.2' },
        button: { ko: '사격 보기', en: 'Watch the shooting' },
        next: (x) => done(addLog(kill(x, L.uid, L.models.length), 'A', '해병 사격: 저글링 모두 쓰러짐', 'Marines shoot: all Zerglings down'), 'A', ['Marine'], 'B'),
      }
    return {
      line: { dice: { what: { ko: '해병 사격', en: 'Marines shoot' }, n: 12, hit: 9, blocked: 1, evaded: 0, dmg: 8, hitOn: 3, armOn: 6 }, stage: 2, ko: '저글링이 모두 쓰러졌어요! 아까와 달리 해병과 붙어 있지 않아서 회피 굴림을 못 했어요. 저글링은 방어(6+)는 약하고 회피(4+)는 높은 유닛이라, 붙기 전에 먼저 맞으면 약해요. 판도 유닛도 같은데 먼저 패스한 쪽이 바뀌자 결과가 뒤집혔어요. 대신 불곰은 이동 단계에서 쉬었어요. 먼저 패스하면 남은 유닛은 그 단계에 더 못 움직여요.', en: 'All Zerglings are gone! Unlike before, they were not Engaged, so they could not Evade. Zerglings have weak Armour (6+) but high Evade (4+), so getting shot first hurts them. Same board, same units, but passing first flipped the result. The cost: the Marauders sat out the Movement phase.', ref: '8.7.4' },
      button: { ko: '정리 보기', en: 'Wrap up' },
      next: (x) => ({ ...x, phase: 'control' }),
    }
  }
  return null
}

export const TURNS_LESSON: Lesson = {
  id: 'turns',
  no: 0,
  part: 1,
  title: { ko: '번갈아 하기와 선공', en: 'Taking turns and going first' },
  summary: { ko: '유닛을 하나씩 번갈아 움직이고, 먼저 패스한 쪽이 다음 단계를 먼저 해요. 같은 판을 두 번 해 봐요.', en: 'Take turns one unit at a time; the first to pass goes first next phase. Play the same board twice.' },
  goals: [
    { ko: '내 유닛 하나를 움직이면 상대 차례가 돼요.', en: 'Moving one unit hands the turn to the opponent.' },
    { ko: '먼저 패스한 쪽이 다음 단계를 먼저 시작해요 (선공).', en: 'The first to pass starts the next phase (first player).' },
    { ko: '같은 판을 두 번 해서, 선공이 결과를 어떻게 바꾸는지 봐요.', en: 'Play the same board twice to see how going first changes the result.' },
    { ko: '이 장은 주사위 없이 결과를 정해 두고 보여 줘요. 실제 게임에서는 주사위 운이 따라요.', en: 'This chapter shows fixed results without dice. Real games have dice luck.' },
  ],
  rounds: 1,
  seed: 101,
  stages: [
    { ko: '번갈아 하기', en: 'Taking turns' },
    { ko: '먼저 패스한 쪽이 선공', en: 'First to pass goes first' },
    { ko: '선공이 바꾸는 결과', en: 'What going first changes' },
  ],
  units: turnsUnits,
  config: smallConfig(),
  build: turnsBuild,
  phaseNotes: true,
  over: (g) => again(g) && g.phase === 'control',
  aiCmds: (g) => {
    if (g.phase !== 'movement') return null
    const L = zerglings(g)
    if (L.activated) return [{ t: 'pass', side: 'B' }]
    const to = approach(g)
    return [to ? { t: 'move', side: 'B', unit: L.uid, models: to, how: 'move' } : { t: 'hold', side: 'B', unit: L.uid }, { t: 'end', side: 'B', unit: L.uid }]
  },
  auto: turnsAuto,
  coach: (g, ui) => {
    const twice = again(g)
    const left = eligibleUnits(g, ME).length
    if (!myTurn(g)) {
      if (g.passed.includes(ME)) return { stage: twice ? 2 : 1, ko: '내가 먼저 패스했어요. 그래서 공세 단계는 테란이 먼저예요. 저그는 남은 게 없어 곧 패스해요.', en: 'You passed first, so Terran goes first in Assault.', do: WAIT, ref: '8.4.2' }
      // 저글링이 이미 활성화를 마쳤으면 저그는 패스만 남는다. 해병이 바짝 붙어 왔으면 저글링은 더 다가가지 않고 위치 사수
      if (zerglings(g).activated) return { stage: twice ? 2 : 0, ko: '저그는 움직일 유닛이 남지 않아 곧 패스해요.', en: 'Zerg has nothing left to move and will pass.', do: WAIT, ref: '8.2.1' }
      if (!approach(g)) return { stage: twice ? 2 : 0, ko: '내가 유닛 하나를 움직였으니 이제 상대 차례예요. 해병이 이미 코앞이라 저글링은 그 자리를 지켜요 (위치 사수).', en: 'You moved one unit, so it is the opponent’s turn. The Marines are already close, so the Zerglings Hold.', do: WAIT, ref: '8.2' }
      return { stage: twice ? 2 : 0, ko: '내가 유닛 하나를 움직였으니 이제 상대 차례예요. 저글링이 다가와요.', en: 'You moved one unit, so it is the opponent’s turn. The Zerglings close in.', do: WAIT, ref: '8.2' }
    }
    if (twice) {
      if (activated(g, 'Marine'))
        return { stage: 2, ko: '이번엔 불곰을 남겨 둔 채 먼저 패스해요. 그러면 공세 단계는 테란이 먼저예요.', en: 'This time, pass first while the Marauders are still waiting. Then Terran goes first in Assault.', do: PASS, ref: '8.4.2' }
      if (ui.mode === 'move') return { stage: 2, ko: '어디든 괜찮아요.', en: 'Anywhere is fine.', do: { ko: '판을 눌러 옮길 자리를 고르세요.', en: 'Tap the board to pick a spot.' }, ref: '8.5.3' }
      if (ui.selected) return { stage: 2, ko: '', en: '', do: { ko: "'이동'이나 '위치 사수'를 누르세요.", en: 'Press Move or Hold.' }, ref: '8.5' }
      return { stage: 2, ko: '같은 판으로 다시 해요. 이번엔 해병만 움직이고 먼저 패스해 봐요.', en: 'Same board again. This time move only the Marines, then pass first.', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.2' }
    }
    if (!left) {
      if (g.passed.includes('B')) return { stage: 1, ko: '저그가 먼저 패스했어요 (선공 마커를 가져가요). 먼저 패스한 쪽이 다음 단계를 먼저 해요. 나도 움직일 유닛이 없으니 패스해요.', en: 'Zerg passed first and takes the First Player Marker. Nothing left for you either: pass.', do: PASS, ref: '8.4.2' }
      return { stage: 1, ko: '움직일 유닛이 남지 않았어요. 이때 패스해요.', en: 'No units left to move: pass.', do: PASS, ref: '8.2.1' }
    }
    if (ui.mode === 'move') return { stage: 0, ko: '어디든 괜찮아요. 한 유닛만 움직이고 나면 상대 차례가 돼요.', en: 'Anywhere is fine. After one unit, the opponent takes a turn.', do: { ko: '판을 눌러 옮길 자리를 고르세요.', en: 'Tap the board to pick a spot.' }, ref: '8.5.3' }
    if (ui.selected) return { stage: 0, ko: '이동은 속도만큼 움직이기, 위치 사수는 그 자리에 그대로 있기예요.', en: 'Move goes up to Speed; Hold stays put.', do: { ko: "'이동'이나 '위치 사수'를 누르세요.", en: 'Press Move or Hold.' }, ref: '8.5' }
    if (activated(g, 'Marine') || activated(g, 'Marauder'))
      return { stage: 0, ko: '저그는 저글링 하나뿐이라 할 게 없어요. 나는 남은 유닛을 마저 움직여요.', en: 'Zerg has only the Zerglings. Activate your remaining unit.', do: { ko: '남은 유닛을 고르세요.', en: 'Pick your remaining unit.' }, ref: '8.2' }
    return { stage: 0, ko: '이동 단계에서는 양쪽이 유닛을 하나씩 번갈아 움직여요.', en: 'In Movement, players move one unit at a time, taking turns.', do: { ko: '해병이나 불곰을 고르세요.', en: 'Pick the Marines or the Marauders.' }, ref: '8.2' }
  },
  block: (g, _me, sel, act) => {
    if (again(g)) {
      if (act === 'pass') return activated(g, 'Marine') ? null : { ko: '먼저 해병을 움직여 봐요', en: 'Move the Marines first' }
      if (sel?.card.id === 'Marauder') return { ko: '이번엔 불곰을 남겨 두고 먼저 패스해 봐요', en: 'Leave the Marauders and pass first this time' }
      return act === 'move' || act === 'hold' ? null : notAllowed
    }
    return act === 'pass' ? passBlock(g) : act === 'move' || act === 'hold' ? null : notAllowed
  },
  recap: [
    { ko: '양쪽은 유닛을 하나씩 번갈아 활성화해요.', en: 'Players alternate, one unit at a time.', ref: '8.2' },
    { ko: '먼저 패스한 쪽이 선공 마커를 가져가 다음 단계를 먼저 시작해요.', en: 'The first to pass takes the First Player Marker and starts the next phase.', ref: '8.4.2' },
    { ko: '먼저 움직이면 먼저 붙거나 먼저 쏠 수 있어요. 붙어 있는 유닛은 사격을 쉽게 막아요.', en: 'Going first lets you charge or shoot first. Engaged units shrug off shooting.', ref: '8.7.4' },
    { ko: '대신 패스하면 그 단계에 남은 유닛은 더 못 움직여요. 언제 패스할지가 작전이에요.', en: 'But after passing, your remaining units sit out the phase. When to pass is a tactic.', ref: '8.2.1' },
  ],
}

/* ───────── 2. 전개 ───────── */

export const DEPLOY_LESSON: Lesson = {
  id: 'deploy',
  no: 0,
  part: 2,
  title: { ko: '전개', en: 'Deploying' },
  summary: { ko: '판 밖에 있는 유닛을 내 가장자리로 들여보내요.', en: 'Bring a unit onto the board from your edge.' },
  goals: [
    { ko: '모든 유닛은 판 밖(예비 병력)에서 시작해요.', en: 'Every unit starts off the board (in Reserves).' },
    { ko: '전개: 내 가장자리(판 아래쪽)로 들어와 속도만큼 움직여요.', en: 'Deploy: enter from your edge (bottom) and move up to Speed.' },
    { ko: '대표 모형을 먼저 놓고, 나머지 모형은 그 곁에 놓아요.', en: 'Place the leading model first, then the rest near it.' },
  ],
  rounds: 1,
  seed: 102,
  stages: [
    { ko: '전개', en: 'Deploying' },
    { ko: '모형 놓기', en: 'Placing models' },
  ],
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 6 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
  ],
  config: smallConfig(),
  build: (g) => placed(g, [null, rows(9, 1.2, 8, 1.3, 4, 1.3)], { phase: 'movement', round: 1 }),
  aiPasses: () => true,
  over: (g) => activated(g, 'Marine'),
  coach: (g, ui) => {
    if (ui.mode === 'deploy')
      return {
        stage: 1,
        ko: '대표 모형(첫 모형)을 먼저 판 아래쪽 가장자리에서 속도만큼 안에 놓아요. 나머지는 그 곁에 하나씩 놓거나 자동으로 놓아요. 상대 영향권(판 위쪽 4″) 안에는 놓을 수 없어요.',
        en: 'Place the leading model within Speed of the bottom edge, then the rest near it one by one or automatically. Not inside the opponent’s Zone of Influence (top 4″).',
        do: { ko: '판 아래쪽을 눌러 놓으세요.', en: 'Tap near the bottom edge.' },
        ref: '8.5.5',
      }
    if (ui.selected) return { stage: 0, ko: '판 밖의 유닛이 들어오는 행동을 전개라고 해요.', en: 'Bringing a unit onto the board is called Deploying.', do: { ko: "'전개'를 누르세요.", en: 'Press Deploy.' }, ref: '8.5.5' }
    if (!myTurn(g)) return { stage: 0, ko: '', en: '', do: WAIT, ref: '8.2' }
    return { stage: 0, ko: '해병은 아직 판 밖(예비 병력)에 있어요.', en: 'The Marines are still off the board (in Reserves).', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.5.5' }
  },
  block: (_g, _me, _sel, act) => (act === 'deploy' ? null : notAllowed),
  recap: [
    { ko: '모든 유닛은 예비 병력(판 밖)에서 시작해요.', en: 'Every unit starts in Reserves.', ref: '8.5.5' },
    { ko: '전개는 내 진입 경계로 들어와 속도만큼 움직이는 행동이에요.', en: 'Deploy enters across your Entry Edge and moves up to Speed.', ref: '8.5.5' },
    { ko: '나머지 모형은 대표 모형 곁에, 서로 떨어지지 않게(대형) 놓아요.', en: 'The rest go near the leading model, keeping coherency.', ref: '4.4' },
  ],
}

/* ───────── 3. 이동 ───────── */

export const MOVE_LESSON: Lesson = {
  id: 'move',
  no: 0,
  part: 2,
  title: { ko: '이동', en: 'Moving' },
  summary: { ko: '해병을 속도만큼 옮겨 마커 쪽으로 가요.', en: 'Move the Marines up to their Speed toward the marker.' },
  goals: [
    { ko: '이동: 대표 모형을 속도만큼 옮겨요.', en: 'Move: the leading model goes up to its Speed.' },
    { ko: '나머지 모형은 서로 떨어지지 않게(대형) 따라와요.', en: 'The rest follow, staying together (coherency).' },
  ],
  rounds: 1,
  seed: 103,
  stages: [{ ko: '이동', en: 'Moving' }],
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 6 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
  ],
  config: smallConfig(),
  build: (g) => placed(g, [rows(4, 10.6, 6, 1.3, 3), rows(16, 1.2, 8, 1.3, 4, 1.3)], { phase: 'movement', round: 1 }),
  aiPasses: () => true,
  over: (g) => activated(g, 'Marine'),
  coach: (g, ui) => {
    const m = mine(g, 'Marine')
    const spd = m ? speedOf(m, g) : 4
    if (ui.mode === 'move')
      return {
        stage: 0,
        ko: `초록 원이 대표 모형이 갈 수 있는 거리(속도 ${spd}″)예요. 나머지 모형은 서로 붙어서 따라와요.`,
        en: `The ring shows how far the leading model can go (Speed ${spd}″). The rest follow, staying together.`,
        do: { ko: '마커 5 쪽 판을 누르세요.', en: 'Tap the board toward marker 5.' },
        ref: '8.5.3',
      }
    if (ui.selected) return { stage: 0, ko: `해병 속도는 ${spd}″예요.`, en: `Marine Speed is ${spd}″.`, do: { ko: "'이동'을 누르세요.", en: 'Press Move.' }, ref: '8.5.3' }
    return { stage: 0, ko: '', en: '', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.5.3' }
  },
  block: (_g, _me, _sel, act) => (act === 'move' ? null : notAllowed),
  recap: [
    { ko: '이동은 대표 모형을 속도만큼 옮기고, 나머지 모형을 대형에 맞춰 놓아요.', en: 'Move the leading model up to Speed, then place the rest in coherency.', ref: '8.5.3' },
    { ko: '대형: 모형끼리 정해진 거리 안에 붙어 있어야 해요.', en: 'Coherency: models must stay close to each other.', ref: '4.4' },
  ],
}

/* ───────── 4. 사격 ───────── */

export const SHOOT_LESSON: Lesson = {
  id: 'shoot',
  no: 0,
  part: 2,
  title: { ko: '사격', en: 'Shooting' },
  summary: { ko: '사거리 안의 적을 골라 쏴요.', en: 'Pick an enemy in range and shoot.' },
  goals: [
    { ko: '공세 단계에는 사격이나 돌격을 해요.', en: 'In the Assault Phase units shoot or charge.' },
    { ko: '무기 사거리 안에 있는 적만 쏠 수 있어요.', en: 'You can only shoot enemies within weapon range.' },
  ],
  rounds: 1,
  seed: 104,
  stages: [
    { ko: '사격', en: 'Shooting' },
    { ko: '사거리', en: 'Range' },
  ],
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 6 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
    { side: 'B', card: card('zerg', 'Roach'), models: 2 },
  ],
  config: smallConfig(),
  build: (g) => placed(g, [rows(3, 10.6, 6, 1.3, 3), rows(3, 3.4, 8, 1.3, 4, 1.3), rows(20.5, 1.6, 2, 2.2)], { phase: 'assault', round: 1 }),
  aiPasses: () => true,
  over: (g) => activated(g, 'Marine'),
  coach: (_g, ui) => {
    if (ui.pending === 'attack') return { stage: 0, ko: '주사위는 다음 장에서 한 단계씩 봐요. 지금은 결과만 보세요.', en: 'The next chapter walks through the dice. Just see the result now.', do: { ko: "'결과까지'를 누르세요.", en: "Press 'To the result'." }, ref: '8.7.4' }
    if (ui.mode === 'shoot')
      return { stage: 1, ko: '해병 무기 사거리는 12″예요. 저글링은 사거리 안, 오른쪽 위 바퀴는 사거리 밖이라 못 골라요.', en: "The Marines' range is 12″. The Zerglings are in range; the Roaches top right are not.", do: { ko: '저글링을 누르세요.', en: 'Tap the Zerglings.' }, ref: '8.7.3' }
    if (ui.selected) return { stage: 0, ko: '공세 단계에는 유닛마다 사격이나 돌격 중 하나를 해요.', en: 'In Assault each unit shoots or charges.', do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' }, ref: '8.7' }
    return { stage: 0, ko: '', en: '', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.7' }
  },
  block: (_g, _me, _sel, act) => (act === 'shoot' ? null : notAllowed),
  recap: [
    { ko: '사격: 무기 사거리 안에 보이는 적 유닛 하나를 골라 쏴요.', en: 'Shoot one visible enemy unit within weapon range.', ref: '8.7.3' },
    { ko: '사거리 밖의 적은 고를 수 없어요.', en: 'Enemies out of range cannot be picked.', ref: '8.7.3' },
  ],
}

/* ───────── 5. 주사위: 명중 → 방어 → 피해 ───────── */

export const DICE_LESSON: Lesson = {
  id: 'dice',
  no: 0,
  part: 3,
  title: { ko: '주사위: 명중·방어·피해', en: 'Dice: hit, armour, damage' },
  summary: { ko: '사격 한 번의 주사위를 한 단계씩 따라가요.', en: 'Follow one attack’s dice step by step.' },
  goals: [
    { ko: '공격하는 쪽이 명중 굴림을 해요.', en: 'The attacker rolls to hit.' },
    { ko: '맞는 쪽이 방어 굴림으로 막아요.', en: 'The defender rolls Armour to block.' },
    { ko: '막지 못한 만큼 피해를 줘요.', en: 'Unblocked hits deal damage.' },
  ],
  rounds: 1,
  seed: 105,
  stages: [
    { ko: '주사위 수', en: 'Dice count' },
    { ko: '명중', en: 'Hit' },
    { ko: '방어', en: 'Armour' },
    { ko: '피해', en: 'Damage' },
  ],
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 6 },
    { side: 'B', card: card('zerg', 'Roach'), models: 2 },
  ],
  config: smallConfig(),
  build: (g) => placed(g, [rows(8, 10.6, 6, 1.3, 3), rows(9, 4.4, 2, 2.2)], { phase: 'assault', round: 1 }),
  aiPasses: () => true,
  noSkip: true,
  over: (g) => activated(g, 'Marine'),
  coach: (_g, ui) => {
    if (ui.pending === 'attack') {
      const st = ({ hit: 1, surge: 1, defense: 2, evade: 2, damage: 3 } as Record<string, number>)[ui.diceStep ?? ''] ?? 0
      return diceStepLine(st, ui, { ko: '해병 총은 바퀴(장갑)와 상성이 안 맞아서 이 단계는 건너뛰어요. 상성은 ‘상성’ 장에서 봐요.', en: "The Marines' rifle doesn't match the Armoured Roaches, so this step is skipped (Surge: later chapter)." })
    }
    if (ui.mode === 'shoot') return { stage: 0, ko: '', en: '', do: { ko: '바퀴를 누르세요.', en: 'Tap the Roaches.' }, ref: '8.7.3' }
    if (ui.selected) return { stage: 0, ko: '', en: '', do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' }, ref: '8.7.3' }
    return { stage: 0, ko: '해병으로 바퀴를 쏘고 주사위를 한 단계씩 봐요.', en: 'Shoot the Roaches and follow the dice.', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.7.4' }
  },
  block: (_g, _me, _sel, act) => (act === 'shoot' ? null : notAllowed),
  recap: [
    { ko: '주사위 수 = 공격하는 모형 수 × 무기 타수.', en: 'Dice = attacking models × Rate of Attack.', ref: '8.7.4' },
    { ko: '명중 수치 이상이면 맞고, 맞은 쪽은 방어 수치 이상으로 막아요.', en: 'At or above Hit hits; the target blocks at or above Armour.', ref: '8.7.4' },
    { ko: '막지 못한 주사위 × 무기 피해만큼 피해를 줘요.', en: 'Unblocked dice × weapon Damage is dealt.', ref: '8.7.4' },
  ],
}

/* ───────── 6. 돌격과 충격 (나는 저그) ───────── */

export const CHARGE_LESSON: Lesson = {
  id: 'charge',
  no: 0,
  part: 3,
  title: { ko: '돌격과 충격', en: 'Charge and Impact' },
  summary: { ko: '이번엔 저그예요. 저글링으로 해병에게 돌격해요.', en: 'You play Zerg: charge the Marines with Zerglings.' },
  goals: [
    { ko: '돌격 거리 = 속도 + 주사위 1개. 닿으면 적에게 붙어요.', en: 'Charge distance = Speed + 1 die. If it reaches, you make contact.' },
    { ko: '붙으면 두 유닛은 교전 중이 돼요.', en: 'Then both units are Engaged.' },
    { ko: '돌격이 닿으면 덤으로 충격 공격을 해요.', en: 'A connecting charge adds an Impact attack.' },
  ],
  rounds: 1,
  seed: 106,
  stages: [
    { ko: '돌격', en: 'Charge' },
    { ko: '교전', en: 'Engaged' },
    { ko: '충격', en: 'Impact' },
  ],
  units: [
    { side: 'A', card: card('zerg', 'Zergling'), models: 8 },
    { side: 'B', card: card('terran', 'Marine'), models: 6 },
  ],
  config: smallConfig(zergVsTerran()),
  build: (g) => placed(g, [rows(7, 8.4, 8, 1.3, 4, 1.3), rows(7.6, 3.4, 6, 1.3, 3, -1.3)], { phase: 'assault', round: 1 }),
  aiPasses: () => true,
  over: (g) => activated(g, 'Zergling'),
  coach: (g, ui) => {
    if (ui.pending === 'charge') return { stage: 0, ko: '주사위를 굴려 속도에 더해요. 해병까지 닿으면 성공이에요.', en: 'Roll a die and add Speed. Reach the Marines to succeed.', do: { ko: '아래 버튼을 누르세요.', en: 'Press the button below.' }, ref: '8.7.7' }
    if (ui.pending === 'attack') {
      if (!ui.diceStep || ui.diceStep === 'cards') return { stage: 2, ko: '충격: 돌격이 닿으면 근접 공격 전에 덤으로 하는 공격이에요. 주사위는 사격과 같은 순서예요.', en: 'Impact: a bonus attack when a charge connects, before melee. Dice go as in shooting.', do: NEXT, ref: '8.7.7' }
      return diceStepLine(2, ui)
    }
    const lings = mine(g, 'Zergling')
    if (lastLog(g).endsWith('돌격 성공') || (lings && isEngaged(g, lings)))
      return { stage: 1, ko: '저글링이 달려가 해병에게 붙었어요. 이제 둘은 교전 중이에요.', en: 'The Zerglings ran in; both units are now Engaged.', do: { ko: '판에서 저글링이 움직이는 걸 보세요.', en: 'Watch the Zerglings move.' }, ref: '8.7.7' }
    if (ui.mode === 'charge') return { stage: 0, ko: '', en: '', do: { ko: '해병을 누르세요.', en: 'Tap the Marines.' }, ref: '8.7.7' }
    if (ui.selected) return { stage: 0, ko: `돌격 거리는 속도(${lings ? speedOf(lings, g) : 4}″) + 주사위 1개예요.`, en: `Charge distance is Speed (${lings ? speedOf(lings, g) : 4}″) + 1 die.`, do: { ko: "'돌격'을 누르세요.", en: 'Press Charge.' }, ref: '8.7.7' }
    return { stage: 0, ko: '이번엔 내가 저그예요. 돌격은 적에게 달려가 붙는 행동이에요.', en: 'You are Zerg this time. A charge runs in to make contact.', do: { ko: '저글링을 고르세요.', en: 'Pick the Zerglings.' }, ref: '8.7.7' }
  },
  block: (g, _me, sel, act) => (act === 'charge' || (sel && !canCharge(g, sel)) ? null : notAllowed),
  recap: [
    { ko: '돌격: 속도 + 주사위 1개 거리 안의 적에게 달려가 붙어요.', en: 'Charge: run Speed + 1 die to reach an enemy.', ref: '8.7.7' },
    { ko: '붙은 두 유닛은 교전 중이 되고, 전투 단계에 근접 공격을 해요.', en: 'Both units are Engaged and fight in Combat.', ref: '8.8' },
    { ko: '충격(IMPACT)이 있는 유닛은 돌격이 닿으면 덤으로 공격해요.', en: 'Units with IMPACT attack as a bonus when a charge connects.', ref: '8.7.7' },
  ],
}

/* ───────── 7. 근접 전투 ───────── */

const contact = (g: Game) => placed(g, [rows(5.6, 7.2, 6, 1.3, 6), rows(5, 5.9, 8, 1.3, 8)], { phase: 'combat', round: 1 })

export const MELEE_LESSON: Lesson = {
  id: 'melee',
  no: 0,
  part: 3,
  title: { ko: '근접 전투', en: 'Close combat' },
  summary: { ko: '붙어 있는 저글링과 근접 공격을 주고받아요.', en: 'Trade melee attacks with the Zerglings in contact.' },
  goals: [
    { ko: '전투 단계에는 붙어 있는(교전 중인) 유닛만 근접 공격을 해요.', en: 'In Combat only Engaged units fight.' },
    { ko: '근접 공격도 사격처럼 주사위를 굴려요.', en: 'Melee rolls dice like shooting.' },
    { ko: '상대도 차례가 오면 반격해요.', en: 'The opponent fights back on its turn.' },
  ],
  rounds: 1,
  seed: 107,
  stages: [
    { ko: '근접 공격', en: 'Melee' },
    { ko: '반격', en: 'Fighting back' },
  ],
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 6 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
  ],
  config: smallConfig(),
  build: contact,
  over: (g) => g.phase !== 'combat',
  coach: (g, ui) => {
    if (ui.pending === 'attack') return diceStepLine(g.turn === ME ? 0 : 1, ui)
    if (!myTurn(g)) return { stage: 1, ko: '이제 저글링 차례예요. 붙어 있으니 저글링도 근접 공격해요.', en: 'Now the Zerglings fight back.', do: WAIT, ref: '8.8' }
    if (!eligibleUnits(g, ME).length) return { stage: 1, ko: '', en: '', do: PASS, ref: '8.8' }
    if (ui.mode === 'pilein') return { stage: 0, ko: '대열 정비: 떨어진 모형을 적에게 더 붙여 더 많이 싸우게 해요. 건너뛰어도 돼요.', en: 'Pile in: move models closer so more of them fight. You may skip.', do: { ko: '건너뛰거나 모형을 붙이세요.', en: 'Skip, or move models in.' }, ref: '8.8.1' }
    if (ui.mode === 'melee') return { stage: 0, ko: '', en: '', do: { ko: '저글링을 누르세요.', en: 'Tap the Zerglings.' }, ref: '8.8.1' }
    if (ui.selected) return { stage: 0, ko: '근접 무기로 공격해요.', en: 'Fight with a melee weapon.', do: { ko: '근접 공격을 고르세요.', en: 'Pick the melee attack.' }, ref: '8.8.1' }
    return { stage: 0, ko: '해병과 저글링이 붙어 있어요 (교전 중).', en: 'The Marines and Zerglings are in contact (Engaged).', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.8' }
  },
  block: (g, _me, _sel, act) => (act === 'pass' ? passBlock(g) : null),
  recap: [
    { ko: '전투 단계에는 교전 중인 유닛만, 번갈아 근접 공격해요.', en: 'In Combat, Engaged units take turns to fight.', ref: '8.8' },
    { ko: '대열 정비로 모형을 더 붙일 수 있어요 (선택).', en: 'Pile in to bring more models (optional).', ref: '8.8.1' },
  ],
}

/* ───────── 8. 회피 ───────── */

export const EVADE_LESSON: Lesson = {
  id: 'evade',
  no: 0,
  part: 3,
  title: { ko: '회피', en: 'Evading' },
  summary: { ko: '붙어 있는 저글링을 쏘면 저글링이 회피 굴림을 해요.', en: 'Shoot Zerglings in contact and they get to Evade.' },
  goals: [
    { ko: '붙어 있는(교전 중인) 적을 쏘면, 맞는 쪽이 회피 굴림을 해요.', en: 'Shooting an Engaged enemy gives it an Evade roll.' },
    { ko: '회피에 성공한 주사위는 피해가 되지 않아요.', en: 'Each successful Evade cancels damage.' },
  ],
  rounds: 1,
  seed: 108,
  stages: [
    { ko: '사격', en: 'Shooting' },
    { ko: '회피', en: 'Evade' },
  ],
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 6 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
  ],
  config: smallConfig(),
  build: (g) => ({ ...contact(g), phase: 'assault' }),
  aiPasses: () => true,
  noSkip: true,
  over: (g) => activated(g, 'Marine'),
  coach: (_g, ui) => {
    if (ui.pending === 'attack') return diceStepLine(ui.diceStep === 'evade' || ui.diceStep === 'damage' ? 1 : 0, ui)
    if (ui.mode === 'shoot') return { stage: 0, ko: '', en: '', do: { ko: '저글링을 누르세요.', en: 'Tap the Zerglings.' }, ref: '8.7.3' }
    if (ui.selected) return { stage: 0, ko: '붙어 있어도 붙어 있는 적은 쏠 수 있어요.', en: 'Engaged units may shoot the enemies they touch.', do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' }, ref: '8.7.3' }
    return { stage: 0, ko: '해병이 저글링과 붙어 있어요 (교전 중). 이 상태로 쏘면 무엇이 달라지는지 봐요.', en: 'The Marines are Engaged with the Zerglings. See what changes when you shoot.', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.7.4' }
  },
  block: (g, _me, sel, act) => (act === 'shoot' || (sel && !canShoot(g, sel)) ? null : notAllowed),
  recap: [
    { ko: '교전 중인 유닛이 원거리 공격을 맞으면 회피 굴림을 해요.', en: 'An Engaged unit hit by a ranged attack may Evade.', ref: '8.7.4' },
    { ko: '근접 공격과 충격에는 능력이 없으면 회피하지 않아요.', en: 'Melee and Impact allow Evade only through abilities.', ref: '8.7.4' },
  ],
}

/* ───────── 9. 상성 ───────── */

export const SURGE_LESSON: Lesson = {
  id: 'surge',
  no: 0,
  part: 3,
  title: { ko: '상성', en: 'Surge' },
  summary: { ko: '해병 총은 경장갑인 저글링에 잘 들어요.', en: "The Marines' rifle is strong against Light Zerglings." },
  goals: [
    { ko: '무기마다 잘 드는 상대(상성 유형)가 있어요.', en: 'Each weapon has a Surge type it is strong against.' },
    { ko: '상성이 맞으면 일부 명중이 방어를 건너뛰고 바로 피해가 돼요.', en: 'On a match, some hits skip armour and become damage.' },
  ],
  rounds: 1,
  seed: 109,
  stages: [
    { ko: '상성 확인', en: 'Match' },
    { ko: '상성 굴림', en: 'Surge roll' },
  ],
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 6 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
  ],
  config: smallConfig(),
  build: (g) => placed(g, [rows(8, 10.6, 6, 1.3, 3), rows(8, 4.2, 8, 1.3, 4, -1.3)], { phase: 'assault', round: 1 }),
  aiPasses: () => true,
  noSkip: true,
  over: (g) => activated(g, 'Marine'),
  coach: (_g, ui) => {
    const r = ui.roll
    if (ui.pending === 'attack') {
      if (!ui.diceStep || ui.diceStep === 'cards')
        return { stage: 0, ko: "무기 카드의 '상성 유형'은 경장갑, 저글링 카드에도 경장갑이 있어요. 둘이 맞아요.", en: "The weapon's Surge type is Light, and the Zerglings are Light: a match.", do: NEXT, ref: '8.7.4' }
      if (ui.diceStep === 'surge')
        return { stage: 1, ko: `상성 주사위(${r?.surge?.die ?? 'S'})를 굴려 나온 수만큼, 명중이 방어 굴림 없이 바로 피해가 돼요 (따로 빼 둔 주사위).`, en: `Roll the Surge die (${r?.surge?.die ?? 'S'}): that many hits skip armour and become damage (set aside).`, do: NEXT, ref: '8.7.4' }
      if (ui.diceStep === 'defense') return { stage: 1, ko: '따로 빼 둔 주사위는 방어 굴림을 하지 않아요. 나머지만 방어해요.', en: 'The set-aside dice skip the armour roll; only the rest are saved against.', do: NEXT, ref: '8.7.4' }
      return diceStepLine(1, ui)
    }
    if (ui.mode === 'shoot') return { stage: 0, ko: '', en: '', do: { ko: '저글링을 누르세요.', en: 'Tap the Zerglings.' }, ref: '8.7.3' }
    if (ui.selected) return { stage: 0, ko: '', en: '', do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' }, ref: '8.7.3' }
    return { stage: 0, ko: '', en: '', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.7.4' }
  },
  block: (_g, _me, _sel, act) => (act === 'shoot' ? null : notAllowed),
  recap: [
    { ko: '무기의 상성 유형과 대상 분류(경장갑·중장갑 등)가 맞으면 상성 주사위를 굴려요.', en: 'If the Surge type matches the target type, roll the Surge die.', ref: '8.7.4' },
    { ko: '나온 수만큼 명중이 방어를 건너뛰고 바로 피해가 돼요. 안 맞으면 상성 주사위는 버려요.', en: 'That many hits skip armour; without a match the Surge die is ignored.', ref: '8.7.4' },
  ],
}
