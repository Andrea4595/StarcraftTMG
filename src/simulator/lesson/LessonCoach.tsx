/**
 * 단계별 튜토리얼 화면 조각: 장 고르기 창, '지금 할 일' 코치 상자, 장 끝 화면.
 * 게임 화면(SimulatorApp)은 이것들을 끼워 넣기만 한다.
 */
import { GraduationCap, Swords, X } from 'lucide-react'
import { Modal } from '../../components/Modal'
import { RuleRefButton } from '../../components/RuleRefButton'
import { useLang, useT } from '../../LangContext'
import type { Game } from '../../engine'
import { LESSONS, STAGES, type CoachLine, type Lesson } from './lessons'
import './lesson.css'

/** 튜토리얼 버튼을 누르면: 장 목록 + 연습 로스터로 AI와 한 판 */
export function LessonPicker({ onLesson, onPractice, onClose }: { onLesson: (l: Lesson) => void; onPractice: () => void; onClose: () => void }) {
  const t = useT()
  return (
    <Modal title={t('튜토리얼', 'Tutorial')} onClose={onClose} className="sim-lesson-modal">
      <p className="sim-lesson-lead">{t('스타크래프트 미니어처 게임이 처음이라면 1장부터 따라 해 보세요. 장마다 짧게 끝나요.', 'New to the game? Start with chapter 1. Each chapter is short.')}</p>
      <div className="sim-lesson-list">
        {LESSONS.map((l) => (
          <button key={l.id} type="button" className="sim-lesson-item" onClick={() => onLesson(l)}>
            <span className="sim-lesson-no">{l.no}</span>
            <span className="sim-lesson-body">
              <b>{t(`${l.no}장 · ${l.title.ko}`, `Chapter ${l.no} · ${l.title.en}`)}</b>
              <small>{t(l.summary.ko, l.summary.en)}</small>
            </span>
          </button>
        ))}
        <button type="button" className="sim-lesson-item is-practice" onClick={onPractice}>
          <span className="sim-lesson-no">
            <Swords size={16} aria-hidden />
          </span>
          <span className="sim-lesson-body">
            <b>{t('AI와 연습 한 판', 'Practice game vs AI')}</b>
            <small>{t('연습용 테란 로스터로 AI 저그와 끝까지 한 판 해요. 안내 없이 자유롭게.', 'A full game with a practice Terran roster against the AI Zerg, no guidance.')}</small>
          </span>
        </button>
      </div>
    </Modal>
  )
}

/** '지금 할 일' 상자: 진행 칸 + 한 줄 안내 + 규칙서 번호 */
export function LessonCoach({ lesson, line, onExit }: { lesson: Lesson; line: CoachLine; onExit: () => void }) {
  const t = useT()
  const { lang } = useLang()
  if (!line.ko) return null
  return (
    <div className="sim-lesson-coach" role="status" aria-live="polite">
      <div className="sim-lesson-coach-top">
        <GraduationCap size={16} aria-hidden className="sim-lesson-cap" />
        <b className="sim-lesson-coach-title">{t(`${lesson.no}장 · ${lesson.title.ko}`, `Ch. ${lesson.no} · ${lesson.title.en}`)}</b>
        <ol className="sim-lesson-stages" aria-label={t('진행', 'Progress')}>
          {STAGES.map((s, i) => (
            <li key={i} className={i < line.stage ? 'is-done' : i === line.stage ? 'is-on' : ''} title={t(s.ko, s.en)}>
              {t(s.ko, s.en)}
            </li>
          ))}
        </ol>
        <button type="button" className="sim-lesson-exit" aria-label={t('튜토리얼 그만하기', 'Quit tutorial')} title={t('튜토리얼 그만하기', 'Quit tutorial')} onClick={onExit}>
          <X size={16} aria-hidden />
        </button>
      </div>
      <p className="sim-lesson-now">
        <small>{t('지금 할 일', 'Now')}</small>
        {lang === 'en' ? line.en : line.ko} {line.ref && <RuleRefButton num={line.ref}>{line.ref}</RuleRefButton>}
      </p>
    </div>
  )
}

