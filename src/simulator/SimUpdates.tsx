import { useState } from 'react'
import { Megaphone, RefreshCw } from 'lucide-react'
import { Modal } from '../components/Modal'
import { showTopToast } from '../components/TopToast'
import { useT } from '../LangContext'
import { SIM_CHANGELOG } from '../data/simChangelog'
import { ChangelogList } from '../roster/components/AppInfoButton'
import { readLocalPref, writeLocalPref } from '../roster/localPrefs'
import { checkForUpdate } from '../pwaUpdate'
import '../roster/changelog.css'

/** 이 기기에서 마지막으로 본 시뮬레이터 업데이트 소식의 날짜 */
const SEEN_KEY = 'sim.changelog.seen'
const LATEST = SIM_CHANGELOG[0]?.date ?? ''

/**
 * 시뮬레이터 준비 화면 위쪽 줄: 업데이트 소식(새 소식이면 점)과 지금 바로 새 버전을 받는 '업데이트 확인' 버튼.
 * 시뮬레이터는 앱과 같은 서비스워커로 캐시되어 열어 둔 채로는 옛 버전일 수 있어서 손으로 받을 수 있게 둔다.
 */
export function SimUpdateBar() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(() => readLocalPref(SEEN_KEY))
  const [seenAtOpen, setSeenAtOpen] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const hasNew = seen === null || seen < LATEST

  const openNews = () => {
    setSeenAtOpen(seen)
    setOpen(true)
    writeLocalPref(SEEN_KEY, LATEST)
    setSeen(LATEST)
  }

  const check = async () => {
    setChecking(true)
    const result = await checkForUpdate()
    setChecking(false)
    const key = 'sim-update-check'
    if (result === 'updating') showTopToast({ key, lines: [t('새 버전을 받는 중이에요', 'Getting the new version'), t('다 받으면 화면이 저절로 다시 열려요.', 'The page reloads by itself when it is ready.')] })
    else if (result === 'latest') showTopToast({ key, lines: [t('이미 최신 버전이에요', 'You already have the latest version')] })
    else if (result === 'offline') showTopToast({ key, tone: 'warn', lines: [t('인터넷에 연결되어 있지 않아요', 'You are offline')] })
    else showTopToast({ key, tone: 'warn', lines: [t('업데이트를 확인하지 못했어요', 'Could not check for updates'), t('잠시 뒤 다시 눌러 주세요.', 'Please try again in a moment.')] })
  }

  return (
    <div className="sim-update-bar">
      <button type="button" className="btn sim-update-btn changelog-btn" onClick={openNews}>
        <Megaphone size={15} aria-hidden="true" />
        {t('업데이트 소식', "What's new")}
        {hasNew && <span className="changelog-btn-dot" aria-hidden="true" />}
      </button>
      <button type="button" className="btn sim-update-btn" onClick={() => void check()} disabled={checking}>
        <RefreshCw size={15} aria-hidden="true" className={checking ? 'sim-update-spin' : undefined} />
        {checking ? t('확인 중…', 'Checking…') : t('업데이트 확인', 'Check for update')}
      </button>
      {open && (
        <Modal title={t('시뮬레이터 업데이트 소식', 'Simulator updates')} onClose={() => setOpen(false)} className="modal-panel-app-info">
          <ChangelogList entries={SIM_CHANGELOG} seenBefore={seenAtOpen} />
        </Modal>
      )}
    </div>
  )
}
