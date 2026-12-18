import { useMemo, useState } from 'react'
import type { RaceData, Roster } from '../../types'
import { SquareStack, Users } from 'lucide-react'
import { useLang, useLocalize, useT } from '../../LangContext'
import { RuleRefButton } from '../../components/RuleRefButton'
import { Modal } from '../../components/Modal'
import { MissionIcon } from './scenarioIcons'
import { roundTimingEffects, type RoundTiming, type RoundTimingEffect } from '../roundTimingEffects'
import '../roundGuide.css'

/** 안내 한 줄: 제목, 설명, 근거가 되는 기본 규칙서 항목 번호 */
interface GuideItem {
  title: [ko: string, en: string]
  text: [ko: string, en: string]
  refs: string[]
  /** 라운드 시작·종료 시(또는 단계 종료 시) 처리 항목이면, 이번 게임에서 그 시점에 처리할 것을 모아 아래에 붙인다 */
  timing?: RoundTiming
}

interface GuidePhase {
  tab: [ko: string, en: string]
  title: [ko: string, en: string]
  ref: string
  items: GuideItem[]
}

/**
 * 라운드의 네 단계마다 확인할 것 (기본 규칙서 8장 게임 순서). 정보만 보여 주고 게임 상태는 건드리지 않는다.
 * 용어는 한국어 규칙서를 따른다.
 */
