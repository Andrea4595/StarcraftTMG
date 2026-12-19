import { useEffect, useRef, useState } from 'react'
import { toPng } from 'html-to-image'
import { Share2 } from 'lucide-react'
import type { RaceData, Roster } from '../../types'
import { Modal } from '../../components/Modal'
import { RosterExportView, type ExportMode } from './RosterExportView'
import { SimulatorExportGuide } from './SimulatorExportGuide'
import { RosterShareModal } from './RosterShareModal'
import { Tmg1SeedModal } from './Tmg1SeedModal'
import { RosterTextModal } from './RosterTextModal'
import '../rosterManage.css'
import { buildSimulatorExport } from '../rosterCalc'
import { useT } from '../../LangContext'

/** 받아 오지 못한 이미지 자리에 넣는 1x1 투명 PNG */
const TRANSPARENT_PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

type ExportState =
  | { phase: 'choice' }
  | { phase: 'generating'; mode: ExportMode }
  | { phase: 'ready'; mode: ExportMode; dataUrl: string }
  | { phase: 'error'; mode: ExportMode }

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'roster'
}

async function dataUrlToFile(dataUrl: string, fileName: string): Promise<File> {
  const res = await fetch(dataUrl)
  const blob = await res.blob()
  return new File([blob], fileName, { type: blob.type })
}

function downloadJson(data: unknown, fileName: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
}

/** 내보내기 방식 선택 모달의 정사각형 타일 하나 */
function ChoiceTile({ icon, title, desc, onClick }: { icon: string; title: string; desc: string; onClick: () => void }) {
  return (
    <button type="button" className="roster-export-choice-option roster-export-choice-tile" onClick={onClick}>
      <span className={`roster-icon roster-export-choice-option-icon ${icon}`} aria-hidden="true" />
      <span className="roster-export-choice-option-title">{title}</span>
      <span className="roster-export-choice-option-desc">{desc}</span>
    </button>
  )
}

