import { useEffect, useRef, useState } from 'react'
import type { RaceData } from '../../types'
import { useT } from '../../LangContext'
import { raceNameLabel } from '../../components/card/gameTerms'
import { Modal } from '../../components/Modal'
import { showTopToast } from '../../components/TopToast'
import { raceModelKinds, type OwnedCounts } from '../ownedModels'
import { useOwnedModels } from '../ownedModelsStore'
import { buildOwnedModelsUrl, clearOwnedHash, decodeOwnedCounts, readOwnedHash } from '../ownedModelsShare'
import { CopyShareBox } from './CopyShareBox'
import { terran } from '../../data/terran'
import { zerg } from '../../data/zerg'
import { protoss } from '../../data/protoss'

const RACES: RaceData[] = [terran, zerg, protoss]

/** 종족마다 적어 둔 모형 종류 수와 모형 개수 합. 아무것도 적지 않은 종족은 뺀다 */
function raceTotals(counts: OwnedCounts) {
  return RACES.flatMap((race) => {
    const kinds = raceModelKinds(race).filter((k) => k.id in counts)
    const models = kinds.reduce((sum, k) => sum + (counts[k.id] ?? 0), 0)
    return kinds.length > 0 ? [{ race, kinds: kinds.length, models }] : []
  })
}

function TotalsList({ counts }: { counts: OwnedCounts }) {
  const t = useT()
  const totals = raceTotals(counts)
  if (totals.length === 0) return <p className="owned-models-link-empty">{t('적어 둔 보유 모형이 없어요.', 'No owned models entered.')}</p>
  return (
    <ul className="owned-models-link-totals">
      {totals.map(({ race, kinds, models }) => (
        <li key={race.id}>
          <b>{t(raceNameLabel(race.name, 'ko'), race.name)}</b>{' '}
          {t(`${kinds}종 · 모형 ${models}개`, `${kinds} kinds · ${models} models`)}
        </li>
      ))}
    </ul>
  )
}

/** 보유 모형 창의 '링크로 내보내기': 모든 종족의 보유 수를 담은 링크를 보여 주고 복사·공유하게 한다 */
export function OwnedModelsExportModal({ onClose }: { onClose: () => void }) {
  const t = useT()
  const { counts } = useOwnedModels()
  const url = buildOwnedModelsUrl(counts)
  return (
    <Modal title={t('보유 모형 링크', 'Owned Models Link')} onClose={onClose} className="modal-panel-narrow">
      <div className="roster-share">
        <TotalsList counts={counts} />
        <CopyShareBox
          desc={t(
            '모든 종족의 보유 모형 수를 담은 링크예요. 다른 기기에서 열면 그 값으로 바꿀 수 있고, Claude에게 넘겨 로스터 분석에 쓸 수도 있어요.',
            'This link holds your owned model counts for every race. Open it on another device to load them, or hand it to Claude for roster analysis.',
          )}
          value={url}
          copyLabel={t('링크 복사', 'Copy link')}
          share={{ title: t('보유 모형', 'Owned models'), asUrl: true }}
        />
      </div>
    </Modal>
  )
}

/**
 * 보유 모형 링크(#owned=...)로 앱을 열었을 때, 링크의 값으로 내 보유 모형을 바꿀지 묻는다.
 * 해시는 바로 지워서 새로고침해도 다시 묻지 않게 한다
 */
export function OwnedModelsLinkImport() {
  const t = useT()
  const { counts, replaceCounts } = useOwnedModels()
  const [incoming, setIncoming] = useState<OwnedCounts | 'error' | null>(null)
  const handledRef = useRef(false)

  useEffect(() => {
    if (handledRef.current) return
    handledRef.current = true
    const encoded = readOwnedHash()
    if (!encoded) return
    clearOwnedHash()
    try {
      setIncoming(decodeOwnedCounts(encoded))
    } catch (err) {
      console.error(err)
      setIncoming('error')
    }
  }, [])

  if (!incoming) return null
  const close = () => setIncoming(null)
  if (incoming === 'error') {
    return (
      <Modal title={t('보유 모형 링크', 'Owned Models Link')} onClose={close} className="modal-panel-narrow">
        <div className="roster-export-status roster-export-status-error">
          {t('링크가 올바르지 않아 보유 모형을 읽지 못했습니다.', 'This link is invalid, so the owned models could not be read.')}
        </div>
      </Modal>
    )
  }

  const keys = new Set([...Object.keys(incoming), ...Object.keys(counts)])
  const changed = [...keys].filter((k) => (incoming[k] ?? null) !== (counts[k] ?? null)).length
  return (
    <Modal title={t('보유 모형 링크', 'Owned Models Link')} onClose={close} className="modal-panel-narrow">
      <div className="roster-share">
        <p className="roster-share-desc">{t('링크에 담긴 보유 모형', 'Owned models in this link')}</p>
        <TotalsList counts={incoming} />
        <p className="roster-share-desc">
          {changed === 0
            ? t('지금 적어 둔 보유 모형과 같아요.', 'Same as your current owned models.')
            : t(
                `이 값으로 바꾸면 지금 적어 둔 보유 모형 중 ${changed}종이 바뀌어요. 모든 로스터가 같이 씁니다.`,
                `Using these changes ${changed} of your current counts. All rosters share them.`,
              )}
        </p>
        <div className="roster-export-result-actions">
          <button type="button" className="btn" onClick={close}>
            {t('그대로 두기', 'Keep mine')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={changed === 0}
            onClick={() => {
              replaceCounts(incoming)
              close()
              showTopToast({ lines: [t('보유 모형을 링크의 값으로 바꿨어요.', 'Owned models replaced with the link’s counts.')] })
            }}
          >
            {t('이 값으로 바꾸기', 'Use these counts')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
