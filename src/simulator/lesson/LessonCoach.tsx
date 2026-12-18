/**
 * 단계별 튜토리얼 화면 조각: 장 고르기 창, '지금 할 일' 코치 상자, 장 끝 화면.
 * 게임 화면(SimulatorApp)은 이것들을 끼워 넣기만 한다.
 */
import { Fragment } from 'react'
import { GraduationCap, Play, Swords, X } from 'lucide-react'
import { Modal } from '../../components/Modal'
import { RuleRefButton } from '../../components/RuleRefButton'
import { useLang, useT } from '../../LangContext'
import type { Game, Phase } from '../../engine'
import { type CoachLine, type Lesson } from './lessons'
import { LESSONS, PARTS } from './registry'
import './lesson.css'

/** 키워드 장(11장) 항목은 언어마다 열쇠가 달라요: '11:HIDDEN' → 한국어 '11:은신 - HIDDEN' */
const KEYWORD_KO: Record<string, string> = { HIDDEN: '은신', BURROWED: '잠복', FLYING: '공중' }
function LessonRef({ refNum }: { refNum: string }) {
  const { lang } = useLang()
  const kw = /^11:(.+)$/.exec(refNum)?.[1]
  if (!kw) return <RuleRefButton num={refNum}>{refNum}</RuleRefButton>
  const ko = KEYWORD_KO[kw] ?? kw
  return <RuleRefButton num={lang === 'en' ? refNum : `11:${ko} - ${kw}`}>{lang === 'en' ? `11 ${kw}` : `11장 ${ko}`}</RuleRefButton>
}

