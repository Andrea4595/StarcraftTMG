import { useState, type CSSProperties } from 'react'
import type { RaceData, Roster } from '../../types'
import { useRosterStore } from '../RosterContext'
import { listedRosters } from '../opponent'
import { RACE_THEME_COLORS } from '../raceThemeColor'
import { RosterExportButton } from './RosterExportButton'
import { AuthButton } from './AuthButton'
import { GameHistoryButton } from './GameHistory'
import { AppInfoButton } from './AppInfoButton'
import { BetaButton } from './BetaButton'
import { SettingsButton } from './SettingsButton'
import { useT } from '../../LangContext'
import { RosterUndoToast } from './RosterUndoToast'
import { RosterListModal } from './RosterListModal'
import '../rosterManage.css'

export function RosterSwitcher({
  races,
  race,
  roster,
  onOpenReference,
  onPlayVs,
}: {
  races: RaceData[]
  race: RaceData | undefined
  roster: Roster | undefined
  onOpenReference: () => void
  /** 공유받은 로스터를 고른 내 로스터의 상대로 두고 게임 모드를 연다 */
  onPlayVs: (sharedId: string, myRosterId: string) => void
}) {
  const store = useRosterStore()
  const t = useT()
  const [listOpen, setListOpen] = useState(false)
  const themeColor = roster?.raceId ? RACE_THEME_COLORS[roster.raceId] : undefined
  const currentStyle = themeColor ? ({ '--roster-tab-color': themeColor } as CSSProperties) : undefined

  return (
    <div className="roster-switcher">
      <button
        type="button"
        className="roster-current-btn"
        style={currentStyle}
        onClick={() => setListOpen(true)}
        aria-haspopup="dialog"
        aria-label={t('로스터 목록 열기', 'Open roster list')}
      >
        <span className="roster-current-dot" aria-hidden="true" />
        <span className="roster-current-name">{roster?.name ?? t('로스터 없음', 'No roster')}</span>
        <span className="roster-current-count">{listedRosters(store.rosters).length}</span>
        <span className="roster-current-caret" aria-hidden="true">▾</span>
      </button>

      {listOpen && (
        <RosterListModal
          races={races}
          onClose={() => setListOpen(false)}
          onPlayVs={onPlayVs}
        />
      )}

      <RosterUndoToast />

      <div className="roster-switcher-actions">
        {race && roster && (
          <>
            <RosterExportButton race={race} roster={roster} />
            <button
              type="button"
              className="btn roster-icon-btn"
              onClick={onOpenReference}
              aria-label={t('플레이 모드', 'Play mode')}
              title={t('플레이 모드', 'Play mode')}
            >
              <span className="roster-icon roster-icon-reference" aria-hidden="true" />
            </button>
          </>
        )}

        <GameHistoryButton />
        <BetaButton />
        <AppInfoButton />
        <SettingsButton />
        <AuthButton />
      </div>
    </div>
  )
}
