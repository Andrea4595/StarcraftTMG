import { useEffect, useRef, useState } from 'react'
import type { RaceData, Roster } from '../types'
import { useRosterStore } from './RosterContext'
import { RosterSwitcher } from './components/RosterSwitcher'
import { RosterPanel } from './components/RosterPanel'
import { GameReferencePage } from './components/GameReferencePage'
import { AbilityDetailModal } from './components/AbilityDetailModal'
import { WeaponSummaryModal } from './components/WeaponSummaryModal'
import type { AbilitySelectionRef } from './components/AbilityChipsRow'
import { Modal } from '../components/Modal'
import { SharedRosterImportModal } from './components/SharedRosterImportModal'
import { clearShareHash, decodeSharedRoster, readShareHash } from './rosterShare'
import { useT } from '../LangContext'
import { readLocalPref, writeLocalPref } from './localPrefs'
import './roster.css'

/** 플레이 화면을 열어 둔 로스터 id. 새로고침하거나 앱을 다시 열어도 플레이 화면으로 돌아오게 이 기기에 기억한다 */
const PLAY_OPEN_STORAGE_KEY = 'tmg-play-open'

export function RosterBuilderPage({ races }: { races: RaceData[] }) {
  const store = useRosterStore()
  const t = useT()
  const roster = store.activeRoster
  const race = races.find((r) => r.id === roster?.raceId)
  // 마지막에 플레이 화면을 열어 둔 채였던 로스터가 지금 로스터면 플레이 화면으로 시작한다
  const [referenceOpen, setReferenceOpen] = useState(
    () => roster !== undefined && race !== undefined && readLocalPref(PLAY_OPEN_STORAGE_KEY) === roster.id,
  )
  /**
   * '연관 어빌리티' 클릭 이동이 로스터 편집 화면 어디서든(유닛 목록의 칩, 유닛 상세 모달) 같은
   * 모달을 띄우고 서로 전환할 수 있어야 해서, 이 상태를 여기서 관리한다.
   */
  const [abilityDetail, setAbilityDetail] = useState<AbilitySelectionRef | null>(null)

  /**
   * 공유 링크로 들어왔을 때의 안내. pending = 받은 로스터를 저장할지 상대로 지정할지 고르는 중,
   * saved = 로스터로 저장함, error = 링크가 잘못됨. 문구는 그릴 때 현재 언어로 만든다
   */
  const [importNotice, setImportNotice] = useState<
    { kind: 'pending'; roster: Roster } | { kind: 'saved'; name: string } | { kind: 'error' } | null
  >(null)
  /** 공유받은 로스터로 대전을 시작하며 고른 내 로스터. 로스터가 바뀌어도 플레이 화면을 닫지 않도록 표시해 둔다 */
  const keepPlayOpenForRef = useRef<string | null>(null)
  const importHandledRef = useRef(false)

  // 공유 링크(#share=...)로 열렸으면 받은 로스터를 어떻게 쓸지 묻는다. 해시는 바로 지워서 새로고침해도 다시 묻지 않게 한다
  useEffect(() => {
    if (importHandledRef.current) return
    importHandledRef.current = true
    const encoded = readShareHash()
    if (!encoded) return
    clearShareHash()
    decodeSharedRoster(encoded, races)
      .then((shared) => setImportNotice({ kind: 'pending', roster: shared }))
      .catch((err) => {
        console.error(err)
        setImportNotice({ kind: 'error' })
      })
    // 앱을 처음 열 때 한 번만 확인한다
  }, [])

  /** 다른 로스터로 전환하면 이전 로스터의 카드를 가리키던 상세 선택은 의미가 없어진다 */
  const rosterId = roster?.id
  const prevRosterIdRef = useRef(rosterId)
  useEffect(() => {
    // 처음 그릴 때는 건너뛴다 (새로고침 뒤 복원한 플레이 화면을 바로 닫지 않도록)
    if (prevRosterIdRef.current === rosterId) return
    prevRosterIdRef.current = rosterId
    setAbilityDetail(null)
    if (keepPlayOpenForRef.current !== null && keepPlayOpenForRef.current === rosterId) {
      keepPlayOpenForRef.current = null
      return
    }
    setReferenceOpen(false)
  }, [rosterId])

  useEffect(() => {
    // 저장이 막힌 환경이면 새로고침 때 편집 화면으로 돌아갈 뿐이다
    writeLocalPref(PLAY_OPEN_STORAGE_KEY, referenceOpen && rosterId ? rosterId : null)
  }, [referenceOpen, rosterId])

  const importNoticeModal =
    importNotice?.kind === 'pending' ? (
      <SharedRosterImportModal
        races={races}
        shared={importNotice.roster}
        onClose={() => setImportNotice(null)}
        onSave={() => {
          store.importRoster(importNotice.roster)
          setImportNotice({ kind: 'saved', name: importNotice.roster.name })
        }}
        onSetOpponent={(myRosterId) => {
          if (myRosterId !== rosterId) keepPlayOpenForRef.current = myRosterId
          store.importOpponent(importNotice.roster, myRosterId)
          setReferenceOpen(true)
          setImportNotice(null)
        }}
      />
    ) : (
      importNotice && (
        <Modal title={t('로스터 공유', 'Shared Roster')} onClose={() => setImportNotice(null)}>
          <div className={`roster-export-status ${importNotice.kind === 'error' ? 'roster-export-status-error' : ''}`}>
            {importNotice.kind === 'saved'
              ? t(`공유받은 '${importNotice.name}' 로스터를 추가했습니다.`, `Added the shared roster '${importNotice.name}'.`)
              : t('공유 링크가 올바르지 않아 로스터를 추가하지 못했습니다.', 'This share link is invalid, so the roster could not be added.')}
          </div>
        </Modal>
      )
    )

  if (roster && race && referenceOpen) {
    return (
      <div className="roster-builder">
        <GameReferencePage races={races} race={race} roster={roster} onClose={() => setReferenceOpen(false)} />
        {importNoticeModal}
      </div>
    )
  }

  return (
    <div className="roster-builder">
      <RosterSwitcher races={races} race={race} roster={roster} onOpenReference={() => setReferenceOpen(true)} />

      {!roster ? (
        <div className="roster-empty-state">
          {t("'+ 새 로스터'를 눌러 로스터를 시작하세요.", "Press '+ New Roster' to start a roster.")}
        </div>
      ) : (
        <div className="roster-builder-body">
          <RosterPanel races={races} race={race} roster={roster} onSelectAbility={setAbilityDetail} />
        </div>
      )}

      {importNoticeModal}

      {roster && race && abilityDetail?.kind === 'ability' && (
        <AbilityDetailModal
          detail={abilityDetail}
          onClose={() => setAbilityDetail(null)}
          roster={roster}
          race={race}
          resourceLabel={race.resourceLabel.abbr}
          onSelectAbility={setAbilityDetail}
        />
      )}
      {roster && race && abilityDetail?.kind === 'weapon-summary' && (
        <WeaponSummaryModal
          detail={abilityDetail}
          onClose={() => setAbilityDetail(null)}
          roster={roster}
          race={race}
          interactive
          onSelectAbility={setAbilityDetail}
        />
      )}
    </div>
  )
}
