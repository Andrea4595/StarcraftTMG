import type { RaceData, Roster } from '../../types'
import { raceNameLabel } from '../../components/card/gameTerms'
import { useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import { Modal } from './Modal'
import { RosterPickList } from './OpponentBar'

/**
 * 공유 링크로 로스터를 추가한 뒤 띄우는 창. 상대가 보낸 링크면 여기서 내 로스터를 골라 바로 대전(플레이 화면)을 시작한다:
 * 고른 내 로스터의 상대로 받은 로스터를 정하고 플레이 화면을 연다. 그냥 로스터만 받으려면 닫으면 된다.
 */
export function SharedRosterImportModal({
  races,
  imported,
  onStartGame,
  onClose,
}: {
  races: RaceData[]
  imported: { id: string; name: string; raceId: string | null }
  /** 고른 내 로스터 id. 상대 지정과 플레이 화면 열기는 부르는 쪽이 한다 */
  onStartGame: (myRosterId: string) => void
  onClose: () => void
}) {
  const store = useRosterStore()
  const t = useT()
  const importedRace = races.find((r) => r.id === imported.raceId)
  const mine = store.rosters.flatMap((r) => {
    const rRace = races.find((x) => x.id === r.raceId)
    return r.id !== imported.id && rRace ? [{ roster: r as Roster, race: rRace }] : []
  })
  const raceLabel = importedRace ? ` (${t(raceNameLabel(importedRace.name, 'ko'), importedRace.name)})` : ''

  return (
    <Modal
      title={t('공유받은 로스터', 'Shared Roster')}
      onClose={onClose}
      className="modal-panel-narrow"
      footer={
        <div className="scenario-draft-footer">
          <button type="button" className="btn shared-import-only" onClick={onClose}>
            {t('로스터만 추가하기', 'Just add the roster')}
          </button>
        </div>
      }
    >
      <div className="roster-export-status">
        {t(`'${imported.name}'${raceLabel} 로스터를 추가했습니다.`, `Added the shared roster '${imported.name}'${raceLabel}.`)}
      </div>
      <div className="shared-import-battle">
        <div className="scenario-draft-instruction">{t('이 로스터와 대전하기', 'Play against this roster')}</div>
        <div className="scenario-draft-sub">
          {t(
            '내 로스터를 고르면 받은 로스터를 상대로 정하고 바로 플레이 화면을 엽니다. 상대가 고른 임무·전장 카드는 게임 준비 드래프트에 자동으로 불러옵니다.',
            "Pick your roster to set this one as your opponent and open the play screen. Their mission and deployment cards are loaded into the game setup draft.",
          )}
        </div>
        {mine.length === 0 ? (
          <div className="game-ref-empty">
            {t(
              '대전할 내 로스터가 없습니다. 로스터를 만들고 종족을 고른 뒤 플레이 화면의 "+ 상대"로 정할 수 있어요.',
              'You have no roster to play with. Create one, choose its race, then set the opponent with "+ Opponent" on the play screen.',
            )}
          </div>
        ) : (
          <RosterPickList items={mine} onPick={onStartGame} />
        )}
      </div>
    </Modal>
  )
}
