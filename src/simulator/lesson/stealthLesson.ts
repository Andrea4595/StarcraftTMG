/**
 * 5장 은신·잠복·공중: 2라운드 이동 단계, 이미 놓인 판에서 시작한다. 저그 바퀴 두 무리는 잠복해 있고 (잠복 = 은신 + 크기 0),
 * 저그는 자원이 없어 잠복을 풀 수 없다. 저그는 이번 장 내내 패스만 한다 (움직이면 잠복이 풀리므로).
 * 1. 해병: 궤도 사령부의 '스캐너 탐색'으로 마커 위 바퀴 옆에 탐지 표지를 놓는다 → 6″ 안 적은 은신을 잃어 멀리서도 노릴 수 있다.
 *    잠복은 그대로라 회피 굴림은 여전히 한다 (11 BURROWED).
 * 2. 불곰: 오른쪽 위 바퀴는 아직 은신이라 4″ 안으로 다가가야 노릴 수 있다 (11 HIDDEN). 은신이라 회피 굴림.
 * 3. 점령: 마커 위 바퀴는 잠복이라 마커를 점령도 경합도 못 한다. 공중 유닛도 마찬가지 (장 끝에 정리).
 */
import { baseDist, eligibleUnits, isHidden, resolveMarkers, type Game, type Side, type Unit } from '../../engine'
import { RACE_DATA } from '../races'
import { canShoot, card, frontlines, terranVsZerg, type CoachLine, type Lesson, type LessonUi } from './lessons'

const ME: Side = 'A'

const stages = [
  { ko: '잠복', en: 'Burrowed' },
  { ko: '탐지', en: 'Detection' },
  { ko: '은신 4″', en: 'Hidden 4″' },
  { ko: '점령', en: 'Control' },
]

const scanned = (g: Game) => (g.tokens ?? []).some((t) => t.kind === 'scan' && t.side === ME)
const isMarine = (u: Unit) => u.card.id === 'Marine'
const isMarauder = (u: Unit) => u.card.id === 'Marauder'
/** 오른쪽 위 바퀴 (2기) */
const roachFar = (g: Game) => g.units.filter((u) => u.side !== ME && u.card.id === 'Roach')[1]
const within4 = (a: Unit, b: Unit) => a.models.some((m) => b.models.some((n) => baseDist(m, a.base, n, b.base) <= 4 + 1e-6))

/** 마커 5는 왼쪽 (6,3.4), 그 위에 잠복한 바퀴 3기. 해병은 그 아래 6″쯤, 불곰은 오른쪽 아래, 잠복한 바퀴 2기는 오른쪽 위 (불곰의 4″ 밖) */
function build(g0: Game): Game {
  const units = g0.units.map((u) => ({
    ...u,
    models: u.models.map((m) => ({ ...m })),
    onField: true,
    statuses: u.side === ME ? u.statuses : ['BURROWED', 'HIDDEN'],
  }))
  const put = (u: Unit, spots: [number, number][]) => u.models.forEach((m, i) => Object.assign(m, { x: spots[i][0], y: spots[i][1] }))
  const [marine, marauder, roach3, roach2] = units
  put(marine, [[3, 10.6], [4.3, 10.6], [5.6, 10.6], [3.6, 9.4], [4.9, 9.4], [6.2, 9.4]])
  put(marauder, [[20, 10.6], [22, 10.6]])
  put(roach3, [[5, 3.4], [7, 3.4], [6, 1.6]])
  put(roach2, [[20.6, 2.6], [22.6, 2.6]])
  return { ...g0, units, phase: 'movement', round: 2, turn: ME, firstPlayer: ME, passed: [], roundAsked: 2 }
}

