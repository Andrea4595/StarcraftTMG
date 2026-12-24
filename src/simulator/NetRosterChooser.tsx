/** 친구와 대전: 내 로스터 고르기 (내 로스터 또는 공유받은 로스터). 참가 화면과 준비 화면이 같이 쓴다 */
import { useMemo, useState, type CSSProperties } from 'react'
import { useT } from '../LangContext'
import type { Roster } from '../types'
import { RosterPickList } from '../roster/components/RosterListModal'
import { listedRosters, sharedRosters } from '../roster/opponent'
import { RACE_THEME_COLORS } from '../roster/raceThemeColor'
import { Modal } from '../components/Modal'
import { RACE_DATA } from './races'
import { savedRosters } from './rosterImport'

export function useSavedRosters() {
  return useMemo(() => listedRosters(savedRosters()), [])
}

function useSharedRosters() {
  return useMemo(() => sharedRosters(savedRosters()), [])
}

export function NetRosterChooser({ picked, onPick, disabled = false }: { picked: Roster | null; onPick: (r: Roster) => void; disabled?: boolean }) {
  const t = useT()
  const saved = useSavedRosters()
  const [picking, setPicking] = useState(false)
  const shared = useSharedRosters()
  return (
    <>
      <div className="sim-roster-row">
        <button
          type="button"
          className="roster-current-btn sim-roster-pick"
          style={picked?.raceId ? ({ '--roster-tab-color': RACE_THEME_COLORS[picked.raceId] } as CSSProperties) : undefined}
          onClick={() => setPicking(true)}
          aria-haspopup="dialog"
          disabled={disabled || !(saved.length + shared.length)}
        >
          <span className="roster-current-dot" aria-hidden="true" />
          <span className="roster-current-name">{picked?.name ?? t('로스터 고르기', 'Pick a roster')}</span>
          <span className="roster-current-count">{saved.length}</span>
          <span className="roster-current-caret" aria-hidden="true">▾</span>
        </button>
      </div>
      {picking && (
        <Modal title={t('내 로스터', 'My roster')} onClose={() => setPicking(false)} className="modal-panel-narrow">
          <RosterPickList
            races={RACE_DATA}
            rosters={saved}
            shared={{ rosters: shared }}
            activeId={picked?.id}
            onSelect={(id) => {
              const r = [...saved, ...shared].find((x) => x.id === id)
              if (r) onPick(r)
              setPicking(false)
            }}
          />
        </Modal>
      )}
    </>
  )
}