const PHASES: GuidePhase[] = [
  {
    tab: ['이동', 'Move'],
    title: ['1단계: 이동 단계', 'Phase 1: Movement Phase'],
    ref: '8.4',
    items: [
      {
        title: ['라운드 시작 시 효과', 'Start of the Round effects'],
        text: [
          '“라운드 시작 시” 능력을 모두 처리합니다. 양쪽 다 있으면 선 플레이어가 먼저 처리합니다.',
          'Resolve all “Start of the Round” abilities. If both players have some, the first player resolves theirs first.',
        ],
        refs: ['8.4'],
        timing: 'start',
      },
      {
        title: ['잔여 보급품 확인', 'Check Available Supply'],
        text: [
          '보급품 한도에서 전장에 있는 아군 유닛의 현재 인구수 합계를 뺀 값입니다.',
          'Supply Limit minus the current supply of your units on the battlefield.',
        ],
        refs: ['8.3.1', '8.3.2'],
      },
      {
        title: ['교대 활성화', 'Alternating activations'],
        text: [
          '선공 마커를 가진 플레이어가 누가 먼저 활성화할지 정합니다. 이후 번갈아 유닛 하나씩 활성화하고, 활성화한 유닛 옆에 활성화 마커(이동 면)를 놓습니다.',
          'The First Player Marker holder decides who activates first. Then players alternate, one unit at a time, and mark each with an Activation Marker (Movement side).',
        ],
        refs: ['8.2', '8.4.1'],
      },
      {
        title: ['행동', 'Actions'],
        text: [
          '전장의 유닛: 이동, 위치 사수, 이탈(교전 중일 때) 중 하나. 예비 병력의 유닛: 전개.',
          'Units on the battlefield: Move, Hold, or Disengage (if Engaged). Units in Reserves: Deploy.',
        ],
        refs: ['8.5.1', '8.5.2', '8.5.4', '8.5.5'],
      },
      {
        title: ['전개', 'Deploy'],
        text: [
          '현재 인구수가 잔여 보급품 이하여야 합니다. 진입 경계에서 속도만큼 이동하고, 상대 영향권 안이나 대형 붕괴 상태로 끝낼 수 없습니다.',
          'Current supply must not exceed Available Supply. Move in from your Entry Edge; you cannot end within the enemy Zone of Influence or out of Coherency.',
        ],
        refs: ['8.5.5', '8.3.3'],
      },
      {
        title: ['이탈 페널티', 'Disengage penalty'],
        text: [
          '이탈한 유닛은 이번 공세 단계에 원거리 공격과 돌격을 할 수 없습니다. 교전 중이던 적 전체보다 현재 인구수가 크면 무시합니다.',
          'A unit that Disengaged cannot make a Ranged Attack or Charge this Assault Phase, unless its current supply exceeds all Engaged enemies combined.',
        ],
        refs: ['8.5.4'],
      },
      {
        title: ['패스', 'Passing'],
        text: [
          '가장 먼저 패스한 플레이어가 공세 단계의 선공 마커를 가져갑니다. 활성화하지 않은 전장의 유닛에도 활성화 마커(이동 면)를 놓습니다.',
          'The first player to pass takes the First Player Marker for the Assault Phase. Unactivated units on the battlefield also get an Activation Marker (Movement side).',
        ],
        refs: ['8.2.1', '8.4.2'],
      },
      {
        title: ['이동 단계 종료 시 효과', 'End of the Movement Phase effects'],
        text: [
          '두 플레이어가 모두 패스하면 “각 단계 종료 시” 효과를 처리합니다(사이오닉 폭풍: 비살상 피해). 여러 효과가 동시에 발동하면 선공 마커를 가진 플레이어가 먼저 처리합니다.',
          'When both players have passed, resolve “End of each Phase” effects (Psionic Storm: non-lethal damage). If several trigger at once, the First Player Marker holder goes first.',
        ],
        refs: ['8.9.4'],
        timing: 'movementEnd',
      },
    ],
  },
  {
    tab: ['공세', 'Assault'],
    title: ['2단계: 공세 단계', 'Phase 2: Assault Phase'],
    ref: '8.6',
    items: [
      {
        title: ['활성화', 'Activations'],
        text: [
          '활성화 마커(이동 면)가 있는 유닛 하나를 번갈아 활성화하고, 마치면 공세 면으로 뒤집어 놓습니다. 예비 병력의 유닛은 행동할 수 없습니다.',
          'Alternate activating one unit with an Activation Marker (Movement side), then flip it to the Assault side. Units in Reserves cannot act.',
        ],
        refs: ['8.6.1'],
      },
      {
        title: ['행동', 'Actions'],
        text: ['질주, 위치 사수, 원거리 공격, 돌격 중 하나.', 'Run, Hold, Ranged Attack, or Charge.'],
        refs: ['8.7.1', '8.7.2', '8.7.3', '8.7.7'],
      },
      {
        title: ['원거리 공격', 'Ranged Attack'],
        text: [
          '대상: 보이고 사거리 안이며 무기의 대상(지상/공중)과 맞아야 합니다. 교전 중이 아닌 유닛은 교전 중인 유닛을 노릴 수 없습니다. 무기별 묶음마다 명중 → 상성 → 방어 → 회피 순으로 처리합니다.',
          'Target must be visible, in range and match the weapon’s target type. Unengaged units cannot target Engaged units. Resolve each weapon pool: hit → surge → defense → evade.',
        ],
        refs: ['8.7.3', '8.7.4'],
      },
      {
        title: ['돌격', 'Charge'],
        text: [
          '교전 중이 아닌 지상 유닛만, 지상 유닛을 대상으로 합니다. 대상을 모두 선언하고 속도 + D6. 시야는 필요 없고, 실패하면 이동하지 않고 활성화가 끝납니다.',
          'Unengaged Ground units only, against Ground targets. Declare all targets, then Speed + D6. No line of sight needed; on a failure the unit does not move and its activation ends.',
        ],
        refs: ['8.7.7'],
      },
      {
        title: ['패스', 'Passing'],
        text: [
          '가장 먼저 패스한 플레이어가 전투 단계의 선공 마커를 가져갑니다. 활성화하지 않은 유닛에도 활성화 마커를 공세 면으로 놓습니다.',
          'The first player to pass takes the First Player Marker for the Combat Phase. Unactivated units also get an Activation Marker (Assault side).',
        ],
        refs: ['8.6.2'],
      },
      {
        title: ['공세 단계 종료 시 효과', 'End of the Assault Phase effects'],
        text: [
          '두 플레이어가 모두 패스하면 “공세 단계 종료 시” 효과를 처리합니다(추적 미사일, 부식성 담즙, 독성 정수, 좋은 하루 되시길, 사이오닉 폭풍 등). 여러 효과가 동시에 발동하면 라운드 종료 효과와 같은 순서로 처리합니다. 선공 마커를 가진 플레이어가 먼저 처리하고, 자기 효과끼리는 순서를 직접 정하며, 효과 하나를 끝까지 처리한 뒤 다음으로 넘어갑니다.',
          'When both players have passed, resolve “End of the Assault Phase” effects (Seeker Missile, Corrosive Bile, Poisonous Essence, Have a Nice Day, Psionic Storm, etc.). If several trigger at once, use the End of the Round order: the First Player Marker holder goes first, each player orders their own effects, and each is fully resolved before the next.',
        ],
        refs: ['8.9.4'],
        timing: 'assaultEnd',
      },
    ],
  },
  {
    tab: ['전투', 'Combat'],
    title: ['3단계: 전투 단계', 'Phase 3: Combat Phase'],
    ref: '8.8',
    items: [
      {
        title: ['교전 중인 유닛은 반드시 행동', 'Engaged units must fight'],
        text: [
          '교전 중인 유닛만 활성화할 수 있고, 건너뛸 수 없습니다. 공중 유닛은 전투 단계에 참여하지 않습니다.',
          'Only Engaged units activate, and they cannot skip combat. Flying units never take part.',
        ],
        refs: ['8.8'],
      },
      {
        title: ['교대 활성화', 'Alternating activations'],
        text: [
          '선공 마커를 가진 플레이어가 누가 먼저 할지 정하고, 교전 중인 유닛을 하나씩 번갈아 활성화합니다.',
          'The First Player Marker holder decides who goes first; players alternate activating Engaged units.',
        ],
        refs: ['8.8'],
      },
      {
        title: ['대열 정비 (선택)', 'Pile in (optional)'],
        text: [
          '대표 모형을 최대 3인치, 교전 중인 적에게 더 가까워지도록 움직입니다. 새로운 적과 교전하게 할 수는 없습니다.',
          'Move the leading model up to 3", ending closer to the enemy it is Engaged with. It cannot engage a new enemy unit.',
        ],
        refs: ['8.8.1'],
      },
      {
        title: ['공격할 모형', 'Attacking models'],
        text: [
          '전투열(적 모형 1인치 이내)과 지원열(전투열 아군과 베이스 접촉)의 모형이 공격합니다. 시야는 필요 없습니다.',
          'Models in the fighting rank (within 1" of an enemy) and the supporting rank (in base contact with the fighting rank) attack. No line of sight needed.',
        ],
        refs: ['8.8.1'],
      },
      {
        title: ['공격 굴림', 'Attack rolls'],
        text: [
          '전투 단계 무기만 씁니다. 회피 굴림은 능력이나 키워드가 허용할 때만 합니다. 공격을 마치면 활성화 마커를 제거합니다.',
          'Use Combat Phase weapons only. Evade rolls only when an ability or keyword allows it. Remove the Activation Marker after the attack.',
        ],
        refs: ['8.8.1', '8.7.4'],
      },
      {
        title: ['단계 종료', 'End of phase'],
        text: [
          '활성화할 교전 중인 유닛이 남지 않은 플레이어만 패스합니다. 두 플레이어가 모두 패스하면 끝납니다.',
          'A player passes only when no Engaged units remain to activate. The phase ends when both have passed.',
        ],
        refs: ['8.8'],
      },
    ],
  },
  {
    tab: ['득점·정리', 'Scoring'],
    title: ['4단계: 득점 및 정리 단계', 'Phase 4: Scoring & Cleanup Phase'],
    ref: '8.9',
    items: [
      {
        title: ['1. 임무 마커 점령 결정', '1. Mission Marker control'],
        text: [
          '마커에서 3인치 이내, 시야가 있고 같은 고도인 대형 유지 상태 유닛이 경합합니다. 현재 인구수 합계가 큰 쪽이 점령하고, 같으면 점령권이 바뀌지 않습니다. 공중 유닛은 제외합니다.',
          'Units within 3", with line of sight, at the same elevation and in Coherency contest the marker. Higher total current supply controls it; ties change nothing. Flying units never count.',
        ],
        refs: ['8.9.1'],
      },
      {
        title: ['2. 승점 획득', '2. Score Victory Points'],
        text: ['임무 카드의 득점 조건에 따라 양쪽이 동시에 계산합니다.', 'Both players score at once using the mission card.'],
        refs: ['8.9.2'],
      },
      {
        title: ['3. 게임 종료 확인', '3. End of game check'],
        text: [
          '특수 승리 조건 충족, 한쪽의 전장과 예비 병력이 모두 빔(생존한 쪽 승점 +10), 최종 라운드 종료 중 하나면 끝납니다.',
          'The game ends on a special winning condition, when a player has no models on the battlefield and none in Reserves (survivor +10 VP), or after the final round.',
        ],
        refs: ['8.9.3', '8.10'],
      },
      {
        title: ['4. 라운드 종료 효과 처리', '4. End of the Round effects'],
        text: [
          '“라운드 종료” 능력을 모두 처리합니다. 선공 마커를 가진 플레이어가 먼저 처리합니다.',
          'Resolve all “End of the Round” abilities. The First Player Marker holder goes first.',
        ],
        refs: ['8.9.4'],
        timing: 'end',
      },
      {
        title: ['5. 정리 및 갱신', '5. Cleanup & Refresh'],
        text: [
          '토큰과 마커를 제거합니다(잔류, 피해 마커, 임무 마커, 점령 표시는 남김). 소모 상태인 전술 카드와 진영 카드를 모두 준비 상태로 뒤집습니다.',
          'Remove tokens and markers (keep Persistent ones, damage, Mission Markers and control indicators). Flip all exhausted tactical and faction cards back to ready.',
        ],
        refs: ['8.9.5', '10.5.2'],
      },
      {
        title: ['6. 주도권 결정', '6. Determine Initiative'],
        text: [
          '승점이 적은 플레이어가 선공 마커를 가져갑니다. 같으면 굴림 대결로 정합니다. 그다음 라운드의 이동 단계를 시작합니다.',
          'The player with fewer VPs takes the First Player Marker; on a tie, roll off. Then start the next round’s Movement Phase.',
        ],
        refs: ['8.9.6'],
      },
      {
        title: ['최종 라운드', 'Final round'],
        text: [
          '보급품 한도가 무제한입니다. 최종 득점 단계가 시작될 때 예비 병력에 남은 유닛은 파괴된 것으로 간주합니다.',
          'Supply Limit is unlimited. Units still in Reserves when the final scoring starts count as destroyed.',
        ],
        refs: ['8.3.1', '8.10'],
      },
    ],
  },
]