function coach(g: Game, ui: LessonUi): CoachLine {
  const far = roachFar(g)
  if (g.phase === 'control') {
    const r = resolveMarkers(g).find((x) => x.n === 5)
    const now = r ? ` 지금 마커 5: 테란 ${r.totals.A} : 저그 ${r.totals.B} → ${r.after === 'A' ? '테란' : r.after === 'B' ? '저그' : '아무도 안'} 점령.` : ''
    const nowEn = r ? ` Marker 5 now: Terran ${r.totals.A} : Zerg ${r.totals.B} → ${r.after === 'A' ? 'Terran' : r.after === 'B' ? 'Zerg' : 'nobody'}.` : ''
    return {
      stage: 3,
      ko: `바퀴가 마커 바로 위에 있어도 잠복 유닛은 마커를 점령하거나 경합할 수 없어요. 공중 유닛도 마찬가지예요.${now}`,
      en: `Even right on the marker, a Burrowed unit cannot Control or contest it. Neither can Flying units.${nowEn}`,
      ref: '11:BURROWED',
    }
  }
  if (g.phase === 'vp') return { stage: 3, ko: '승점은 임무 카드대로 받아요. 득점이 끝나면 이 장도 끝나요.', en: 'VP follow the mission card. The chapter ends after Scoring.', ref: '8.9.2' }
  if (ui.pending === 'attack') {
    const tgt = ui.roll ? g.units.find((u) => u.uid === ui.roll!.target) : null
    if (tgt && isHidden(g, tgt))
      return { stage: 2, ko: '은신한 유닛은 모든 공격에 회피 굴림을 해요. 회피 단계에서 막아 낸 주사위가 빠져요.', en: 'A HIDDEN unit may Evade every attack. Watch the Evade step remove dice.', ref: '11:HIDDEN' }
    return {
      stage: 1,
      ko: '탐지 표지 덕에 멀리서도 노렸어요. 하지만 바퀴는 여전히 잠복 상태라, 잠복만으로도 회피 굴림을 해요.',
      en: 'The scan let you target it from afar, but the Roaches are still Burrowed, and Burrowed units may Evade every attack too.',
      ref: '11:BURROWED',
    }
  }
  if (g.phase === 'combat') {
    const T = { stage: 3, ko: '붙어 있는(교전 중인) 유닛이 없어서 전투 단계는 둘 다 패스만 해요.', en: 'Nobody is Engaged, so both sides just pass in Combat.', ref: '8.8' }
    return g.turn === ME && !g.passed.includes(ME) ? { ...T, do: { ko: "'패스'를 누르세요.", en: 'Press Pass.' } } : T
  }
  const myTurn = g.turn === ME && !g.passed.includes(ME)
  const sel = ui.selected
  if (g.phase === 'movement') {
    if (!myTurn) return { stage: 0, ko: '상대 차례예요.', en: "Opponent's turn.", ref: '8.4' }
    if (!scanned(g)) {
      if (sel && isMarine(sel))
        return {
          stage: 1,
          ko: '스캐너 탐색(궤도 사령부 카드)은 탐지 표지를 놓아, 그 6″ 안의 적이 은신을 잃게 해요.',
        do: { ko: "'스캐너 탐색'을 누르세요.", en: 'Press Scanner Sweep.' },
          en: "Press 'Scanner Sweep' (Orbital Command card). It sets an indicator by the Roaches on the marker; enemies within 6″ lose HIDDEN.",
          ref: '11:HIDDEN',
        }
      return {
        stage: 0,
        ko: '바퀴 두 무리가 땅속에 잠복해 있어요 (이름 옆 ‘잠’). 잠복하면 은신도 같이 얻어서, 4″ 안에서만 노릴 수 있어요.',
        do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' },
        en: 'Two Roach units are Burrowed (the ‘B’ badge by their names). Burrowing also gives HIDDEN and Size 0, and moving ends it. A HIDDEN unit can only be targeted from within 4″. Pick the Marines.',
        ref: '11:BURROWED',
      }
    }
    if (sel && isMarine(sel) && eligibleUnits(g, ME).some((u) => u.uid === sel.uid))
      return { stage: 1, ko: '마커 위 바퀴는 이제 은신이 아니라 멀리서도 노릴 수 있어요.', en: 'The Roaches on the marker are no longer HIDDEN and can be targeted from afar.', do: { ko: "'위치 사수'를 누르세요 (공세 단계에 쏴요).", en: 'Press Hold (shoot in Assault).' }, ref: '8.5.6' }
    const md = g.units.find((u) => u.side === ME && isMarauder(u))
    if (md && eligibleUnits(g, ME).some((u) => u.uid === md.uid)) {
      if (ui.mode === 'move') return { stage: 2, ko: '바퀴에 1″보다 가까이 붙을 수는 없어요.', en: 'You cannot end within 1″ of them.', do: { ko: '오른쪽 위 바퀴의 4″ 안으로 옮기세요.', en: 'Move within 4″ of the top-right Roaches.' }, ref: '11:HIDDEN' }
      return { stage: 2, ko: '오른쪽 위 바퀴는 아직 은신이에요. 4″ 안으로 다가가야 쏠 수 있어요.', en: 'The top-right Roaches are still HIDDEN. Get within 4″ to shoot them.', do: { ko: "불곰을 골라 '이동'을 누르세요.", en: 'Pick the Marauders and press Move.' }, ref: '11:HIDDEN' }
    }
    return { stage: 2, ko: '', en: '', do: { ko: "'패스'를 누르세요.", en: 'Press Pass.' }, ref: '8.4.2' }
  }
  if (g.phase === 'assault') {
    if (!myTurn) return { stage: 2, ko: '상대 차례예요. 잠복한 바퀴는 쏠 수 없고, 움직이면 잠복이 풀려서 이번엔 그대로 있어요.', en: "Opponent's turn. Burrowed Roaches cannot shoot, and moving would end Burrowed, so they stay.", ref: '11:BURROWED' }
    if (ui.mode === 'shoot')
      return sel && isMarauder(sel)
        ? { stage: 2, ko: '', en: '', do: { ko: '오른쪽 위 바퀴를 누르세요.', en: 'Tap the top-right Roaches.' }, ref: '11:HIDDEN' }
        : { stage: 1, ko: '', en: '', do: { ko: '마커 위 바퀴를 누르세요.', en: 'Tap the Roaches on the marker.' }, ref: '8.7.3' }
    if (sel && isMarauder(sel) && far && !within4(sel, far) && !canShoot(g, sel))
      return { stage: 2, ko: '불곰이 4″ 밖이라 은신한 바퀴를 못 노려요.', en: 'The Marauders are beyond 4″, so they cannot target the HIDDEN Roaches.', do: { ko: "'위치 사수'를 누르세요.", en: 'Press Hold.' }, ref: '11:HIDDEN' }
    if (sel && canShoot(g, sel)) return { stage: isMarauder(sel) ? 2 : 1, ko: '', en: '', do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' }, ref: '8.7.3' }
    if (!eligibleUnits(g, ME).length) return { stage: 2, ko: '', en: '', do: { ko: "'패스'를 누르세요.", en: 'Press Pass.' }, ref: '8.6.2' }
    const marineLeft = eligibleUnits(g, ME).some(isMarine)
    return marineLeft ? { stage: 1, ko: '해병은 마커 위 바퀴를, 불곰은 오른쪽 위 바퀴를 쏴요.', en: 'Marines shoot the marker Roaches, Marauders the top-right ones.', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.7.3' }
      : { stage: 2, ko: '이제 불곰이 오른쪽 위 바퀴를 쏠 차례예요.', en: 'Now the Marauders shoot the top-right Roaches.', do: { ko: '불곰을 고르세요.', en: 'Pick the Marauders.' }, ref: '11:HIDDEN' }
  }
  return { stage: 3, ko: '', en: '' }
}

export const STEALTH_LESSON: Lesson = {
  id: 'stealth',
  no: 0,
  part: 4,
  phaseNotes: true,
  title: { ko: '은신과 잠복', en: 'Hidden and Burrowed' },
  summary: {
    ko: '잠복한 바퀴를 탐지로 드러내거나 4″ 안까지 다가가서 쏴 봐요. 잠복·공중 유닛이 마커를 점령하지 못하는 것도 봐요.',
    en: 'Reveal Burrowed Roaches with detection, or close within 4″ to shoot them. See why Burrowed and Flying units cannot hold markers.',
  },
  rounds: 2,
  seed: 55,
  stages,
  goals: [
    { ko: '은신한 유닛은 4″ 안에서만 노릴 수 있고, 맞으면 회피 굴림을 해요.', en: 'HIDDEN units can only be targeted from within 4″ and Evade every attack.' },
    { ko: '잠복하면 은신도 얻고, 마커를 점령하지 못해요.', en: 'Burrowed units are also HIDDEN and cannot Control markers.' },
    { ko: '탐지(스캐너 탐색)로 은신을 벗길 수 있어요.', en: 'Detection (Scanner Sweep) removes HIDDEN.' },
  ],
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 6 },
    { side: 'A', card: card('terran', 'Marauder'), models: 2 },
    { side: 'B', card: card('zerg', 'Roach'), models: 3 },
    { side: 'B', card: card('zerg', 'Roach'), models: 2 },
  ],
  cards: () => {
    const orbital = RACE_DATA.find((r) => r.id === 'terran')!.tacticalCards.find((c) => c.id === 'Orbital Command')!
    return { A: [orbital] }
  },
  abilities: ['Marine:Scanner Sweep'],
  config: {
    board: { w: 24, h: 12 },
    markers: [{ n: 5, x: 6, y: 3.4 }],
    terrain: [],
    mission: { id: frontlines.id, name: frontlines.name, side: frontlines.sides.skirmish },
    players: terranVsZerg(),
  },
  build,
  coach,
  // 잠복한 바퀴는 움직이면 잠복이 풀리므로 상대는 이번 장 내내 패스만 한다
  aiPasses: () => true,
  block: (g, me, sel, act) => {
    if (g.phase === 'movement') {
      if (sel && isMarine(sel)) {
        if (!scanned(g) && (act === 'move' || act === 'run' || act === 'hold')) return { ko: '먼저 스캐너 탐색을 써 봐요', en: 'Use Scanner Sweep first' }
        if (act === 'move' || act === 'run') return { ko: '이번엔 제자리에서 멀리 쏴 봐요', en: 'Stay put and shoot from range' }
      }
      if (sel && isMarauder(sel) && act === 'hold') return { ko: '은신한 바퀴의 4″ 안으로 다가가 봐요', en: 'Close within 4″ of the HIDDEN Roaches' }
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
    { ko: '은신: 4″ 안에서만 원거리 공격·시야가 필요한 능력의 대상이 되고, 모든 공격에 회피 굴림을 하며, 충격에 면역이에요.', en: 'HIDDEN: targeted by ranged attacks and sight abilities only from within 4″; may Evade every attack; immune to IMPACT.', ref: '11:HIDDEN' },
    { ko: '잠복: 은신을 같이 얻고 크기 0, 마커 점령·경합 불가, 전개·이동·이탈·질주·위치 사수·대열 정비만 할 수 있어요. 위치 사수 말고 하나라도 하면 잠복이 풀려요.', en: 'BURROWED: also HIDDEN, Size 0, no marker control; only Deploy/Move/Disengage/Run/Hold/Pile-in, and any of those but Hold ends it.', ref: '11:BURROWED' },
    { ko: '탐지(스캐너 탐색, 탐지 능력): 근처의 적이 은신을 잃어 멀리서도 노릴 수 있어요. 잠복 자체는 그대로라 회피 굴림은 여전해요.', en: 'Detection (Scanner Sweep, Detection): nearby enemies lose HIDDEN and can be targeted from afar. They stay Burrowed, so they still Evade.', ref: '11:HIDDEN' },
    { ko: '공중: 교전·돌격·전투 단계에 끼지 않고, 마커를 점령하거나 경합할 수 없어요. 무기의 대상 특성이 지상이면 공중 유닛을 못 맞혀요.', en: 'FLYING: never Engaged, cannot Charge or be Charged, skips Combat, cannot Control markers. Ground-only weapons cannot hit it.', ref: '11:FLYING' },
  ],
}
