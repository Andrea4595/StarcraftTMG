import { useState, type CSSProperties } from 'react'
import type { RaceData, Roster } from '../../types'
import { RACE_THEME_COLORS } from '../raceThemeColor'
import { raceNameLabel } from '../../components/card/gameTerms'
import { useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import { Modal } from './Modal'
import { useOpponent } from '../opponent'
import { OpponentAlertsButton } from './OpponentAlerts'
import '../opponent.css'

/** 로스터 목록 한 줄 (종족 색 띠 + 이름 + 종족). 상대 고르기, 공유 링크로 받은 뒤 내 로스터 고르기에 쓴다 */
export function RosterPickList({
  items,
  activeId,
  onPick,
}: {
  items: { roster: Roster; race: RaceData }[]
  activeId?: string | null
  onPick: (rosterId: string) => void
}) {
  const t = useT()
  return (
    <ul className="game-ref-list">
      {items.map((c) => (
        <li key={c.roster.id}>
          <button
            type="button"
            className={`game-ref-item game-ref-duo-option ${c.roster.id === activeId ? 'game-ref-duo-option-active' : ''}`}
            style={{ '--pane-color': RACE_THEME_COLORS[c.race.id] } as CSSProperties}
            onClick={() => onPick(c.roster.id)}
          >
            <span className="game-ref-item-name">{c.roster.name}</span>
            <span className="game-ref-header-race">{t(raceNameLabel(c.race.name, 'ko'), c.race.name)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** 상대 로스터를 고르는 창. 공유 링크를 받지 않았어도 이미 있는 로스터 중에서 상대를 정할 수 있다 */
export function OpponentPickerModal({
  races,
  roster,
  onClose,
}: {
  races: RaceData[]
  roster: Roster
  onClose: () => void
}) {
  const store = useRosterStore()
  const t = useT()
  const candidates = store.rosters.flatMap((r) => {
    const rRace = races.find((x) => x.id === r.raceId)
    // 다른 로스터의 상대 전용 로스터는 고를 수 없다
    const pickable = !r.opponentOnly || r.id === roster.opponentRosterId
    return r.id !== roster.id && pickable && rRace ? [{ roster: r, race: rRace }] : []
  })
  return (
    <Modal title={t('상대 로스터 고르기', 'Choose opponent roster')} onClose={onClose} className="modal-panel-narrow">
      <p className="opponent-picker-desc">
        {t(
          '상대가 보낸 로스터 공유 링크를 열면 그 로스터가 추가됩니다. 여기서 이미 있는 로스터를 상대로 정할 수도 있어요.',
          "Opening the roster link your opponent shared adds their roster. You can also pick an existing roster here.",
        )}
      </p>
      {candidates.length === 0 ? (
        <div className="game-ref-empty">{t('상대로 정할 다른 로스터가 없습니다.', 'There is no other roster to choose.')}</div>
      ) : (
        <RosterPickList
          items={candidates}
          activeId={roster.opponentRosterId}
          onPick={(id) => {
            store.setOpponent(roster.id, id)
            onClose()
          }}
        />
      )}
      {roster.opponentRosterId && (
        <button
          type="button"
          className="btn opponent-picker-clear"
          onClick={() => {
            store.setOpponent(roster.id, null)
            onClose()
          }}
        >
          {t('상대 지우기', 'Clear opponent')}
        </button>
      )}
    </Modal>
  )
}

/**
 * 플레이 모드 헤더 아래, 임무·전장 줄 옆의 상대 표시. 상대를 정했으면 'VS 상대 이름'을 누르면 상대 로스터를 보고,
 * 안 정했으면 작은 '+ 상대' 버튼으로 고른다.
 */
export function OpponentBar({
  races,
  roster,
  onShowOpponent,
}: {
  races: RaceData[]
  roster: Roster
  onShowOpponent: () => void
}) {
  const t = useT()
  const opponent = useOpponent(races, roster)
  const [pickerOpen, setPickerOpen] = useState(false)
  return (
    <>
      {opponent ? (
        <button
          type="button"
          className="opponent-chip"
          style={{ '--pane-color': RACE_THEME_COLORS[opponent.race.id] } as CSSProperties}
          onClick={onShowOpponent}
          title={t('상대 로스터 보기', 'Show opponent roster')}
        >
          <span className="opponent-chip-vs">VS</span>
          <span className="opponent-chip-name">{opponent.roster.name}</span>
        </button>
      ) : (
        <button type="button" className="btn scenario-bar-empty" onClick={() => setPickerOpen(true)}>
          {t('+ 상대', '+ Opponent')}
        </button>
      )}
      {opponent && <OpponentAlertsButton race={opponent.race} roster={opponent.roster} />}
      {pickerOpen && <OpponentPickerModal races={races} roster={roster} onClose={() => setPickerOpen(false)} />}
    </>
  )
}

/** 상대 로스터를 보는 동안 헤더 아래 줄: 누구의 상대인지와 내 로스터로 돌아가는 버튼 */
export function OpponentViewBar({
  races,
  me,
  onBack,
}: {
  races: RaceData[]
  me: Roster
  onBack: () => void
}) {
  const t = useT()
  const opponent = useOpponent(races, me)
  const [pickerOpen, setPickerOpen] = useState(false)
  return (
    <div className="opponent-view-bar">
      <span className="opponent-view-label">{t('상대 로스터', 'Opponent roster')}</span>
      {opponent && <OpponentAlertsButton race={opponent.race} roster={opponent.roster} />}
      <button type="button" className="btn opponent-view-change" onClick={() => setPickerOpen(true)}>
        {t('바꾸기', 'Change')}
      </button>
      <button type="button" className="btn opponent-view-back" onClick={onBack}>
        {t(`← 내 로스터`, `← My roster`)}
      </button>
      {pickerOpen && <OpponentPickerModal races={races} roster={me} onClose={() => setPickerOpen(false)} />}
    </div>
  )
}
