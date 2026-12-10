import { useEffect, useRef, useState } from 'react'
import { toPng } from 'html-to-image'
import type { RaceData, Roster } from '../../types'
import { Modal } from './Modal'
import { RosterExportView, type ExportMode } from './RosterExportView'
import { SimulatorExportGuide } from './SimulatorExportGuide'
import { RosterShareModal } from './RosterShareModal'
import { Tmg1SeedModal } from './Tmg1SeedModal'
import { buildSimulatorExport } from '../rosterCalc'
import { useT } from '../../LangContext'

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

export function RosterExportButton({ race, roster }: { race: RaceData; roster: Roster }) {
  const [state, setState] = useState<ExportState | null>(null)
  const t = useT()
  const [guideOpen, setGuideOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [seedOpen, setSeedOpen] = useState(false)
  const nodeRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!state || state.phase !== 'generating') return
    const node = nodeRef.current
    if (!node) return
    let cancelled = false

    ;(async () => {
      try {
        await document.fonts?.ready
        const dataUrl = await toPng(node, { backgroundColor: '#0c0d12', pixelRatio: 2 })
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
        <span className="roster-icon roster-icon-export" aria-hidden="true" />
      </button>

      {state?.phase === 'choice' && (
        <Modal title={t('로스터 내보내기', 'Export Roster')} onClose={() => setState(null)}>
          <div className="roster-export-choice">
            <button
              type="button"
              className="roster-export-choice-option"
              onClick={() => {
                setState(null)
                setShareOpen(true)
              }}
            >
              <span className="roster-icon roster-export-choice-option-icon roster-icon-share" aria-hidden="true" />
              <span className="roster-export-choice-option-text">
                <span className="roster-export-choice-option-title">{t('로스터 링크 공유', 'Share roster link')}</span>
                <span className="roster-export-choice-option-desc">
                  {t('받은 사람이 열면 이 로스터가 그 사람의 앱에 자동으로 추가되는 링크를 만듭니다.', 'Creates a link that automatically adds this roster to the app of whoever opens it.')}
                </span>
              </span>
            </button>
            <button
              type="button"
              className="roster-export-choice-option"
              onClick={() => {
                setState(null)
                setSeedOpen(true)
              }}
            >
              <span className="roster-icon roster-export-choice-option-icon roster-icon-export-data" aria-hidden="true" />
              <span className="roster-export-choice-option-text">
                <span className="roster-export-choice-option-title">{t('다른 빌더용 시드', 'Seed for another builder')}</span>
                <span className="roster-export-choice-option-desc">
                  {t(
                    'scarmybuilder.kr 아미 빌더의 시드 가져오기에 붙여 넣을 TMG1 시드를 만듭니다.',
                    "Creates a TMG1 seed to paste into scarmybuilder.kr's Import seed.",
                  )}
                </span>
              </span>
            </button>
            <button type="button" className="roster-export-choice-option" onClick={() => startExport('detailed')}>
              <span className="roster-icon roster-export-choice-option-icon roster-icon-export-detailed" aria-hidden="true" />
              <span className="roster-export-choice-option-text">
                <span className="roster-export-choice-option-title">{t('상세 로스터', 'Detailed roster')}</span>
                <span className="roster-export-choice-option-desc">
                  {t('포함된 모든 진영/전술 카드와 유닛 카드의 상세 정보를 그대로 보여줍니다.', 'Shows the full details of every faction/tactical card and unit card in the roster.')}
                </span>
              </span>
            </button>
            <button type="button" className="roster-export-choice-option" onClick={() => startExport('simple')}>
              <span className="roster-icon roster-export-choice-option-icon roster-icon-export-simple" aria-hidden="true" />
              <span className="roster-export-choice-option-text">
                <span className="roster-export-choice-option-title">{t('간소화 로스터', 'Simple roster')}</span>
                <span className="roster-export-choice-option-desc">
                  {t('전술 카드 이름과, 유닛별로 선택한 업그레이드만 목록으로 보여줍니다.', 'Lists only the tactical card names and the upgrades chosen for each unit.')}
                </span>
              </span>
            </button>
            <div className="roster-export-choice-row">
              <button type="button" className="roster-export-choice-option" onClick={downloadSimulatorData}>
                <span className="roster-icon roster-export-choice-option-icon roster-icon-export-data" aria-hidden="true" />
                <span className="roster-export-choice-option-text">
                  <span className="roster-export-choice-option-title">{t('시뮬레이터 연동 데이터', 'Simulator data')}</span>
                  <span className="roster-export-choice-option-desc">
                    {t(
                      '유닛의 특성/태그/능력(무기 포함)/스쿼드 정보 전체, 베이스 크기(mm), 위치 변환 여부, 범위 표시기 가이드라인, 배치되는 토큰, 진영/전술 카드 정보를 JSON 파일로 내보냅니다.',
                      'Exports a JSON file with every unit’s traits, tags, abilities (including weapons), squad info, base size (mm), position-swap support, range indicator guidelines, deployed tokens, and faction/tactical card info.',
                    )}
                  </span>
                </span>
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
