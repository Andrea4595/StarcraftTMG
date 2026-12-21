/** 친구와 대전: 내 로스터 고르기 (저장한 로스터 목록 또는 로스터 공유 링크). 참가 화면과 준비 화면이 같이 쓴다 */
import { useMemo, useState, type CSSProperties } from 'react'
import { useT } from '../LangContext'
import type { Side } from '../engine'
import type { Roster } from '../types'
import { RosterPickList } from '../roster/components/RosterListModal'
import { listedRosters } from '../roster/opponent'
import { RACE_THEME_COLORS } from '../roster/raceThemeColor'
import { Modal } from '../components/Modal'
import { RACE_DATA } from './races'
import { importRoster, rosterFromShareText, savedRosters } from './rosterImport'

export function useSavedRosters() {
  return useMemo(() => listedRosters(savedRosters()), [])
}

export function NetRosterChooser({ side, picked, onPick, disabled = false }: { side: Side; picked: Roster | null; onPick: (r: Roster) => void; disabled?: boolean }) {
  const t = useT()
  const saved = useSavedRosters()
  const [picking, setPicking] = useState(false)
  const [linkText, setLinkText] = useState('')
  const [linkError, setLinkError] = useState(false)
  const loadLink = async () => {
    const r = await rosterFromShareText(linkText)
    if (!r || !importRoster(r, side)) return setLinkError(true)
    onPick(r)
    setLinkText('')
    setLinkError(false)
  }
  return (
    <>
      <div className="sim-roster-row">
        <button
          type="button"
          className="roster-current-btn sim-roster-pick"
          style={picked?.raceId ? ({ '--roster-tab-color': RACE_THEME_COLORS[picked.raceId] } as CSSProperties) : undefined}
          onClick={() => setPicking(true)}
          aria-haspopup="dialog"
          disabled={disabled || !saved.length}
        >
          <span className="roster-current-dot" aria-hidden="true" />
          <span className="roster-current-name">{picked?.name ?? t('로스터 고르기', 'Pick a roster')}</span>
          <span className="roster-current-count">{saved.length}</span>
          <span className="roster-current-caret" aria-hidden="true">▾</span>
        </button>
      </div>
      {!disabled && (
        <div className="sim-net-link">
          <input
            type="url"
            value={linkText}
            placeholder={t('또는 로스터 공유 링크 붙여 넣기', 'Or paste a roster share link')}
            onChange={(e) => {
              setLinkText(e.target.value)
              setLinkError(false)
            }}
          />
          <button type="button" className="btn" disabled={!linkText.trim()} onClick={() => void loadLink()}>
            {t('불러오기', 'Load')}
          </button>
        </div>
      )}
      {linkError && <p className="sim-bad">{t('링크를 읽지 못했어요.', 'Could not read that link.')}</p>}
      {picking && (
        <Modal title={t('내 로스터', 'My roster')} onClose={() => setPicking(false)} className="modal-panel-narrow">
          <RosterPickList
            races={RACE_DATA}
            rosters={saved}
            activeId={picked?.id}
            onSelect={(id) => {
              const r = saved.find((x) => x.id === id)
              if (r) onPick(r)
              setPicking(false)
            }}
          />
        </Modal>
      )}
    </>
  )
}