export function RosterExportButton({ race, roster }: { race: RaceData; roster: Roster }) {
  const [state, setState] = useState<ExportState | null>(null)
  const t = useT()
  const [guideOpen, setGuideOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [seedOpen, setSeedOpen] = useState(false)
  const [textOpen, setTextOpen] = useState(false)
  const nodeRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!state || state.phase !== 'generating') return
    const node = nodeRef.current
    if (!node) return
    let cancelled = false

    ;(async () => {
      try {
        await document.fonts?.ready
        // 카드 그림을 못 받아 오면(CORS 등) 내보내기 전체가 실패하지 않도록 투명 그림으로 대신한다
        const dataUrl = await toPng(node, { backgroundColor: '#0c0d12', pixelRatio: 2, imagePlaceholder: TRANSPARENT_PIXEL })
        if (cancelled) return
        setState({ phase: 'ready', mode: state.mode, dataUrl })
      } catch (err) {
        console.error(err)
        if (!cancelled) setState({ phase: 'error', mode: state.mode })
      }
    })()

    return () => {
      cancelled = true
    }
  }, [state])

  const startExport = (mode: ExportMode) => setState({ phase: 'generating', mode })

  const downloadImage = async (dataUrl: string, mode: ExportMode) => {
    const fileName = `${sanitizeFileName(roster.name)}-${mode === 'detailed' ? t('상세', 'detailed') : t('간소화', 'simple')}.png`
    const file = await dataUrlToFile(dataUrl, fileName)
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    a.click()
    URL.revokeObjectURL(url)
  }

  const shareImage = async (dataUrl: string, mode: ExportMode) => {
    const fileName = `${sanitizeFileName(roster.name)}-${mode === 'detailed' ? t('상세', 'detailed') : t('간소화', 'simple')}.png`
    const file = await dataUrlToFile(dataUrl, fileName)
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: roster.name })
      }
    } catch (err) {
      // 사용자가 공유 시트를 취소한 경우 등은 조용히 무시한다
      if ((err as Error)?.name !== 'AbortError') console.error(err)
    }
  }

  const downloadSimulatorData = () => {
    const data = buildSimulatorExport(race, roster)
    downloadJson(data, `${sanitizeFileName(roster.name)}-${t('시뮬레이터', 'simulator')}.json`)
    setState(null)
  }

  const canShareFiles =
    typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && typeof navigator.share === 'function'

  return (
    <>
      <button
        type="button"
        className="btn roster-export-btn roster-icon-btn"
        onClick={() => setState({ phase: 'choice' })}
        aria-label={t('내보내기', 'Export')}
        title={t('내보내기', 'Export')}
      >
        <Share2 size={17} aria-hidden="true" />
      </button>

      {state?.phase === 'choice' && (
        <Modal title={t('로스터 내보내기', 'Export Roster')} onClose={() => setState(null)} className="modal-panel-narrow">
          <div className="roster-export-choice roster-export-choice-3-2">
            <ChoiceTile
              icon="roster-icon-export-text"
              title={t('텍스트', 'Text')}
              desc={t('메신저에 붙여 넣을 글자 목록', 'A plain list to paste in a chat')}
              onClick={() => {
                setState(null)
                setTextOpen(true)
              }}
            />
            <ChoiceTile
              icon="roster-icon-export-simple"
              title={t('간소화 로스터', 'Simple roster')}
              desc={t('카드·업그레이드 목록 이미지', 'Image listing cards and upgrades')}
              onClick={() => startExport('simple')}
            />
            <ChoiceTile
              icon="roster-icon-export-detailed"
              title={t('상세 로스터', 'Detailed roster')}
              desc={t('모든 카드의 상세 정보 이미지', 'Image with full card details')}
              onClick={() => startExport('detailed')}
            />
            <ChoiceTile
              icon="roster-icon-share"
              title={t('로스터 링크 공유', 'Share roster link')}
              desc={t('열면 이 로스터가 앱에 추가되는 링크', 'A link that adds this roster to the app')}
              onClick={() => {
                setState(null)
                setShareOpen(true)
              }}
            />
            <ChoiceTile
              icon="roster-icon-export-seed"
              title={t('다른 빌더용 시드', 'Seed for another builder')}
              desc={t('scarmybuilder.kr에 붙여 넣을 시드', 'A seed to paste into scarmybuilder.kr')}
              onClick={() => {
                setState(null)
                setSeedOpen(true)
              }}
            />
            <div className="roster-export-choice-row">
              <button type="button" className="roster-export-choice-option roster-export-choice-minor" onClick={downloadSimulatorData}>
                <span className="roster-icon roster-export-choice-option-icon roster-icon-export-data" aria-hidden="true" />
                <span className="roster-export-choice-option-title">{t('시뮬레이터 연동 데이터', 'Simulator data')}</span>
              </button>
              <button
                type="button"
                className="roster-export-guide-btn"
                onClick={() => setGuideOpen(true)}
                aria-label={t('시뮬레이터 연동 데이터 안내', 'About simulator data')}
                title={t('시뮬레이터 연동 데이터 안내', 'About simulator data')}
              >
                /
              </button>
            </div>
          </div>
        </Modal>
      )}

      {shareOpen && <RosterShareModal roster={roster} onClose={() => setShareOpen(false)} />}

      {textOpen && <RosterTextModal race={race} roster={roster} onClose={() => setTextOpen(false)} />}

      {seedOpen && <Tmg1SeedModal race={race} roster={roster} onClose={() => setSeedOpen(false)} />}

      {guideOpen && (
        <Modal title={t('시뮬레이터 연동 데이터 안내', 'About Simulator Data')} onClose={() => setGuideOpen(false)} className="modal-panel-guide">
          <SimulatorExportGuide />
        </Modal>
      )}

      {state?.phase === 'generating' && (
        <Modal title={t('로스터 내보내기', 'Export Roster')} onClose={() => setState(null)}>
          <div className="roster-export-status">{t('이미지를 생성하는 중입니다...', 'Generating image...')}</div>
        </Modal>
      )}

      {state?.phase === 'error' && (
        <Modal title={t('로스터 내보내기', 'Export Roster')} onClose={() => setState(null)}>
          <div className="roster-export-status roster-export-status-error">
            {t('이미지 생성에 실패했습니다. 다시 시도해주세요.', 'Failed to generate the image. Please try again.')}
          </div>
        </Modal>
      )}

      {state?.phase === 'ready' && (
        <Modal title={t('로스터 내보내기', 'Export Roster')} onClose={() => setState(null)}>
          <div className="roster-export-result">
            <img className="roster-export-result-img" src={state.dataUrl} alt={t(`${roster.name} 로스터`, `${roster.name} roster`)} />
            <div className="roster-export-result-actions">
              <button type="button" className="btn" onClick={() => downloadImage(state.dataUrl, state.mode)}>
                {t('다운로드', 'Download')}
              </button>
              {canShareFiles && (
                <button type="button" className="btn" onClick={() => shareImage(state.dataUrl, state.mode)}>
                  {t('공유', 'Share')}
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {state?.phase === 'generating' && (
        <div className="roster-export-offscreen">
          <div ref={nodeRef}>
            <RosterExportView race={race} roster={roster} mode={state.mode} />
          </div>
        </div>
      )}
    </>
  )
}
