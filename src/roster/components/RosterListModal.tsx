import { useState, type CSSProperties } from 'react'
import type { RaceData, Roster } from '../../types'
import { Modal } from '../../components/Modal'
import { useRosterStore } from '../RosterContext'
import { listedRosters } from '../opponent'
import { RACE_THEME_COLORS } from '../raceThemeColor'
import { findFactionCard, rosterMineralTotal } from '../rosterCalc'
import { rosterCardChanges } from '../cardChanges'
import { CardChangedBadge } from './RosterCardChanges'
import { raceNameLabel } from '../../components/card/gameTerms'
import { MineralIcon } from './MineralIcon'
import { useLocalize, useT } from '../../LangContext'

/** 광물 한도 필터 칸 (로스터 화면의 빠른 설정 값과 같다) */
const MINERAL_CAP_FILTERS = [500, 1000, 2000] as const

/** 고정한 로스터를 맨 위에, 그 안팎은 최근에 고친 순으로 나열한다 */
function sortRosters(rosters: Roster[]): Roster[] {
  const indexed = rosters.map((r, i) => ({ r, i }))
  indexed.sort((a, b) => {
    const pin = Number(!!b.r.pinned) - Number(!!a.r.pinned)
    if (pin !== 0) return pin
    return (b.r.updatedAt ?? 0) - (a.r.updatedAt ?? 0) || a.i - b.i
  })
  return indexed.map(({ r }) => r)
}

/** 이름·메모·진영 카드 이름에 검색어가 들어 있는지. 대소문자와 공백 차이는 무시한다 */
function matchesQuery(text: string, query: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '')
  return norm(text).includes(norm(query))
}

/**
 * 로스터 목록 창. 상단의 현재 로스터 버튼을 누르면 뜬다. 고르기, 고정, 이름 변경, 복제, 삭제, 새로 만들기를
 * 모두 여기서 한다. 삭제는 확인 창 없이 지우고, 화면 아래 되돌리기 안내(RosterUndoToast)를 띄운다.
 */
export function RosterListModal({ races, onClose }: { races: RaceData[]; onClose: () => void }) {
  const store = useRosterStore()
  const t = useT()
  return (
    <Modal title={t('로스터 목록', 'Rosters')} onClose={onClose} className="modal-panel-narrow">
      <RosterPickList
        races={races}
        rosters={listedRosters(store.rosters)}
        activeId={store.activeRosterId}
        onSelect={(id) => {
          store.selectRoster(id)
          onClose()
        }}
        manage={{
          togglePinned: store.togglePinned,
          rename: store.renameRoster,
          duplicate: store.duplicateRoster,
          remove: store.deleteRoster,
          create: (name) => {
            store.createRoster(name)
            onClose()
          },
        }}
      />
    </Modal>
  )
}

/** 로스터 목록 관리 동작. 없으면(시뮬레이터처럼 고르기만 하는 곳) 고정·이름·복제·삭제·새로 만들기 버튼을 숨긴다 */
export interface RosterListManage {
  togglePinned: (id: string) => void
  rename: (id: string, name: string) => void
  duplicate: (id: string) => void
  remove: (id: string) => void
  create: (name: string) => void
}