/** 출처 종류마다 색과 아이콘: 플레이 화면과 같은 색(유닛 = 파랑, 전술 카드 = 노랑, 임무 = 보라) */
function SourceIcon({ effect }: { effect: RoundTimingEffect }) {
  if (effect.kind === 'mission' && effect.missionId) return <MissionIcon id={effect.missionId} size={15} />
  const Icon = effect.kind === 'card' ? SquareStack : Users
  return <Icon size={15} strokeWidth={2} aria-hidden />
}

/** 시점 효과 목록: 줄마다 출처(임무·카드·유닛) 색 띠와 이름, 능력 전문(그 시점 문장은 굵게). 상대 주의 포인트 창에서도 쓴다 */
export function TimingEffectList({ effects }: { effects: RoundTimingEffect[] }) {
  const t = useT()
  const localize = useLocalize()
  const { lang } = useLang()
  const kindLabel = { mission: t('임무', 'Mission'), card: t('전술 카드', 'Tactical card'), unit: t('유닛', 'Unit') }
  return (
    <ul className="round-guide-mine-list">
      {effects.map((e) => (
        <li key={e.key} className={`round-guide-mine-item round-guide-mine-${e.kind}`}>
          <div className="round-guide-mine-name">
            <span className="round-guide-mine-icon" title={kindLabel[e.kind]} aria-label={kindLabel[e.kind]}>
              <SourceIcon effect={e} />
            </span>
            <span className="round-guide-mine-source">{localize(e.source)}</span>
            {e.count > 1 && <span className="round-guide-mine-count">×{e.count}</span>}
            {e.ability && <span className="round-guide-mine-ability">{localize(e.ability)}</span>}
          </div>
          <div className="round-guide-mine-text">
            {e.sentences[lang === 'en' ? 'en' : 'ko'].map((s, i) =>
              s.hit ? <strong key={i}>{s.text}</strong> : <span key={i}>{s.text}</span>,
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

/** 라운드 시작·종료 시 항목 아래에 붙는 상자: 이번 게임(임무, 내 카드와 유닛)에서 그때 처리할 것 */
function TimingEffectsBox({ effects }: { effects: RoundTimingEffect[] }) {
  const t = useT()
  return (
    <div className="round-guide-mine">
      <div className="round-guide-mine-title">{t('이번 게임에서 처리할 것', 'In this game')}</div>
      {effects.length === 0 ? (
        <div className="round-guide-mine-empty">{t('해당하는 능력이 없습니다.', 'No matching abilities.')}</div>
      ) : (
        <TimingEffectList effects={effects} />
      )}
    </div>
  )
}

/**
 * 라운드·승점 줄 옆 ? 버튼으로 여는 창. 단계마다 탭을 두고 그 단계에 확인할 것을 적어 둔다.
 * 라운드 시작·종료 시, 이동·공세 단계 종료 시 항목에는 이번 게임의 임무 규칙과 내 카드·유닛 능력 중 그때 처리할 것을 모아 보여 준다
 */
export function RoundGuideModal({ race, roster, onClose }: { race: RaceData; roster: Roster; onClose: () => void }) {
  const t = useT()
  const [index, setIndex] = useState(0)
  const phase = PHASES[index]
  const timingEffects = useMemo(
    () => ({
      start: roundTimingEffects(race, roster, 'start'),
      end: roundTimingEffects(race, roster, 'end'),
      movementEnd: roundTimingEffects(race, roster, 'movementEnd'),
      assaultEnd: roundTimingEffects(race, roster, 'assaultEnd'),
    }),
    [race, roster],
  )

  return (
    <Modal
      title={t('라운드 진행 안내', 'Round guide')}
      onClose={onClose}
      className="modal-panel-narrow"
      subHeader={
        <div className="round-guide-tabs" role="tablist">
          {PHASES.map((p, i) => (
            <button
              type="button"
              role="tab"
              key={p.ref}
              aria-selected={i === index}
              className={`round-guide-tab ${i === index ? 'is-active' : ''}`}
              onClick={() => setIndex(i)}
            >
              <span className="round-guide-tab-num">{i + 1}</span>
              {t(...p.tab)}
            </button>
          ))}
        </div>
      }
    >
      <div className="round-guide-phase-title">
        {t(...phase.title)}
        <RuleRefButton num={phase.ref}>{phase.ref}</RuleRefButton>
      </div>
      <ul className="round-guide-list">
        {phase.items.map((item) => (
          <li key={item.title[0]} className="round-guide-item">
            <div className="round-guide-item-title">{t(...item.title)}</div>
            <div className="round-guide-item-text">{t(...item.text)}</div>
            <div className="round-guide-item-refs">
              {item.refs.map((r) => (
                <RuleRefButton key={r} num={r}>
                  {r}
                </RuleRefButton>
              ))}
            </div>
            {item.timing && <TimingEffectsBox effects={timingEffects[item.timing]} />}
          </li>
        ))}
      </ul>
    </Modal>
  )
}
