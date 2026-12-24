/**
 * 플레이 기록 보관함 창 (사용자 2026-12-22): 이 기기에 모아 둔 지난 판 목록.
 * 판마다 다시 보기 · 재생용 파일 내려받기 · 텍스트 기록 내려받기 · 지우기, 맨 위에서 재생용 파일 불러오기.
 * 다시 보기는 굳혀 둔 단계를 그대로 풀어 보여 주므로 앱이 바뀐 뒤에도 끝까지 재생된다.
 */
import { FileDown, FileUp, History, Trash2 } from 'lucide-react'
import { boardFlipFor } from './boardFlip'
import { useEffect, useRef, useState } from 'react'
import { Modal } from '../components/Modal'
import { useLang, useT } from '../LangContext'
import type { Side } from '../engine'
import { ReplayView } from './ReplayView'
import { downloadText, replayText, type Replay } from './replay'
import { unpackReplay } from './replayPack'
import { replayUrl, uploadReplay } from './replayShare'
import { sideColorVars } from './SetupScreen'
import { deleteHistory, historySideName, listHistory, loadHistory, parsePlayFile, playFileName, saveHistory, type HistoryMeta, type PlayFile } from './playHistory'

type Lang = 'ko' | 'en'

/** 재생용 파일 내려받기 */
export function downloadPlayFile(f: PlayFile) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(f)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = playFileName(f.meta)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 보관한 판의 텍스트 기록 내려받기 */
export function downloadPlayText(f: PlayFile, rp: Replay, lang: Lang, t: (ko: string, en: string) => string) {
  const L = (x: { ko: string; en: string }) => (lang === 'en' ? x.en : x.ko)
  const text = replayText(rp, f.chat, {
    lang,
    sideName: (s) => historySideName(f.meta, s, t),
    rosters: f.meta.rosters,
    upgrades: Object.fromEntries(Object.entries(f.upgrades).map(([k, v]) => [k, v.map(L)])),
    date: new Date(f.meta.startedAt),
    seed: f.seed,
    error: rp.error,
  })
  downloadText(playFileName(f.meta).replace('sctmg-replay-', 'sctmg-game-').replace(/\.json$/, '.txt'), text)
}

const RACE: Record<string, [string, string]> = { terran: ['테란', 'Terran'], zerg: ['저그', 'Zerg'], protoss: ['프로토스', 'Protoss'] }

