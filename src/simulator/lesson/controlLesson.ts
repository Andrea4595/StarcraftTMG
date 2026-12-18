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
  { ko: '공세', en: 'Assault' },
  { ko: '전투', en: 'Combat' },
  { ko: '점령', en: 'Control' },
  { ko: '승점', en: 'VP' },
]

/** 해병 4기(인구수 1)는 마커 아래쪽 3″ 안, 저글링 7기는 마커 위쪽 3″ 안, 불곰은 오른쪽 뒤. 바퀴는 예비 병력 */
function build(g0: Game): Game {
  const units = g0.units.map((u) => ({ ...u, models: u.models.map((m) => ({ ...m })), onField: u.card.id !== 'Roach' }))
  const put = (u: Unit, spots: [number, number][]) => u.models.forEach((m, i) => Object.assign(m, { x: spots[i][0], y: spots[i][1] }))
  const [marine, marauder, lings] = units
  put(marine, [[11, 8.4], [12.2, 8.4], [11.6, 9.6], [12.8, 9.6]])
  put(marauder, [[17.5, 10], [19.3, 10]])
  put(lings, [[10, 3.6], [11.2, 3.6], [12.4, 3.6], [13.6, 3.6], [10.6, 2.4], [11.8, 2.4], [13, 2.4]])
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
      ko: `마커 3″ 안 유닛의 '현재 인구수'를 더해 많은 쪽이 점령해요. 모형 수가 아니라 인구수예요. 같으면 원래 점령한 쪽이 그대로 가져요.${now}`,
      en: `Add up the Current Supply of units within 3″; the higher total Controls it. Supply, not model count. On a tie the controller keeps it.${nowEn}`,
      ref: '8.9.1',
    }
  }
  if (g.phase === 'vp')
    return {
      stage: 3,
      ko: '점령했다고 바로 점수가 되는 건 아니에요. 승점은 임무 카드대로 따로 받아요. 최전선은 파괴한 적 인구수만큼, 그리고 2라운드부터 점령 중인 마커마다 1점, 이번 라운드에 빼앗은 마커는 2점을 더 줘요.',
      en: 'Control is not VP. VP follow the mission card: Frontlines gives VP for enemy Supply destroyed, plus 1 per Controlled marker from round 2, and 2 more for a marker taken this round.',
      ref: '8.9.2',
    }
  if (ui.pending === 'attack')
    return { stage: g.phase === 'combat' ? 1 : 0, ko: '주사위가 굴러가요. 저글링이 몇 기 남는지 보세요. 7기 → 6기가 되면 인구수가 1 → 0으로 떨어져요.', en: 'Watch how many Zerglings remain: 7 → 6 drops their Supply from 1 to 0.', ref: '6.1' }
  if (g.phase === 'combat')
    return { stage: 1, ko: '교전 중인 유닛끼리 근접 공격해요. 끝나면 득점 단계로 넘어가요.', en: 'Engaged units fight; then Scoring starts.', ref: '8.8' }
  const myTurn = g.turn === ME && !g.passed.includes(ME)
  if (!myTurn)
    return { stage: 0, ko: '상대 차례예요. 저글링은 해병에게 돌격해 마커 근처를 지키려 할 거예요.', en: "Opponent's turn. The Zerglings will try to charge and hold the marker.", ref: '8.7.7' }
  if (!eligibleUnits(g, ME).length)
    return { stage: 0, ko: '모든 유닛이 행동했어요. 패스하면 전투, 그다음 득점 단계예요.', en: 'Everyone has acted. Pass; Combat and then Scoring follow.', ref: '8.6.2' }
  if (ui.mode === 'shoot') return { stage: 0, ko: '마커 위쪽 저글링을 누르세요.', en: 'Tap the Zerglings above the marker.', ref: '8.7.3' }
  if (ui.selected)
    return canShoot(g, ui.selected)
      ? { stage: 0, ko: "'사격'을 누르세요.", en: 'Press Shoot.', ref: '8.7.3' }
      : { stage: 0, ko: '쏠 적이 없으면 질주로 자리를 옮기거나 위치 사수로 활성화를 끝내요.', en: 'No target: Run to reposition or Hold to end the activation.', ref: '8.7.1' }
  if (lings && currentSupply(lings) > 0)
    return {
      stage: 0,
      ko: `저그가 지난 라운드에 마커 5를 점령했어요. 마커 3″ 안 인구수는 해병 1 : 저글링 ${currentSupply(lings)}로 같아서 이대로면 저그가 계속 가져요. 저글링은 ${lings.models.length}기라 인구수 1인데, 6기 이하가 되면 0이 돼요. 쏴서 줄여 보세요.`,
      en: `Zerg Controlled marker 5 last round. Supply within 3″ is Marines 1 : Zerglings ${currentSupply(lings)}, a tie, so Zerg keeps it. ${lings.models.length} Zerglings are Supply 1; at 6 or fewer they are 0. Shoot them down.`,
      ref: '8.9.1',
    }
  return {
    stage: 0,
    ko: '저글링 인구수가 0이 됐어요. 이제 마커 3″ 안 인구수는 테란이 더 많아요. 남은 유닛도 활성화해 보세요.',
    en: 'The Zerglings are down to Supply 0, so Terran now has more Supply at the marker. Activate your other unit too.',
    ref: '8.9.1',
  }
}

export const CONTROL_LESSON: Lesson = {
  id: 'control',
  no: 3,
  title: { ko: '점령과 승점', en: 'Control and VP' },
  summary: {
    ko: '마커 점령은 인구수로 정하고, 승점은 임무 카드대로 따로 받아요. 모형이 줄면 인구수가 어떻게 떨어지는지도 봐요.',
    en: 'Markers are Controlled by Supply; VP come separately from the mission card. See how losing models drops Supply.',
  },
  rounds: 2,
  seed: 33,
  stages,
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 4 },
    { side: 'A', card: card('terran', 'Marauder'), models: 2 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 7 },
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
    { ko: '분대 칸이 내려간 것도 파괴한 적 인구수로 쳐서 승점이 돼요.', en: 'A dropped squad tier counts as enemy Supply destroyed for VP.', ref: '8.9.2' },
    { ko: '점령은 승점이 아니에요. 마커로 몇 점을 받는지는 임무 카드가 정해요.', en: 'Control is not VP; the mission card says what a marker is worth.', ref: '8.9.2' },
  ],
}

/** 시험용: 처음 상태에서 마커 5 */
export const controlStart = (g: Game) => resolveMarkers(g).find((x) => x.n === 5)
export const zerglingsAlive = (g: Game) => {
  const l = lingsOf(g)
  return l && alive(l) ? l.models.length : 0
}
