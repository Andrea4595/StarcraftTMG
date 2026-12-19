import { Modal } from '../components/Modal'
import { findBattlefieldCard, findMissionCard, type EngagementScale, type PlayerColor } from '../data/scenario'
import { useT } from '../LangContext'
import { BattlefieldCardView, MissionCardView } from '../roster/components/ScenarioViews'

/** 게임을 막 시작했을 때 한 번, 이번 판의 임무 카드와 전장 카드를 크게 나란히 보여 준다 */
export function ScenarioIntroModal({
  missionId,
  battlefieldId,
  scale,
  myColor,
  onClose,
}: {
  missionId?: string
  battlefieldId?: string
  scale: EngagementScale
  myColor?: PlayerColor
  onClose: () => void
}) {
  const t = useT()
  const mission = missionId ? findMissionCard(missionId) : undefined
  const battlefield = battlefieldId ? findBattlefieldCard(battlefieldId) : undefined
  if (!mission && !battlefield) return null
  return (
    <Modal
      title={t('이번 게임의 임무·전장', 'This game: mission & deployment')}
      onClose={onClose}
      className="sim-scenario-intro"
      footer={
        <button type="button" className="btn sim-intro-ok" onClick={onClose}>
          {t('확인', 'OK')}
        </button>
      }
    >
      <div className="sim-scenario-intro-grid">
        {mission && <MissionCardView card={mission} scale={scale} />}
        {battlefield && <BattlefieldCardView card={battlefield} scale={scale} myColor={myColor} />}
      </div>
    </Modal>
  )
}
