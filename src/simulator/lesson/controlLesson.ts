/**
 * 3장 점령과 승점: 2라운드 공세 단계, 지난 라운드에 저그가 점령한 마커 5를 두고 시작한다.
 * 마커 3″ 안 인구수는 테란 1 : 저그 1 (저글링 7기 = 인구수 1). 저글링을 한 기만 잡아도 6기 → 인구수 0이라
 * 점령이 테란으로 넘어가고, 분대 칸이 내려간 것도 '파괴한 인구수'로 승점이 된다 (8.9.1, 8.9.2).
 * 점령 ≠ 승점: 점령은 마커를 누가 갖는지, 승점은 임무 카드가 정한 대로 따로 받는다.
 */
import { alive, currentSupply, eligibleUnits, resolveMarkers, type Game, type Side, type Unit } from '../../engine'
import { canShoot, card, frontlines, terranVsZerg, type CoachLine, type Lesson, type LessonUi } from './lessons'

const ME: Side = 'A'

const stages = [
  { ko: '인구수', en: 'Supply' },
  { ko: '전투', en: 'Combat' },
  { ko: '점령', en: 'Control' },
]

/** 해병 4기(인구수 1)는 마커 아래쪽 3″ 안, 저글링 7기는 마커 위쪽 3″ 안, 불곰은 오른쪽 뒤. 바퀴는 예비 병력 */
function build(g0: Game): Game {
  const units = g0.units.map((u) => ({ ...u, models: u.models.map((m) => ({ ...m })), onField: u.card.id !== 'Roach' }))
  const put = (u: Unit, spots: [number, number][]) => u.models.forEach((m, i) => Object.assign(m, { x: spots[i][0], y: spots[i][1] }))
  const [marine, marauder, lings] = units
  put(marine, [[11, 8.4], [12.3, 8.4], [11.65, 9.7], [12.95, 9.7]])
  put(marauder, [[17.5, 10], [19.6, 10]])
  put(lings, [[10, 3.6], [11.3, 3.6], [12.6, 3.6], [13.9, 3.6], [10.65, 2.3], [11.95, 2.3], [13.25, 2.3]])
  return { ...g0, units, phase: 'assault', round: 2, turn: ME, firstPlayer: ME, passed: [], roundAsked: 2, markerControl: { 5: 'B' } }
}

const lingsOf = (g: Game) => g.units.find((u) => u.side !== ME && u.card.id === 'Zergling' && u.onField)