/** 튜토리얼 버튼을 누르면: 장 목록 + 연습 로스터로 AI와 한 판 */
export function LessonPicker({ onLesson, onPractice, onClose }: { onLesson: (l: Lesson) => void; onPractice: () => void; onClose: () => void }) {
  const t = useT()
  return (
    <Modal title={t('튜토리얼', 'Tutorial')} onClose={onClose} className="sim-lesson-modal">
      <p className="sim-lesson-lead">{t('스타크래프트 미니어처 게임이 처음이라면 1장부터 따라 해 보세요. 장마다 짧게 끝나요.', 'New to the game? Start with chapter 1. Each chapter is short.')}</p>
      <div className="sim-lesson-list">
        {LESSONS.map((l, i) => (
          <Fragment key={l.id}>
          {LESSONS[i - 1]?.part !== l.part && <h4 className="sim-lesson-part">{t(PARTS[l.part].ko, PARTS[l.part].en)}</h4>}
          <button type="button" className="sim-lesson-item" onClick={() => onLesson(l)}>
            <span className="sim-lesson-no">{l.no}</span>
            <span className="sim-lesson-body">
              <b>{t(`${l.no}장 · ${l.title.ko}`, `Chapter ${l.no} · ${l.title.en}`)}</b>
              <small>{t(l.summary.ko, l.summary.en)}</small>
            </span>
          </button>
          </Fragment>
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

/** 코치 상자: 지금 배우는 것 (진행 칸 이름) + 짧은 설명 + 할 일 한 줄 + 규칙서 번호 */
export function LessonCoach({ lesson, line, onExit, action }: { lesson: Lesson; line: CoachLine; onExit: () => void; action?: { label: string; onClick: () => void } }) {
  const t = useT()
  const { lang } = useLang()
  if (!line.ko && !line.do) return null
  const stage = lesson.stages[Math.min(line.stage, lesson.stages.length - 1)]
  const text = lang === 'en' ? line.en : line.ko
  return (
    <div className="sim-lesson-coach" role="status" aria-live="polite">
      <div className="sim-lesson-coach-top">
        <GraduationCap size={16} aria-hidden className="sim-lesson-cap" />
        <b className="sim-lesson-coach-title">{t(`${lesson.no}장 · ${lesson.title.ko}`, `Ch. ${lesson.no} · ${lesson.title.en}`)}</b>
        <span className="sim-lesson-step" aria-label={t('진행', 'Progress')}>
          {lesson.stages.map((_, i) => (
            <i key={i} className={i < line.stage ? 'is-done' : i === line.stage ? 'is-on' : ''} />
          ))}
        </span>
        <button type="button" className="sim-lesson-exit" aria-label={t('튜토리얼 그만하기', 'Quit tutorial')} title={t('튜토리얼 그만하기', 'Quit tutorial')} onClick={onExit}>
          <X size={16} aria-hidden />
        </button>
      </div>
      <p className="sim-lesson-topic">
        <small>{t('배우는 것', 'Learning')}</small> {t(stage.ko, stage.en)}
      </p>
      {text && (
        <p className="sim-lesson-now">
          {text} {!line.do && line.ref && <LessonRef refNum={line.ref} />}
        </p>
      )}
      {line.do && (
        <p className="sim-lesson-do">
          <Play size={12} aria-hidden /> {t(line.do.ko, line.do.en)} {line.ref && <LessonRef refNum={line.ref} />}
        </p>
      )}
      {action && (
        <div className="sim-lesson-action">
          <button type="button" className="btn sim-primary" onClick={action.onClick}>
            {action.label} →
          </button>
        </div>
      )}
    </div>
  )
}

/** 장을 시작하기 전: 이 장에서 배울 것 */
export function LessonIntro({ lesson, onStart, onExit }: { lesson: Lesson; onStart: () => void; onExit: () => void }) {
  const t = useT()
  return (
    <div className="sim-center sim-lesson-end sim-lesson-intro">
      <GraduationCap size={36} aria-hidden className="sim-lesson-cap" />
      <h2>{t(`${lesson.no}장 · ${lesson.title.ko}`, `Chapter ${lesson.no} · ${lesson.title.en}`)}</h2>
      <p className="sim-lesson-intro-lead">{t('이 장에서 배울 것', 'In this chapter')}</p>
      <ol className="sim-lesson-recap">
        {lesson.goals.map((r, i) => (
          <li key={i}>{t(r.ko, r.en)}</li>
        ))}
      </ol>
      <div className="sim-row">
        <button type="button" className="btn sim-primary" onClick={onStart}>
          {t('시작', 'Start')}
        </button>
        <button type="button" className="btn" onClick={onExit}>
          {t('처음 화면', 'Start screen')}
        </button>
      </div>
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
      {lesson.id === 'basics' && (
      <p>
        {t(
          `한 라운드가 이렇게 흘러가요. 이번 판: 승점 테란 ${game.vp.A} : 저그 ${game.vp.B}, 잃은 모형 테란 ${lost('A')}기 · 저그 ${lost('B')}기.`,
          `That is one round. This game: VP Terran ${game.vp.A} : Zerg ${game.vp.B}; models lost Terran ${lost('A')}, Zerg ${lost('B')}.`,
        )}
      </p>
      )}
      {!fought && lesson.id === 'basics' && (
        <p className="sim-lesson-note">
          {t('이번 판은 돌격이 닿지 않아 전투 단계가 없었어요. \'다시 하기\'로 한 번 더 해 보면 근접 공격도 볼 수 있어요.', 'No charge connected this time, so there was no Combat. Play again to see melee too.')}
        </p>
      )}
      <ol className="sim-lesson-recap">
        {lesson.recap.map((r, i) => (
          <li key={i}>
            {t(r.ko, r.en)} <LessonRef refNum={r.ref} />
          </li>
        ))}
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

/** 단계가 바뀔 때: 지난 단계 끝 → 이번 단계에서 하는 일, 누가 먼저 하는지 */
const PHASE_NAME: Record<string, [string, string]> = {
  movement: ['이동 단계', 'Movement Phase'],
  assault: ['공세 단계', 'Assault Phase'],
  combat: ['전투 단계', 'Combat Phase'],
  control: ['득점 단계', 'Scoring Phase'],
  vp: ['득점 단계', 'Scoring Phase'],
}
const PHASE_DOES: Record<string, [string, string]> = {
  movement: ['유닛을 하나씩 번갈아 전개·이동해요.', 'Take turns to deploy and move units.'],
  assault: ['유닛마다 사격이나 돌격을 해요.', 'Each unit shoots or charges.'],
  combat: ['서로 붙어 있는(교전 중인) 유닛만 근접 공격을 해요. 그런 유닛이 없으면 바로 넘어가요.', 'Only units in contact (Engaged) fight in melee. With none, it ends at once.'],
  control: ['라운드 끝: 마커 점령을 정하고 임무 카드대로 승점을 받아요.', 'Round end: decide marker Control, then score VP by the mission card.'],
}
export function PhaseNote({ game, from, to, onClose }: { game: Game; from: Phase; to: Phase; onClose: () => void }) {
  const t = useT()
  const name = (p: string) => PHASE_NAME[p] ?? [p, p]
  const roundEnd = to === 'movement'
  const first = game.config.players[game.firstPlayer]?.name ?? game.firstPlayer
  const does = PHASE_DOES[to]
  return (
    <Modal title={roundEnd ? t('라운드 끝', 'Round over') : t(`${name(from)[0]} 끝`, `${name(from)[1]} over`)} onClose={onClose} className="sim-lesson-modal">
      <p className="sim-lesson-phase-next">
        → <b>{t(name(to)[0], name(to)[1])}</b>
      </p>
      {does && <p>{t(does[0], does[1])}</p>}
      {(to === 'assault' || to === 'combat' || roundEnd) && (
        <p className="sim-lesson-note">
          {to === 'assault'
            ? t(`이동 단계에서 먼저 패스한 ${first}가 먼저 해요.`, `${first} passed first in Movement, so ${first} goes first.`)
            : t(`${first}가 먼저 해요.`, `${first} goes first.`)}
        </p>
      )}
      <div className="sim-row">
        <button type="button" className="btn sim-primary" onClick={onClose}>
          {t('계속', 'Continue')}
        </button>
      </div>
    </Modal>
  )
}