/** 로스터 목록 본문: 검색, 종족 칩, 정렬, 목록. 로스터 화면의 목록 창과 시뮬레이터의 로스터 고르기가 함께 쓴다 */
export function RosterPickList({
  races,
  rosters: allRosters,
  activeId,
  onSelect,
  manage,
}: {
  races: RaceData[]
  rosters: Roster[]
  activeId?: string | null
  onSelect: (id: string) => void
  manage?: RosterListManage
}) {
  const t = useT()
  const loc = useLocalize()
  // 종족·검색 필터는 창을 닫으면 풀린다 (다시 열었을 때 로스터가 '사라진' 것처럼 보이지 않게)
  const [raceFilter, setRaceFilter] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [capFilter, setCapFilter] = useState<number | null>(null)

  // 로스터가 있는 종족만 칩으로 보여 준다. 고른 종족의 로스터가 모두 지워지면 필터도 풀린다
  const raceOptions = races.filter((race) => allRosters.some((r) => r.raceId === race.id))
  const activeRace = raceOptions.some((r) => r.id === raceFilter) ? raceFilter : null
  const q = query.trim()
  const rosters = sortRosters(
    allRosters.filter((r) => {
      if (activeRace && r.raceId !== activeRace) return false
      if (capFilter !== null && r.mineralCap !== capFilter) return false
      if (!q) return true
      const race = races.find((x) => x.id === r.raceId)
      const faction = race ? findFactionCard(race, r) : undefined
      const fields = [r.name, r.memo ?? '', faction ? `${faction.name.ko ?? ''} ${faction.name.en ?? ''}` : '']
      return fields.some((f) => matchesQuery(f, q))
    }),
  )
  const filtering = !!activeRace || capFilter !== null || !!q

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
    <div className="roster-list">
      <input
        type="search"
        className="keyword-search-input roster-list-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('이름·메모로 찾기', 'Search name or memo')}
        aria-label={t('로스터 검색', 'Search rosters')}
      />

      <div className="roster-list-controls">
        {raceOptions.length > 1 && (
          <div className="roster-list-seg" role="radiogroup" aria-label={t('종족', 'Race')}>
            {[null, ...raceOptions.map((r) => r.id)].map((id) => {
              const race = id ? races.find((x) => x.id === id) : undefined
              const color = id ? RACE_THEME_COLORS[id] : undefined
              const on = activeRace === id
              return (
                <button
                  key={id ?? 'all'}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={`roster-list-seg-btn ${on ? 'roster-list-seg-btn-on' : ''}`}
                  style={color ? ({ '--roster-tab-color': color } as CSSProperties) : undefined}
                  onClick={() => setRaceFilter(id)}
                >
                  {color && <span className="roster-current-dot" aria-hidden="true" />}
                  {race ? t(raceNameLabel(race.name, 'ko'), race.name) : t('전체', 'All')}
                </button>
              )
            })}
          </div>
        )}
        {/* 광물 한도(교전 규모)로 거르기. 다른 값으로 정한 로스터는 '전체'에서만 보인다 */}
        <div className="roster-list-seg roster-list-caps" role="radiogroup" aria-label={t('광물 한도', 'Mineral limit')}>
          {[null, ...MINERAL_CAP_FILTERS].map((cap) => {
            const on = capFilter === cap
            return (
              <button
                key={cap ?? 'all'}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={cap === null ? t('광물 한도 전체', 'Any mineral limit') : t(`광물 한도 ${cap}`, `Mineral limit ${cap}`)}
                className={`roster-list-seg-btn ${on ? 'roster-list-seg-btn-on' : ''}`}
                onClick={() => setCapFilter(cap)}
              >
                {cap === null ? (
                  t('전체', 'All')
                ) : (
                  <>
                    <MineralIcon size={13} />
                    {cap}
                  </>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {filtering && rosters.length === 0 && <p className="roster-list-empty">{t('조건에 맞는 로스터가 없어요', 'No rosters match')}</p>}

      <ul className="roster-list-items">
        {rosters.map((r) => {
          const color = r.raceId ? RACE_THEME_COLORS[r.raceId] : undefined
          const style = color ? ({ '--roster-tab-color': color } as CSSProperties) : undefined
          const active = r.id === activeId
          return (
            <li key={r.id} className={`roster-list-item ${active ? 'roster-list-item-active' : ''}`} style={style}>
              {manage && (
                <button
                  type="button"
                  className={`roster-list-pin ${r.pinned ? 'roster-list-pin-on' : ''}`}
                  onClick={() => manage.togglePinned(r.id)}
                  aria-pressed={!!r.pinned}
                  aria-label={r.pinned ? t('고정 해제', 'Unpin') : t('맨 위에 고정', 'Pin to top')}
                  title={r.pinned ? t('고정 해제', 'Unpin') : t('맨 위에 고정', 'Pin to top')}
                >
                  <span className="roster-icon roster-icon-pin" aria-hidden="true" />
                </button>
              )}
              <button type="button" className="roster-list-select" onClick={() => onSelect(r.id)} aria-current={active ? 'true' : undefined}>
                <span className="roster-list-name">
                  <span className="roster-current-dot" aria-hidden="true" />
                  {r.name}
                  {(() => {
                    const race = races.find((x) => x.id === r.raceId)
                    return race && rosterCardChanges(race, r).length > 0 ? <CardChangedBadge /> : null
                  })()}
                </span>
                <span className="roster-list-sub">{subtitle(r)}</span>
              </button>
              {manage && (
                <div className="roster-list-actions">
                  <button
                    type="button"
                    onClick={() => {
                      const name = window.prompt(t('로스터 이름', 'Roster name'), r.name)
                      if (name) manage.rename(r.id, name)
                    }}
                    aria-label={t(`'${r.name}' 이름 바꾸기`, `Rename '${r.name}'`)}
                    title={t('이름 바꾸기', 'Rename')}
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    onClick={() => manage.duplicate(r.id)}
                    aria-label={t(`'${r.name}' 로스터 복제`, `Duplicate the roster '${r.name}'`)}
                    title={t('복제', 'Duplicate')}
                  >
                    <span className="roster-icon roster-icon-copy" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="roster-list-delete"
                    onClick={() => manage.remove(r.id)}
                    aria-label={t(`'${r.name}' 로스터 삭제`, `Delete the roster '${r.name}'`)}
                    title={t('삭제', 'Delete')}
                  >
                    ×
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {manage && (
        <button type="button" className="btn btn-block" onClick={() => manage.create(t(`로스터 ${allRosters.length + 1}`, `Roster ${allRosters.length + 1}`))}>
          {t('+ 새 로스터', '+ New Roster')}
        </button>
      )}
    </div>
  )
}
