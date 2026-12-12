import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Roster } from '../../types'
import { MISSION_CARDS, findMissionCard } from '../../data/scenario'
import { useLocalize, useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import {
  noteMatches,
  useSituationNotes,
  type GameSituation,
  type NoteConditions,
  type SituationNote,
} from '../situationNotes'
import { Modal } from './Modal'
import '../situationNotes.css'

const RACE_OPTIONS: { id: string; ko: string; en: string }[] = [
  { id: 'terran', ko: '테란', en: 'Terran' },
  { id: 'zerg', ko: '저그', en: 'Zerg' },
  { id: 'protoss', ko: '프로토스', en: 'Protoss' },
]

/** 입력을 멈추고 이만큼 지나면 저장한다 (글자마다 클라우드에 올리지 않도록) */
const SAVE_DELAY_MS = 600

/** 플레이 화면의 이번 게임 상황: 내 종족, 정한 임무, 상대 로스터의 종족 */
export function useGameSituation(roster: Roster): GameSituation {
  const store = useRosterStore()
  const opponent = roster.opponentRosterId ? store.rosters.find((r) => r.id === roster.opponentRosterId) : undefined
  return {
    ...(roster.raceId ? { myRaceId: roster.raceId } : {}),
    ...(roster.scenario ? { missionId: roster.scenario.missionId } : {}),
    ...(opponent?.raceId ? { opponentRaceId: opponent.raceId } : {}),
  }
}

/** 지금 상황에 맞는 상황 메모 수 (플레이 화면 메모 버튼의 점 표시용) */
export function useMatchingNoteCount(situation: GameSituation): number {
  const { notes } = useSituationNotes()
  return notes.filter((n) => n.text.trim() && noteMatches(n, situation)).length
}

/** 내 종족 조건만 보고 고른다 (임무·상대 조건은 상관없이). 전체 보기·모아 보기용 */
function isMyRaceNote(n: SituationNote, myRaceId: string | undefined): boolean {
  return !n.myRaceId || n.myRaceId === myRaceId
}

function ConditionSelect({
  label,
  value,
  anyLabel,
  options,
  onChange,
}: {
  label: string
  value: string | undefined
  anyLabel: string
  options: { id: string; name: string }[]
  onChange: (v: string | undefined) => void
}) {
  return (
    <label className={`situation-cond ${value ? 'situation-cond-on' : ''}`}>
      <span className="situation-cond-label">{label}</span>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} aria-label={label}>
        <option value="">{anyLabel}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  )
}

/** 메모 한 장: 조건 고르기 + 내용 입력 (내용은 입력을 멈추거나 칸을 벗어날 때 저장) */
function NoteItem({ note, autoFocus }: { note: SituationNote; autoFocus?: boolean }) {
  const notesStore = useSituationNotes()
  const localize = useLocalize()
  const t = useT()
  const [text, setText] = useState(note.text)
  const ref = useRef<HTMLTextAreaElement>(null)
  const pending = useRef<{ text: string; timer: number } | null>(null)
  const focused = useRef(false)

  const flush = () => {
    const p = pending.current
    if (!p) return
    window.clearTimeout(p.timer)
    pending.current = null
    notesStore.updateNote(note.id, { text: p.text })
  }
  const flushRef = useRef(flush)
  flushRef.current = flush
  // 사라질 때(창을 닫을 때) 아직 저장 안 한 내용을 남긴다
  useEffect(() => () => flushRef.current(), [])

  // 다른 기기에서 고친 내용은 이 칸을 쓰고 있지 않을 때만 받는다
  useEffect(() => {
    if (!focused.current && !pending.current) setText(note.text)
  }, [note.text])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [text])

  const races = RACE_OPTIONS.map((r) => ({ id: r.id, name: t(r.ko, r.en) }))
  const missions = MISSION_CARDS.map((c) => ({ id: c.id, name: localize(c.name) }))
  const setCond = (key: keyof NoteConditions) => (v: string | undefined) => notesStore.updateNote(note.id, { [key]: v })

  return (
    <li className="situation-note">
      <div className="situation-note-conds">
        <ConditionSelect label={t('내 종족', 'Me')} value={note.myRaceId} anyLabel={t('모두', 'Any')} options={races} onChange={setCond('myRaceId')} />
        <ConditionSelect label={t('임무', 'Mission')} value={note.missionId} anyLabel={t('모두', 'Any')} options={missions} onChange={setCond('missionId')} />
        <ConditionSelect label={t('상대', 'Opponent')} value={note.opponentRaceId} anyLabel={t('모두', 'Any')} options={races} onChange={setCond('opponentRaceId')} />
      </div>
      <div className="situation-note-body">
        <textarea
          ref={ref}
          className="roster-memo-input situation-note-input"
          value={text}
          rows={2}
          autoFocus={autoFocus}
          placeholder={t('이 상황에서 기억할 것을 적어 두세요.', 'What to remember in this situation.')}
          aria-label={t('상황 메모', 'Situation note')}
          onFocus={() => {
            focused.current = true
          }}
          onBlur={() => {
            focused.current = false
            flush()
          }}
          onChange={(e) => {
            const next = e.target.value
            setText(next)
            if (pending.current) window.clearTimeout(pending.current.timer)
            pending.current = { text: next, timer: window.setTimeout(() => flushRef.current(), SAVE_DELAY_MS) }
          }}
        />
        <button
          type="button"
          className="btn situation-note-delete"
          onClick={() => {
            if (pending.current) window.clearTimeout(pending.current.timer)
            pending.current = null
            notesStore.deleteNote(note.id)
          }}
          aria-label={t('메모 지우기', 'Delete note')}
          title={t('지우기', 'Delete')}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
    </li>
  )
}

