import { useState, type CSSProperties } from 'react'
import type { RaceData, Roster } from '../../types'
import { Modal } from './Modal'
import { useRosterStore } from '../RosterContext'
import { listedRosters } from '../opponent'
import { RACE_THEME_COLORS } from '../raceThemeColor'
import { findFactionCard, rosterMineralTotal } from '../rosterCalc'
import { rosterCardChanges } from '../cardChanges'
import { CardChangedBadge } from './RosterCardChanges'
import { readLocalPref, writeLocalPref } from '../localPrefs'
import { raceNameLabel } from '../../components/card/gameTerms'
import { useLang, useLocalize, useT } from '../../LangContext'

type SortMode = 'recent' | 'name' | 'created'

/** 목록 정렬 방식. 로스터 데이터가 아니라 이 기기의 화면 설정이라 동기화하지 않는다 */
const SORT_PREF_KEY = 'tmg-roster-list-sort'

function readSort(): SortMode {
  const v = readLocalPref(SORT_PREF_KEY)
  return v === 'name' || v === 'created' ? v : 'recent'
}

/** 고정한 로스터를 맨 위에, 그 안팎은 고른 정렬 방식으로 나열한다. 'created'는 저장된 순서(만든 순) 그대로 */
function sortRosters(rosters: Roster[], mode: SortMode, lang: 'ko' | 'en'): Roster[] {
  const indexed = rosters.map((r, i) => ({ r, i }))
  indexed.sort((a, b) => {
    const pin = Number(!!b.r.pinned) - Number(!!a.r.pinned)
    if (pin !== 0) return pin
    if (mode === 'recent') return (b.r.updatedAt ?? 0) - (a.r.updatedAt ?? 0) || a.i - b.i
    if (mode === 'name') return a.r.name.localeCompare(b.r.name, lang) || a.i - b.i
    return a.i - b.i
  })
  return indexed.map(({ r }) => r)
}

/**
 * 로스터 목록 창. 상단의 현재 로스터 버튼을 누르면 뜬다. 고르기, 고정, 이름 변경, 복제, 삭제, 새로 만들기를
 * 모두 여기서 한다. 삭제는 확인 창 없이 지우고, 화면 아래 되돌리기 안내(RosterUndoToast)를 띄운다.
 */
export function RosterListModal({ races, onClose }: { races: RaceData[]; onClose: () => void }) {
  const store = useRosterStore()
  const t = useT()
  const loc = useLocalize()
  const { lang } = useLang()
  const [sort, setSort] = useState<SortMode>(readSort)

  const changeSort = (mode: SortMode) => {
    setSort(mode)
    writeLocalPref(SORT_PREF_KEY, mode === 'recent' ? null : mode)
  }

  const rosters = sortRosters(listedRosters(store.rosters), sort, lang)

  const sortOptions: { mode: SortMode; label: string }[] = [
    { mode: 'recent', label: t('최근 수정', 'Recent') },
    { mode: 'name', label: t('이름', 'Name') },
    { mode: 'created', label: t('만든 순', 'Created') },
  ]

  const subtitle = (r: Roster) => {
    const race = races.find((x) => x.id === r.raceId)
    if (!race) return t('종족 선택 전', 'No race yet')
    const faction = findFactionCard(race, r)
    return [
      t(raceNameLabel(race.name, 'ko'), race.name),
      faction ? loc(faction.name) : null,
      `${t('광물', 'Minerals')} ${rosterMineralTotal(race, r)}/${r.mineralCap}`,
    ]
      .filter(Boolean)
      .join(' · ')
  }

  return (
    <Modal title={t('로스터 목록', 'Rosters')} onClose={onClose} className="modal-panel-narrow">
      <div className="roster-list">
        <div className="roster-list-sort" role="radiogroup" aria-label={t('정렬', 'Sort')}>
          {sortOptions.map((o) => (
            <button
              key={o.mode}
              type="button"
              role="radio"
              aria-checked={sort === o.mode}
              className={`roster-list-sort-btn ${sort === o.mode ? 'roster-list-sort-btn-on' : ''}`}
              onClick={() => changeSort(o.mode)}
            >
              {o.label}
            </button>
          ))}
        </div>

        <ul className="roster-list-items">
          {rosters.map((r) => {
            const color = r.raceId ? RACE_THEME_COLORS[r.raceId] : undefined
            const style = color ? ({ '--roster-tab-color': color } as CSSProperties) : undefined
            const active = r.id === store.activeRosterId
            return (
              <li key={r.id} className={`roster-list-item ${active ? 'roster-list-item-active' : ''}`} style={style}>
                <button
                  type="button"
                  className={`roster-list-pin ${r.pinned ? 'roster-list-pin-on' : ''}`}
                  onClick={() => store.togglePinned(r.id)}
                  aria-pressed={!!r.pinned}
                  aria-label={r.pinned ? t('고정 해제', 'Unpin') : t('맨 위에 고정', 'Pin to top')}
                  title={r.pinned ? t('고정 해제', 'Unpin') : t('맨 위에 고정', 'Pin to top')}
                >
                  <span className="roster-icon roster-icon-pin" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="roster-list-select"
                  onClick={() => {
                    store.selectRoster(r.id)
                    onClose()
                  }}
                  aria-current={active ? 'true' : undefined}
                >
                  <span className="roster-list-name">
                    <span className="roster-current-dot" aria-hidden="true" />
                    {r.name}
                    {(() => {
                      const race = races.find((x) => x.id === r.raceId)
                      return race && rosterCardChanges(race, r).length > 0 ? <CardChangedBadge long /> : null
                    })()}
                  </span>
                  <span className="roster-list-sub">{subtitle(r)}</span>
                </button>
                <div className="roster-list-actions">
                  <button
                    type="button"
                    onClick={() => {
                      const name = window.prompt(t('로스터 이름', 'Roster name'), r.name)
                      if (name) store.renameRoster(r.id, name)
                    }}
                    aria-label={t(`'${r.name}' 이름 바꾸기`, `Rename '${r.name}'`)}
                    title={t('이름 바꾸기', 'Rename')}
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    onClick={() => store.duplicateRoster(r.id)}
                    aria-label={t(`'${r.name}' 로스터 복제`, `Duplicate the roster '${r.name}'`)}
                    title={t('복제', 'Duplicate')}
                  >
                    <span className="roster-icon roster-icon-copy" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="roster-list-delete"
                    onClick={() => store.deleteRoster(r.id)}
                    aria-label={t(`'${r.name}' 로스터 삭제`, `Delete the roster '${r.name}'`)}
                    title={t('삭제', 'Delete')}
                  >
                    ×
                  </button>
                </div>
              </li>
            )
          })}
        </ul>

        <button
          type="button"
          className="btn btn-block"
          onClick={() => {
            store.createRoster(t(`로스터 ${rosters.length + 1}`, `Roster ${rosters.length + 1}`))
            onClose()
          }}
        >
          {t('+ 새 로스터', '+ New Roster')}
        </button>
      </div>
    </Modal>
  )
}
