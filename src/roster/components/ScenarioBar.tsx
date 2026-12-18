import { useState } from 'react'
import type { RaceData, Roster } from '../../types'
import {
  COLOR_LABEL,
  findBattlefieldCard,
  findMissionCard,
  scaleForMineralCap,
  type PlayerColor,
} from '../../data/scenario'
import { useLocalize, useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import { Modal } from '../../components/Modal'
import { ScenarioDraftModal } from './ScenarioDraftModal'
import { ScenarioPickList } from './ScenarioCardsSection'
import { BattlefieldCardView, MissionCardView } from './ScenarioViews'
import { BattlefieldIcon, MissionIcon } from './scenarioIcons'

type Opened = 'menu' | 'draft' | 'quick' | 'info' | null

/**
 * 임무·전장을 드래프트 없이 바로 고르는 창. 상대가 이 앱을 쓰지 않거나 이미 테이블에서 정했을 때 결과만 적어 둔다.
 */
function QuickPickModal({ roster, onClose }: { roster: Roster; onClose: () => void }) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()
  const scale = scaleForMineralCap(roster.mineralCap)
  const [missions, setMissions] = useState<string[]>(roster.scenario ? [roster.scenario.missionId] : [])
  const [battlefields, setBattlefields] = useState<string[]>(roster.scenario ? [roster.scenario.battlefieldId] : [])
  const [color, setColor] = useState<PlayerColor>(roster.scenario?.color ?? 'red')
  const ok = missions.length === 1 && battlefields.length === 1
  return (
    <Modal
      title={t('임무·전장 바로 고르기', 'Choose Mission & Deployment')}
      onClose={onClose}
      className="modal-panel-narrow"
      footer={
        <div className="scenario-draft-footer">
          <button
            type="button"
            className="btn scenario-draft-next"
            disabled={!ok}
            onClick={() => {
              store.setGameScenario(roster.id, { missionId: missions[0], battlefieldId: battlefields[0], color })
              onClose()
            }}
          >
            {t('확인', 'Done')}
          </button>
        </div>
      }
    >
      <div className="scenario-draft-field">
        <span className="scenario-draft-field-label">{t('내 색상', 'Your colour')}</span>
        <div className="scenario-seg">
          {(['red', 'blue'] as const).map((c) => (
            <button
              key={c}
              type="button"
              className={`scenario-seg-btn scenario-seg-btn-${c} ${color === c ? 'scenario-seg-btn-on' : ''}`}
              aria-pressed={color === c}
              onClick={() => setColor(c)}
            >
              {localize(COLOR_LABEL[c])}
            </button>
          ))}
        </div>
      </div>
      <div className="scenario-draft-manual-label">{t('임무 카드', 'Mission Card')}</div>
      <ScenarioPickList kind="mission" scale={scale} selected={missions} max={1} onChange={setMissions} />
      <div className="scenario-draft-manual-label">{t('전장 카드', 'Deployment Card')}</div>
      <ScenarioPickList kind="battlefield" scale={scale} selected={battlefields} max={1} onChange={setBattlefields} />
    </Modal>
  )
}

/**
 * 플레이 모드 헤더 아래 한 줄. 쓰지 않아도 되는 기능이라, 정하기 전에는 작은 버튼만 보인다.
 * 정해졌으면 색상·임무·전장 요약을 보여주고(누르면 카드 내용), 아니면 드래프트 또는 바로 고르기를 고르는 창을 연다.
 */
export function ScenarioBar({ races, roster }: { races: RaceData[]; roster: Roster }) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()
  const [opened, setOpened] = useState<Opened>(null)
  const close = () => setOpened(null)
  const scale = scaleForMineralCap(roster.mineralCap)
  const scenario = roster.scenario
  const mission = scenario ? findMissionCard(scenario.missionId) : undefined
  const battlefield = scenario ? findBattlefieldCard(scenario.battlefieldId) : undefined

  return (
    <>
      {scenario && mission && battlefield ? (
        <button type="button" className="scenario-bar" onClick={() => setOpened('info')}>
          <span className={`scenario-bar-color scenario-bar-color-${scenario.color}`}>
            {localize(COLOR_LABEL[scenario.color])}
          </span>
          <span className="scenario-bar-item">
            <span className="scenario-bar-label">{t('임무', 'Mission')}</span>
            <MissionIcon id={mission.id} size={16} />
            <span className="scenario-bar-value">{localize(mission.name)}</span>
          </span>
          <span className="scenario-bar-item">
            <span className="scenario-bar-label">{t('전장', 'Deployment')}</span>
            <BattlefieldIcon id={battlefield.id} scale={scale} size={16} />
            <span className="scenario-bar-value">{localize(battlefield.sides[scale].name)}</span>
          </span>
        </button>
      ) : (
        <button type="button" className="btn scenario-bar-empty" onClick={() => setOpened('menu')}>
          {t('+ 임무·전장', '+ Mission & Deployment')}
        </button>
      )}

      {opened === 'menu' && (
        <Modal title={t('임무·전장 정하기', 'Mission & Deployment')} onClose={close} className="modal-panel-narrow">
          <div className="scenario-menu">
            <button type="button" className="scenario-menu-item" onClick={() => setOpened('draft')}>
              <span className="scenario-menu-title">{t('드래프트로 정하기', 'Run the draft')}</span>
              <span className="scenario-menu-sub">
                {t(
                  '양쪽이 가져온 임무 2장·전장 2장으로 룰북 9.2 순서대로 정합니다.',
                  "Use both players' 2 Mission and 2 Deployment Cards, following rulebook 9.2.",
                )}
              </span>
            </button>
            <button type="button" className="scenario-menu-item" onClick={() => setOpened('quick')}>
              <span className="scenario-menu-title">{t('바로 고르기', 'Just pick them')}</span>
              <span className="scenario-menu-sub">
                {t(
                  '테이블에서 이미 정했다면 결과만 골라 둡니다.',
                  'If you already decided at the table, just record the result.',
                )}
              </span>
            </button>
          </div>
        </Modal>
      )}

      {opened === 'info' && scenario && mission && battlefield && (
        <Modal
          title={t('이번 게임의 임무·전장', "This game's Mission & Deployment")}
          onClose={close}
          className="modal-panel-narrow"
          footer={
            <div className="scenario-draft-footer">
              <button
                type="button"
                className="btn scenario-redo-btn"
                onClick={() => {
                  store.setGameScenario(roster.id, null)
                  close()
                }}
              >
                {t('지우기', 'Clear')}
              </button>
              <button type="button" className="btn scenario-redo-btn" onClick={() => setOpened('menu')}>
                {t('다시 정하기', 'Change')}
              </button>
            </div>
          }
        >
          <MissionCardView card={mission} scale={scale} />
          <BattlefieldCardView card={battlefield} scale={scale} myColor={scenario.color} />
        </Modal>
      )}
      {opened === 'draft' && <ScenarioDraftModal races={races} roster={roster} onClose={close} />}
      {opened === 'quick' && <QuickPickModal roster={roster} onClose={close} />}
    </>
  )
}