/** 장을 마친 화면 */
export function LessonEnd({ lesson, game, fought, onRetry, onNext, onPractice, onExit }: { lesson: Lesson; game: Game; fought: boolean; onRetry: () => void; onNext?: () => void; onPractice: () => void; onExit: () => void }) {
  const t = useT()
  const lost = (side: 'A' | 'B') => game.units.filter((u) => u.side === side).reduce((s, u) => s + ((u.maxModels ?? u.models.length) - u.models.length), 0)
  return (
    <div className="sim-center sim-lesson-end">
      <GraduationCap size={36} aria-hidden className="sim-lesson-cap" />
      <h2>{t(`${lesson.no}장 끝!`, `Chapter ${lesson.no} done!`)}</h2>
      <p>
        {t(
          `한 라운드가 이렇게 흘러가요. 이번 판: 승점 테란 ${game.vp.A} : 저그 ${game.vp.B}, 잃은 모형 테란 ${lost('A')}기 · 저그 ${lost('B')}기.`,
          `That is one round. This game: VP Terran ${game.vp.A} : Zerg ${game.vp.B}; models lost Terran ${lost('A')}, Zerg ${lost('B')}.`,
        )}
      </p>
      {!fought && (
        <p className="sim-lesson-note">
          {t('이번 판은 돌격이 닿지 않아 전투 단계가 없었어요. \'다시 하기\'로 한 번 더 해 보면 근접 공격도 볼 수 있어요.', 'No charge connected this time, so there was no Combat. Play again to see melee too.')}
        </p>
      )}
      <ol className="sim-lesson-recap">
        <li>{t('굴림 대결(2D6)로 1라운드 선공 마커를 정해요.', 'A 2D6 roll-off decides the round 1 First Player Marker.')} <RuleRefButton num="3.2">3.2</RuleRefButton></li>
        <li>{t('모든 유닛은 예비 병력에서 시작해, 보급품 한도 안에서 진입 경계로 전개해요.', 'Every unit starts in Reserves and deploys across the Entry Edge within the Supply limit.')} <RuleRefButton num="8.5.5">8.5.5</RuleRefButton></li>
        <li>{t('양쪽은 유닛을 하나씩 번갈아 활성화하고, 먼저 패스한 쪽이 다음 단계 선공 마커를 가져가요.', 'Players alternate one unit at a time; first to pass takes the next First Player Marker.')} <RuleRefButton num="8.2.1">8.2.1</RuleRefButton></li>
        <li>{t('공세 단계에 사격·돌격, 전투 단계에 교전 중인 유닛끼리 근접 공격해요.', 'Shoot and charge in Assault; Engaged units fight in Combat.')} <RuleRefButton num="8.6">8.6</RuleRefButton></li>
        <li>{t('득점 단계에 마커 점령을 정하고 임무 카드대로 승점을 받아요.', 'In Scoring, decide marker Control and gain VP as the mission says.')} <RuleRefButton num="8.9">8.9</RuleRefButton></li>
      </ol>
      <div className="sim-row">
        {onNext && (
          <button type="button" className="btn sim-primary" onClick={onNext}>
            {t('다음 장', 'Next chapter')}
          </button>
        )}
        <button type="button" className={`btn ${onNext ? '' : 'sim-primary'}`} onClick={onPractice}>
          {t('AI와 연습 한 판', 'Practice game vs AI')}
        </button>
        <button type="button" className="btn" onClick={onRetry}>
          {t('다시 하기', 'Play again')}
        </button>
        <button type="button" className="btn" onClick={onExit}>
          {t('처음 화면', 'Start screen')}
        </button>
      </div>
    </div>
  )
}