function coach(g: Game, ui: LessonUi): CoachLine {
  const lings = lingsOf(g)
  if (g.phase === 'control') {
    const r = resolveMarkers(g).find((x) => x.n === 5)
    const now = r ? ` 지금 마커 5: 테란 ${r.totals.A} : 저그 ${r.totals.B} → ${r.after === 'A' ? '테란' : r.after === 'B' ? '저그' : '아무도 안'} 점령.` : ''
    const nowEn = r ? ` Marker 5 now: Terran ${r.totals.A} : Zerg ${r.totals.B} → ${r.after === 'A' ? 'Terran' : r.after === 'B' ? 'Zerg' : 'nobody'}.` : ''
    return {
      stage: 2,
      ko: `마커 3″ 안 유닛의 인구수를 더해 많은 쪽이 점령해요 (모형 수가 아니라 인구수).${now}`,
      en: `Add up the Current Supply of units within 3″; the higher total Controls it. Supply, not model count. On a tie the controller keeps it.${nowEn}`,
      ref: '8.9.1',
    }
  }
  if (g.phase === 'vp')
    return {
      stage: 3,
      ko: '점령 = 점수가 아니에요. 승점은 임무 카드가 정해요. 이번 임무는 쓰러뜨린 적 인구수 + 점령한 마커 1점 + 이번에 빼앗은 마커 2점이에요.',
      en: 'Control is not VP. VP follow the mission card: Frontlines gives VP for enemy Supply destroyed, plus 1 per Controlled marker from round 2, and 2 more for a marker taken this round.',
      ref: '8.9.2',
    }
  if (ui.pending === 'attack')
    return { stage: g.phase === 'combat' ? 1 : 0, ko: '저글링이 몇 기 남는지 보세요. 7기 → 6기가 되면 인구수가 1 → 0으로 떨어져요.', en: 'Watch how many Zerglings remain: 7 → 6 drops their Supply from 1 to 0.', do: { ko: '아래 버튼을 눌러 다음 단계로 가요.', en: 'Press the button below to go on.' }, ref: '6.1' }
  const myTurn = g.turn === ME && !g.passed.includes(ME)
  if (g.phase === 'combat') {
    const T = { stage: 1, ko: '교전 중인 유닛끼리 근접 공격해요. 끝나면 득점 단계로 넘어가요.', en: 'Engaged units fight; then Scoring starts.', ref: '8.8' }
    if (!myTurn) return T
    if (!eligibleUnits(g, ME).length) return { ...T, do: { ko: "'패스'를 누르세요.", en: 'Press Pass.' } }
    if (ui.mode === 'pilein') return { ...T, do: { ko: '건너뛰거나 모형을 붙이세요.', en: 'Skip, or move models in.' }, ref: '8.8.1' }
    if (ui.mode === 'melee') return { ...T, do: { ko: '저글링을 누르세요.', en: 'Tap the Zerglings.' }, ref: '8.8.1' }
    if (ui.selected) return { ...T, do: { ko: '근접 공격을 고르세요.', en: 'Pick the melee attack.' }, ref: '8.8.1' }
    return { ...T, do: { ko: '붙어 있는 유닛을 고르세요.', en: 'Pick an engaged unit.' } }
  }
  if (!myTurn)
    return { stage: 0, ko: '상대 차례예요. 저글링은 해병에게 돌격해 마커 근처를 지키려 할 거예요.', en: "Opponent's turn. The Zerglings will try to charge and hold the marker.", ref: '8.7.7' }
  if (!eligibleUnits(g, ME).length)
    return { stage: 0, ko: '모든 유닛이 행동했어요. 전투 다음에 득점 단계가 와요.', en: 'Everyone has acted. Combat, then Scoring.', do: { ko: "'패스'를 누르세요.", en: 'Press Pass.' }, ref: '8.6.2' }
  if (ui.mode === 'shoot') return { stage: 0, ko: '', en: '', do: { ko: '마커 위쪽 저글링을 누르세요.', en: 'Tap the Zerglings above the marker.' }, ref: '8.7.3' }
  if (ui.selected)
    return canShoot(g, ui.selected)
      ? { stage: 0, ko: '', en: '', do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' }, ref: '8.7.3' }
      : { stage: 0, ko: '쏠 적이 없어요.', en: 'No target.', do: { ko: "'위치 사수'를 누르세요.", en: 'Press Hold.' }, ref: '8.7.1' }
  if (lings && currentSupply(lings) > 0)
    return {
      stage: 0,
      ko: `마커 5는 지금 저그 것이에요. 마커 근처 인구수가 해병 1 : 저글링 ${currentSupply(lings)}로 같으면 원래 주인이 그대로 가져요. 저글링은 ${lings.models.length}기라 인구수 1인데, 6기 이하로 줄면 0이 돼요.`,
      en: `Marker 5 is Zerg's. Near it, Supply is Marines 1 : Zerglings ${currentSupply(lings)}; a tie keeps the old owner. ${lings.models.length} Zerglings are Supply 1; at 6 or fewer they are 0.`,
      do: { ko: '해병으로 저글링을 쏴서 줄이세요.', en: 'Shoot the Zerglings down with the Marines.' },
      ref: '8.9.1',
    }
  return {
    stage: 0,
    ko: '저글링 인구수가 0이 됐어요. 이제 마커 근처 인구수는 테란이 더 많아요.',
    en: 'The Zerglings are down to Supply 0, so Terran now has more Supply at the marker.',
    do: { ko: '남은 유닛도 활성화하세요.', en: 'Activate your other unit too.' },
    ref: '8.9.1',
  }
}

export const CONTROL_LESSON: Lesson = {
  id: 'control',
  no: 0,
  part: 4,
  phaseNotes: true,
  // 점령이 정해지면 끝 (승점은 다음 장)
  over: (g) => g.phase === 'vp' || g.round > 2,
  title: { ko: '점령', en: 'Control' },
  summary: {
    ko: '마커는 근처 인구수가 많은 쪽이 점령해요. 모형이 줄면 인구수가 어떻게 떨어지는지 봐요.',
    en: 'The side with more Supply near a marker Controls it. See how losing models drops Supply.',
  },
  rounds: 2,
  seed: 33,
  stages,
  goals: [
    { ko: '마커 가까이(3″) 있는 유닛의 인구수를 더해 많은 쪽이 마커를 점령해요.', en: 'Add up the Supply of units near a marker (3″); the higher side Controls it.' },
    { ko: '모형이 줄면 인구수가 떨어질 수 있어요.', en: 'Losing models can drop a unit’s Supply.' },
  ],
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 4 },
    { side: 'A', card: card('terran', 'Marauder'), models: 2 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 7 },
    // 판 밖 예비 병력 (저글링이 다 쓰러져도 '전멸'로 게임이 끝나지 않게)
    { side: 'B', card: card('zerg', 'Roach'), models: 2 },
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
  /** 공세: 사격만 (쏠 수 있으면) */
  block: (g, me, sel, act) => {
    if (g.phase !== 'assault') return null
    if (act === 'pass') return eligibleUnits(g, me).length ? { ko: '먼저 남은 유닛을 활성화해 봐요', en: 'Activate your remaining units first' } : null
    if (sel && act !== 'shoot' && canShoot(g, sel)) return { ko: '지금은 사격해 봐요', en: 'Shoot this time' }
    return null
  },
  recap: [
    { ko: '마커 3″ 안 유닛의 현재 인구수를 더해 많은 쪽이 점령해요. 같으면 원래 점령한 쪽이 그대로예요.', en: 'Within 3″, the higher total Current Supply Controls the marker; a tie keeps the old controller.', ref: '8.9.1' },
    { ko: '현재 인구수는 남은 모형 수가 속한 분대 칸으로 정해요. 저글링 7기는 1, 6기는 0이에요.', en: 'Current Supply comes from the squad tier of the models left: 7 Zerglings are 1, 6 are 0.', ref: '6.1' },
    { ko: '점령했다고 바로 승점이 되진 않아요. 승점은 다음 장에서 봐요.', en: 'Control is not VP; VP come next chapter.', ref: '8.9.2' },
  ],
}

