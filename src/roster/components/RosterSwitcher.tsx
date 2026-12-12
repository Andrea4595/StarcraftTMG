import type { CSSProperties } from 'react'
import type { RaceData, Roster } from '../../types'
import { useRosterStore } from '../RosterContext'
import { listedRosters } from '../opponent'
import { RACE_THEME_COLORS } from '../raceThemeColor'
import { RosterExportButton } from './RosterExportButton'
import { CreditButton } from './CreditButton'
import { FaqButton } from '../../components/FaqModal'
import { AuthButton } from './AuthButton'
import { GameHistoryButton } from './GameHistory'
import { useT } from '../../LangContext'
import { RosterUndoToast } from './RosterUndoToast'
import '../rosterManage.css'

export function RosterSwitcher({
  race,
  roster,
  onOpenReference,
}: {
  race: RaceData | undefined
  roster: Roster | undefined
  onOpenReference: () => void
}) {
  const store = useRosterStore()
  const t = useT()

  return (
    <div className="roster-switcher">
      {listedRosters(store.rosters).map((r) => {
        const themeColor = r.raceId ? RACE_THEME_COLORS[r.raceId] : undefined
        const style = themeColor ? ({ '--roster-tab-color': themeColor } as CSSProperties) : undefined
        return (
          <div
            key={r.id}
            className={`roster-tab ${r.id === store.activeRosterId ? 'roster-tab-active' : ''}`}
            style={style}
          >
            <button type="button" className="roster-tab-select" onClick={() => store.selectRoster(r.id)}>
              {r.name}
            </button>
            <button
              type="button"
              className="roster-tab-rename"
              onClick={() => {
                const name = window.prompt(t('로스터 이름', 'Roster name'), r.name)
                if (name) store.renameRoster(r.id, name)
              }}
            >
              ✎
            </button>
            <button
              type="button"
              className="roster-tab-duplicate"
              onClick={() => store.duplicateRoster(r.id)}
              aria-label={t(`'${r.name}' 로스터 복제`, `Duplicate the roster '${r.name}'`)}
              title={t('복제', 'Duplicate')}
            >
              <span className="roster-icon roster-icon-copy" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="roster-tab-delete"
              // 확인 창 대신, 지운 뒤 잠깐 '되돌리기'를 띄운다 (RosterUndoToast)
              onClick={() => store.deleteRoster(r.id)}
              aria-label={t(`'${r.name}' 로스터 삭제`, `Delete the roster '${r.name}'`)}
              title={t('삭제', 'Delete')}
            >
              ×
            </button>
          </div>
        )
      })}

      <button
        type="button"
        className="btn"
        onClick={() => store.createRoster(t(`로스터 ${listedRosters(store.rosters).length + 1}`, `Roster ${listedRosters(store.rosters).length + 1}`))}
      >
        {t('+ 새 로스터', '+ New Roster')}
      </button>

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
        <FaqButton />
        <CreditButton />
        <AuthButton />
      </div>
    </div>
  )
}
