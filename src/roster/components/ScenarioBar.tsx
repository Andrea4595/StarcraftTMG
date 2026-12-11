import { useState } from 'react'
import type { RaceData, Roster } from '../../types'
import { COLOR_LABEL, findBattlefieldCard, findMissionCard, scaleForMineralCap } from '../../data/scenario'
import { useLocalize, useT } from '../../LangContext'
import { Modal } from './Modal'
import { ScenarioDraftModal } from './ScenarioDraftModal'
import { BattlefieldCardView, MissionCardView } from './ScenarioViews'
import { BattlefieldIcon, MissionIcon } from './scenarioIcons'

/**
 * 플레이 모드 헤더 아래 한 줄. 이번 게임의 임무·전장이 정해졌으면 요약을 보여주고(누르면 카드 내용),
 * 아니면 '게임 준비'(임무 선택 및 드래프트)를 여는 버튼이 된다.
 */
export function ScenarioBar({ races, roster }: { races: RaceData[]; roster: Roster }) {
  const localize = useLocalize()
  const t = useT()
  const [draftOpen, setDraftOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const scale = scaleForMineralCap(roster.mineralCap)
  const scenario = roster.scenario
  const mission = scenario ? findMissionCard(scenario.missionId) : undefined
  const battlefield = scenario ? findBattlefieldCard(scenario.battlefieldId) : undefined

  return (
    <>
      {scenario && mission && battlefield ? (
        <button type="button" className="scenario-bar" onClick={() => setInfoOpen(true)}>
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
        <button type="button" className="scenario-bar scenario-bar-empty" onClick={() => setDraftOpen(true)}>
          {t('게임 준비: 임무·전장 정하기', 'Game setup: choose Mission & Deployment')}
        </button>
      )}

      {infoOpen && scenario && mission && battlefield && (
        <Modal
          title={t('이번 게임의 임무·전장', "This game's Mission & Deployment")}
          onClose={() => setInfoOpen(false)}
          className="modal-panel-narrow"
          footer={
            <button
              type="button"
              className="btn scenario-redo-btn"
              onClick={() => {
                setInfoOpen(false)
                setDraftOpen(true)
              }}
            >
              {t('다시 정하기', 'Redo the draft')}
            </button>
          }
        >
          <MissionCardView card={mission} scale={scale} />
          <BattlefieldCardView card={battlefield} scale={scale} myColor={scenario.color} />
        </Modal>
      )}
      {draftOpen && <ScenarioDraftModal races={races} roster={roster} onClose={() => setDraftOpen(false)} />}
    </>
  )
}