/** 시험용: 처음 상태에서 마커 5 */
export const controlStart = (g: Game) => resolveMarkers(g).find((x) => x.n === 5)
export const zerglingsAlive = (g: Game) => {
  const l = lingsOf(g)
  return l && alive(l) ? l.models.length : 0
}

/* ───────── 승점: 2라운드 득점 단계부터. 저글링이 7기 → 5기 (인구수 1 → 0), 마커 5는 테란이 빼앗는다 ───────── */

export const VP_LESSON: Lesson = {
  id: 'vp',
  no: 0,
  part: 4,
  title: { ko: '승점', en: 'Victory points' },
  summary: { ko: '라운드가 끝나면 임무 카드대로 승점을 받아요. 점령과 승점은 달라요.', en: 'At round end you score VP by the mission card. Control is not VP.' },
  goals: [
    { ko: '승점은 임무 카드가 정해요.', en: 'The mission card decides VP.' },
    { ko: '이번 임무(최전선): 쓰러뜨린 적 인구수 + 점령한 마커 + 빼앗은 마커.', en: 'This mission (Frontlines): enemy Supply destroyed + markers held + markers taken.' },
  ],
  rounds: 2,
  seed: 112,
  stages: [
    { ko: '점령 결과', en: 'Control result' },
    { ko: '승점', en: 'VP' },
  ],
  units: CONTROL_LESSON.units,
  config: CONTROL_LESSON.config,
  build: (g0) => {
    const g = build(g0)
    // 이번 라운드에 저글링 두 기를 잃었다 (라운드 시작 때 인구수 1 → 지금 0)
    return { ...g, phase: 'control', units: g.units.map((u) => (u.card.id === 'Zergling' ? { ...u, models: u.models.slice(2), activated: true } : { ...u, activated: true })) }
  },
  coach: (g) => {
    if (g.phase === 'control') {
      const r = resolveMarkers(g).find((x) => x.n === 5)
      return {
        stage: 0,
        ko: `라운드 끝, 먼저 점령을 정해요. 마커 5 근처 인구수 테란 ${r?.totals.A ?? 0} : 저그 ${r?.totals.B ?? 0}. 저그 것이던 마커를 테란이 빼앗아요.`,
        en: `Round end: Control first. Near marker 5, Supply is Terran ${r?.totals.A ?? 0} : Zerg ${r?.totals.B ?? 0}, so Terran takes Zerg's marker.`,
        do: { ko: '아래 버튼을 누르세요.', en: 'Press the button below.' },
        ref: '8.9.1',
      }
    }
    return {
      stage: 1,
      ko: '점령 = 점수가 아니에요. 승점은 임무 카드에 적힌 대로 줄마다 따로 받아요: 쓰러뜨린 적 인구수(저글링 7기 → 5기로 인구수 1 → 0), 점령 중인 마커 1점, 이번 라운드에 빼앗은 마커 2점.',
      en: 'Control is not VP. VP come line by line from the mission card: enemy Supply destroyed (7 → 5 Zerglings, Supply 1 → 0), 1 per marker held, 2 per marker taken this round.',
      do: { ko: '아래 버튼으로 한 줄씩 보세요.', en: 'Step through with the button below.' },
      ref: '8.9.2',
    }
  },
  block: () => null,
  recap: [
    { ko: '승점은 임무 카드가 정해요. 같은 마커라도 임무마다 점수가 달라요.', en: 'The mission card sets VP; markers are worth different amounts per mission.', ref: '8.9.2' },
    { ko: '분대 칸이 내려가 인구수가 준 것도 쓰러뜨린 적 인구수로 쳐요.', en: 'A dropped squad tier counts as enemy Supply destroyed.', ref: '8.9.2' },
    { ko: '승점이 적은 쪽이 다음 라운드 선공 마커를 가져가요.', en: 'The side with fewer VP takes the First Player Marker next round.', ref: '8.9.6' },
  ],
}