export function PlayHistoryModal({ onClose, onChanged }: { onClose: () => void; onChanged?: (n: number) => void }) {
  const t = useT()
  const { lang } = useLang()
  const [list, setList] = useState<HistoryMeta[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [view, setView] = useState<{ f: PlayFile; replay: Replay } | null>(null)
  const [confirmDel, setConfirmDel] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const refresh = async () => {
    try {
      const l = await listHistory()
      setList(l)
      onChanged?.(l.length)
    } catch (e) {
      console.warn('history list failed', e)
      setFailed(true)
      setList([])
    }
  }
  useEffect(() => {
    void refresh()
    // 처음 열 때 한 번
  }, [])
  const get = async (id: string) => {
    const f = await loadHistory(id).catch(() => null)
    if (!f) setNote(t('이 기록을 읽지 못했어요.', 'Could not read this record.'))
    return f
  }
  const open = async (id: string) => {
    const f = await get(id)
    if (f) setView({ f, replay: unpackReplay(f.replay) })
  }
  const importFile = async (file: File) => {
    const f = parsePlayFile(await file.text())
    if (!f) {
      setNote(t('재생용 기록 파일이 아니에요. 다시 보기에서 내려받은 .json 파일을 골라 주세요.', 'Not a replay file. Pick a .json file downloaded from a replay.'))
      return
    }
    const meta = { ...f.meta, imported: true, savedAt: new Date().toISOString() }
    const g = { ...f, meta }
    try {
      await saveHistory(g)
    } catch (e) {
      console.warn('history import save failed', e)
    }
    await refresh()
    setNote(null)
    setView({ f: g, replay: unpackReplay(g.replay) })
  }
  const vars = view ? sideColorVars(view.f.meta.races, view.f.meta.factions) : undefined
  const when = (iso: string) => new Date(iso).toLocaleString(lang === 'en' ? 'en' : 'ko', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const L = (x: [string, string] | undefined, id: string) => (x ? t(x[0], x[1]) : id)

  return (
    <>
      <Modal title={t('플레이 기록', 'Play history')} className="sim-history-modal" onClose={onClose}>
        <div className="sim-history">
          <p className="sim-help">
            {t(
              '끝낸 판은 이 기기에 저절로 모여요. 앱이 바뀌어도 그대로 다시 볼 수 있어요. 다른 기기로 옮기려면 재생용 파일로 내려받아 거기서 불러오세요.',
              'Finished games are kept on this device and replay even after app updates. To move one to another device, download its replay file and load it there.',
            )}
          </p>
          <div className="sim-history-tools">
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
              <FileUp size={16} aria-hidden /> {t('재생용 파일 불러오기', 'Load replay file')}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (file) void importFile(file)
              }}
            />
          </div>
          {note && (
            <p className="sim-help sim-history-note" role="status">
              {note}
            </p>
          )}
          {failed && <p className="sim-help">{t('이 브라우저에서는 기록을 저장할 수 없어요 (사생활 보호 모드 등).', "This browser can't store records (private mode?).")}</p>}
          {list === null ? (
            <p className="sim-help">{t('불러오는 중…', 'Loading…')}</p>
          ) : list.length === 0 ? (
            !failed && <p className="sim-history-empty">{t('아직 끝낸 판이 없어요. 한 판을 끝까지 두면 여기에 남아요.', 'No finished games yet. Play one to the end and it shows up here.')}</p>
          ) : (
            <ul className="sim-history-list">
              {list.map((m) => {
                const name = (s: Side) => historySideName(m, s, t)
                const other: Side | undefined = m.mine && (m.mine === 'A' ? 'B' : 'A')
                const res = m.mine && other && m.over ? (m.vp[m.mine] > m.vp[other] ? 'win' : m.vp[m.mine] < m.vp[other] ? 'loss' : 'draw') : null
                return (
                  <li key={m.id} className="sim-history-item">
                    <button type="button" className="sim-history-main" onClick={() => void open(m.id)}>
                      <span className="sim-history-top">
                        {res && <span className={`sim-history-res is-${res}`}>{res === 'win' ? t('승', 'W') : res === 'loss' ? t('패', 'L') : t('무', 'D')}</span>}
                        <span className="sim-history-vs">
                          <span className="sim-history-a">{name('A')}</span> <b>{m.vp.A}</b> : <b>{m.vp.B}</b> <span className="sim-history-b">{name('B')}</span>
                        </span>
                      </span>
                      <span className="sim-history-sub">
                        {t(m.mission.ko, m.mission.en)} · {m.over ? t(`${m.round}라운드 끝`, `ended R${m.round}`) : t(`${m.round}라운드까지`, `to R${m.round}`)}
                        {' · '}
                        {m.kind === 'net' ? t('멀티 대전', 'multiplayer') : m.kind === 'ai' ? t('AI와', 'vs AI') : m.kind === 'watch' ? t('AI 대전 구경', 'AI vs AI') : t('한 기기 둘이', 'same device')}
                        {m.imported && ` · ${t('불러온 파일', 'loaded file')}`}
                      </span>
                      <span className="sim-history-when">
                        {when(m.startedAt)}
                        {(m.rosters?.A || m.rosters?.B) && ` · ${m.rosters?.A ?? L(RACE[m.races.A], m.races.A)} vs ${m.rosters?.B ?? L(RACE[m.races.B], m.races.B)}`}
                      </span>
                    </button>
                    <div className="sim-history-acts">
                      <button type="button" className="btn" onClick={() => void open(m.id)} aria-label={t('다시 보기', 'Replay')} title={t('다시 보기', 'Replay')}>
                        <History size={16} aria-hidden />
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void get(m.id).then((f) => f && downloadPlayFile(f))}
                        aria-label={t('재생용 파일 내려받기', 'Download replay file')}
                        title={t('재생용 파일 내려받기', 'Download replay file')}
                      >
                        <FileDown size={16} aria-hidden />
                      </button>
                      {confirmDel === m.id ? (
                        <button
                          type="button"
                          className="btn sim-history-del is-armed"
                          onClick={() =>
                            void deleteHistory(m.id).then(() => {
                              setConfirmDel(null)
                              void refresh()
                            })
                          }
                        >
                          {t('지울까요?', 'Delete?')}
                        </button>
                      ) : (
                        <button type="button" className="btn sim-history-del" onClick={() => setConfirmDel(m.id)} aria-label={t('지우기', 'Delete')} title={t('지우기', 'Delete')}>
                          <Trash2 size={16} aria-hidden />
                        </button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </Modal>
      {view && (
        <ReplayView
          replay={view.replay}
          chat={view.f.chat}
          sideName={(s) => historySideName(view.f.meta, s, t)}
          flip={view.f.meta.kind === 'net' && !!view.f.meta.mine && boardFlipFor(view.replay.frames[0]?.game.config, view.f.meta.mine)}
          style={vars}
          onDownload={() => downloadPlayText(view.f, view.replay, lang === 'en' ? 'en' : 'ko', t)}
          onDownloadFile={() => downloadPlayFile(view.f)}
          onShare={view.f.record ? async () => replayUrl(await uploadReplay(view.f.record!, view.f.replay)) : undefined}
          onClose={() => setView(null)}
        />
      )}
    </>
  )
}
