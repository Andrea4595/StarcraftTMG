import { useState } from 'react'
import { Save, Swords } from 'lucide-react'
import type { RaceData, Roster } from '../../types'
import { raceNameLabel } from '../../components/card/gameTerms'
import { useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import { listedRosters } from '../opponent'
import { Modal } from '../../components/Modal'
import { RosterPickList } from './OpponentBar'

/**
 * 공유 링크를 열었을 때 받은 로스터를 어떻게 쓸지 고르는 창.
 * - 로스터로 저장: 예전처럼 내 로스터 목록에 추가한다
 * - 게임 모드에서 상대로 지정: 내 로스터를 고르면 받은 로스터를 그 상대로 두고(로스터 목록에는 안 보인다) 플레이 화면을 연다
 */
export function SharedRosterImportModal({
  races,
  shared,
  onSave,
  onSetOpponent,
  onClose,
}: {
  races: RaceData[]
  shared: Roster
  onSave: () => void
  /** 고른 내 로스터 id. 상대 지정과 플레이 화면 열기는 부르는 쪽이 한다 */
  onSetOpponent: (myRosterId: string) => void
  onClose: () => void
}) {
  const store = useRosterStore()
  const t = useT()
  const [pickMine, setPickMine] = useState(false)
  const sharedRace = races.find((r) => r.id === shared.raceId)
  const mine = listedRosters(store.rosters).flatMap((r) => {
    const rRace = races.find((x) => x.id === r.raceId)
    return rRace ? [{ roster: r, race: rRace }] : []
  })
  const raceLabel = sharedRace ? ` (${t(raceNameLabel(sharedRace.name, 'ko'), sharedRace.name)})` : ''

  return (
    <Modal title={t('공유받은 로스터', 'Shared Roster')} onClose={onClose} className="modal-panel-narrow">
      <div className="shared-import-name">
        {t(`'${shared.name}'${raceLabel} 로스터를 받았습니다.`, `You received the roster '${shared.name}'${raceLabel}.`)}
      </div>
      {!pickMine ? (
        <div className="shared-import-choices">
          <button type="button" className="shared-import-choice" onClick={onSave}>
            <Save className="shared-import-choice-icon" size={34} aria-hidden />
            <span className="shared-import-choice-title">{t('로스터로 저장', 'Save as roster')}</span>
            <span className="shared-import-choice-desc">
              {t('내 로스터 목록에 추가', 'Add to your roster list')}
            </span>
          </button>
          <button
            type="button"
            className="shared-import-choice"
            disabled={mine.length === 0}
            onClick={() => setPickMine(true)}
          >
            <Swords className="shared-import-choice-icon" size={34} aria-hidden />
            <span className="shared-import-choice-title">
              {t('게임 모드에서', 'Set as opponent')}
              <br />
              {t('상대로 지정', 'in game mode')}
            </span>
            <span className="shared-import-choice-desc">
              {mine.length === 0
                ? t('종족을 고른 내 로스터가 먼저 필요해요', 'Needs a roster with a race first')
                : t('내 로스터를 골라 바로 대전 (목록에는 추가 안 함)', "Pick your roster and play (not added to your list)")}
            </span>
          </button>
        </div>
      ) : (
        <div className="shared-import-battle">
          <div className="scenario-draft-instruction">{t('대전할 내 로스터', 'Your roster')}</div>
          <div className="scenario-draft-sub">
            {t(
              '상대가 고른 임무·전장 카드는 게임 준비 드래프트에 자동으로 불러옵니다.',
              "Their mission and deployment cards are loaded into the game setup draft.",
            )}
          </div>
          <RosterPickList items={mine} onPick={onSetOpponent} />
          <button type="button" className="btn shared-import-back" onClick={() => setPickMine(false)}>
            {t('← 뒤로', '← Back')}
          </button>
        </div>
      )}
    </Modal>
  )
}