/** 상황 칩: '저그 상대 · 최전선' 처럼 지금 상황을 한 줄로 */
function SituationLine({ situation }: { situation: GameSituation }) {
  const localize = useLocalize()
  const t = useT()
  const race = (id?: string) => RACE_OPTIONS.find((r) => r.id === id)
  const parts = [
    race(situation.myRaceId) && t(race(situation.myRaceId)!.ko, race(situation.myRaceId)!.en),
    race(situation.opponentRaceId) &&
      t(`${race(situation.opponentRaceId)!.ko} 상대`, `vs ${race(situation.opponentRaceId)!.en}`),
    situation.missionId && findMissionCard(situation.missionId) && localize(findMissionCard(situation.missionId)!.name),
  ].filter(Boolean)
  return <span className="situation-line">{parts.join(' · ')}</span>
}

/**
 * 상황 메모 목록. mode 'game'이면 지금 게임 상황에 맞는 메모만, 'all'이면 내 종족(또는 종족 조건 없는) 메모를 모두 보인다.
 * '+ 메모'는 지금 상황을 조건으로 채워 새 메모를 만든다
 */
export function SituationNotesPanel({ situation, mode }: { situation: GameSituation; mode: 'game' | 'all' }) {
  const notesStore = useSituationNotes()
  const t = useT()
  const [showAll, setShowAll] = useState(mode === 'all')
  const [justAdded, setJustAdded] = useState<string | null>(null)
  const mine: GameSituation = situation.myRaceId ? { myRaceId: situation.myRaceId } : {}
  const shown = notesStore.notes.filter(
    (n) => n.id === justAdded || (showAll ? isMyRaceNote(n, situation.myRaceId) : noteMatches(n, situation)),
  )
  // 지난번에 만들고 비워 둔 메모는 창을 열 때 정리한다
  const cleanupRef = useRef(notesStore)
  cleanupRef.current = notesStore
  useEffect(() => {
    for (const n of cleanupRef.current.notes) if (!n.text.trim()) cleanupRef.current.deleteNote(n.id)
  }, [])
  const hiddenCount = notesStore.notes.filter((n) => isMyRaceNote(n, situation.myRaceId)).length - shown.length
  return (
    <div className="situation-notes">
      <div className="situation-notes-head">
        <SituationLine situation={showAll ? mine : situation} />
        {mode === 'game' && (
          <button type="button" className="btn situation-notes-toggle" onClick={() => setShowAll((v) => !v)}>
            {showAll ? t('이번 게임만', 'This game') : t(`전체 보기${hiddenCount > 0 ? ` (+${hiddenCount})` : ''}`, `Show all${hiddenCount > 0 ? ` (+${hiddenCount})` : ''}`)}
          </button>
        )}
      </div>
      {shown.length === 0 && (
        <div className="situation-notes-empty">
          {t('이 상황에 맞는 메모가 아직 없어요.', 'No notes for this situation yet.')}
        </div>
      )}
      <ul className="situation-note-list">
        {shown.map((n) => (
          <NoteItem key={n.id} note={n} autoFocus={n.id === justAdded} />
        ))}
      </ul>
      <button
        type="button"
        className="btn btn-block situation-notes-add"
        onClick={() => {
          const id = notesStore.addNote(showAll ? mine : situation)
          setJustAdded(id)
        }}
      >
        {showAll || mode === 'all'
          ? t('+ 메모 추가', '+ Add note')
          : t('+ 이 상황 메모 추가', '+ Add note for this situation')}
      </button>
      <div className="situation-notes-hint">
        {t(
          '조건이 모두 맞는 게임에서만 보여요. 로스터와 따로 저장돼 로스터를 바꿔도 남아요.',
          'Shown only in games that match every condition. Kept apart from rosters.',
        )}
      </div>
    </div>
  )
}

/** 로스터 편집 화면 메모 칸 아래: 이 종족의 상황 메모를 모아 보고 고치는 창을 연다 */
export function SituationNotesButton({ roster }: { roster: Roster }) {
  const t = useT()
  const { notes } = useSituationNotes()
  const [open, setOpen] = useState(false)
  const situation: GameSituation = roster.raceId ? { myRaceId: roster.raceId } : {}
  const count = notes.filter((n) => isMyRaceNote(n, roster.raceId ?? undefined)).length
  return (
    <>
      <button type="button" className="btn situation-notes-open" onClick={() => setOpen(true)}>
        {t(`상황 메모 ${count}개`, `Situation notes (${count})`)}
      </button>
      {open && (
        <Modal title={t('상황 메모', 'Situation Notes')} onClose={() => setOpen(false)} className="modal-panel-narrow">
          <SituationNotesPanel situation={situation} mode="all" />
        </Modal>
      )}
    </>
  )
}
