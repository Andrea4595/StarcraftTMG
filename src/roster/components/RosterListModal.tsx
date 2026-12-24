import { useState, type CSSProperties, type ReactNode } from 'react'
import type { RaceData, Roster } from '../../types'
import { Modal } from '../../components/Modal'
import { Segmented } from '../../components/Segmented'
import { useRosterStore } from '../RosterContext'
import { listedRosters, sharedRosters, simulatorVsUrl } from '../opponent'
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
export function RosterListModal({
  races,
  onClose,
  onPlayVs,
}: {
  races: RaceData[]
  onClose: () => void
  /** 공유받은 로스터를 지금 로스터의 상대로 정한 뒤 게임 모드를 연다 */
  onPlayVs?: (sharedId: string) => void
}) {
  const store = useRosterStore()
  const t = useT()
  const active = store.activeRoster
  const canPlay = !!active?.raceId && !!onPlayVs
  return (
    <Modal title={t('로스터 목록', 'Rosters')} onClose={onClose} className="modal-panel-narrow">
      <RosterPickList
        races={races}
        rosters={listedRosters(store.rosters)}
        shared={{
          rosters: sharedRosters(store.rosters),
          actions: (r) => (
            <>
              <button
                type="button"
                className="btn"
                disabled={!canPlay}
                title={canPlay ? undefined : t('종족을 고른 내 로스터를 먼저 고르세요', 'Pick a roster with a race first')}
                onClick={() => {
                  onPlayVs?.(r.id)
                  onClose()
                }}
              >
                {canPlay
                  ? t(`게임 모드: '${active!.name}'의 상대로`, `Game mode: vs '${active!.name}'`)
                  : t('게임 모드 상대로', 'Game mode opponent')}
              </button>
              <a className="btn" href={simulatorVsUrl(r.id)}>
                {t('시뮬레이터에서 AI 상대로', 'Play vs AI in simulator')}
              </a>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  store.keepShared(r.id)
                  onClose()
                }}
              >
                {t('내 로스터로 옮기기', 'Move to my rosters')}
              </button>
            </>
          ),
        }}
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
  rosters: myRosters,
  shared,
  activeId,
  onSelect,
  manage,
}: {
  races: RaceData[]
  rosters: Roster[]
  /**
   * 공유받은 로스터. 하나라도 있으면 위에 '내 로스터 / 공유받은 로스터' 탭이 생긴다.
   * actions가 있으면 공유받은 로스터 줄을 눌렀을 때 고르는 대신 그 아래에 이 버튼들을 펼친다
   */
  shared?: { rosters: Roster[]; actions?: (r: Roster) => ReactNode }
  activeId?: string | null
  onSelect: (id: string) => void
  manage?: RosterListManage
}) {
  const t = useT()
  const loc = useLocalize()
  const sharedList = shared?.rosters ?? []
  const [tab, setTab] = useState<'mine' | 'shared'>(() => (sharedList.some((r) => r.id === activeId) ? 'shared' : 'mine'))
  const onShared = tab === 'shared' && sharedList.length > 0
  const allRosters = onShared ? sharedList : myRosters
  const [openId, setOpenId] = useState<string | null>(null)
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
      {sharedList.length > 0 && (
        <Segmented
          className="roster-list-tabs"
          fill
          label={t('로스터 묶음', 'Roster group')}
          value={onShared ? 'shared' : 'mine'}
          onChange={(v) => {
            setTab(v)
            setOpenId(null)
          }}
          options={[
            { value: 'mine' as const, label: <>{t('내 로스터', 'My rosters')} <span className="roster-list-tab-count">{myRosters.length}</span></> },
            { value: 'shared' as const, label: <>{t('공유받은 로스터', 'Shared with me')} <span className="roster-list-tab-count">{sharedList.length}</span></> },
          ]}
        />
      )}
      {onShared && (
        <p className="roster-list-shared-note">
          {t(
            '공유 링크로 받아 둔 상대 로스터예요. 게임 모드나 시뮬레이터에서 상대로 쓸 수 있어요.',
            'Rosters you received by share link. Use them as an opponent in game mode or the simulator.',
          )}
        </p>
      )}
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
          <Segmented
            variant="pill"
            label={t('종족', 'Race')}
            value={activeRace ?? 'all'}
            onChange={(id) => setRaceFilter(id === 'all' ? null : id)}
            options={['all', ...raceOptions.map((r) => r.id)].map((id) => {
              const race = races.find((x) => x.id === id)
              const color = race ? RACE_THEME_COLORS[race.id] : undefined
              return {
                value: id,
                style: color ? ({ '--roster-tab-color': color } as CSSProperties) : undefined,
                label: (
                  <>
                    {color && <span className="roster-current-dot" aria-hidden="true" />}
                    {race ? t(raceNameLabel(race.name, 'ko'), race.name) : t('전체', 'All')}
                  </>
                ),
              }
            })}
          />
        )}
        {/* 광물 한도(교전 규모)로 거르기. 다른 값으로 정한 로스터는 '전체'에서만 보인다 */}
        <Segmented
          variant="pill"
          className="roster-list-caps"
          label={t('광물 한도', 'Mineral limit')}
          value={capFilter ?? 'all'}
          onChange={(cap) => setCapFilter(cap === 'all' ? null : cap)}
          options={(['all', ...MINERAL_CAP_FILTERS] as const).map((cap) => ({
            value: cap,
            ariaLabel: cap === 'all' ? t('광물 한도 전체', 'Any mineral limit') : t(`광물 한도 ${cap}`, `Mineral limit ${cap}`),
            label:
              cap === 'all' ? (
                t('전체', 'All')
              ) : (
                <>
                  <MineralIcon size={13} />
                  {cap}
                </>
              ),
          }))}
        />
      </div>

      {filtering && rosters.length === 0 && <p className="empty-note">{t('조건에 맞는 로스터가 없어요', 'No rosters match')}</p>}

      <ul className="roster-list-items">
        {rosters.map((r) => {
          const color = r.raceId ? RACE_THEME_COLORS[r.raceId] : undefined
          const style = color ? ({ '--roster-tab-color': color } as CSSProperties) : undefined
          const active = r.id === activeId
          return (
            <li key={r.id} className={`roster-list-item ${active ? 'roster-list-item-active' : ''}${openId === r.id ? ' roster-list-item-open' : ''}`} style={style}>
              {manage && !onShared && (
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
              <button
                type="button"
                className="roster-list-select"
                onClick={() => (onShared && shared?.actions ? setOpenId(openId === r.id ? null : r.id) : onSelect(r.id))}
                aria-current={active ? 'true' : undefined}
                aria-expanded={onShared && shared?.actions ? openId === r.id : undefined}
              >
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
                  {!onShared && (
                    <>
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
                    </>
                  )}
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
              {onShared && openId === r.id && shared?.actions && <div className="roster-list-shared-actions">{shared.actions(r)}</div>}
            </li>
          )
        })}
      </ul>

      {manage && !onShared && (
        <button type="button" className="btn btn-block" onClick={() => manage.create(t(`로스터 ${allRosters.length + 1}`, `Roster ${allRosters.length + 1}`))}>
          {t('+ 새 로스터', '+ New Roster')}
        </button>
      )}
    </div>
  )
}
