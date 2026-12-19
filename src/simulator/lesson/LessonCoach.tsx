/**
 * 단계별 튜토리얼 화면 조각: 장 고르기 창, '지금 할 일' 코치 상자, 장 끝 화면.
 * 게임 화면(SimulatorApp)은 이것들을 끼워 넣기만 한다.
 */
import { Fragment, useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { BookOpen, GraduationCap, Play, Swords, X } from 'lucide-react'
import { RulebookModal } from '../../components/RulebookModal'
import { Modal, useModalLayer } from '../../components/Modal'
import { RuleRefButton } from '../../components/RuleRefButton'
import { useLang, useT } from '../../LangContext'
import type { Game, Phase } from '../../engine'
import { DiceLadder } from '../DiceLadder'
import { DieFace } from '../../components/DieFace'
import { summaryLadder, type CoachLine, type Lesson } from './lessons'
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

/** 마지막 장: 대본 없이 AI와 한 판 (Lesson이 아니라 연습 게임) */
export const PRACTICE_NO = LESSONS.length + 1

/** 실전 장을 시작하기 전 */
export function PracticeIntro({ onStart, onExit }: { onStart: () => void; onExit: () => void }) {
  const t = useT()
  const goals = [
    { ko: '대본 없이 진짜 게임이에요. 연습용 테란 로스터로 AI 저그와 최전선 임무를 끝까지 해요.', en: 'A real game with no script: a practice Terran roster against the AI Zerg, Frontlines mission, to the end.' },
    { ko: '무엇을 할지 모르겠으면 \'추천\' 버튼을 눌러 보세요.', en: 'Not sure what to do? Press the Suggest button.' },
    { ko: '반응형 능력은 쓸 수 있는 순간마다 시뮬레이터가 물어봐요.', en: 'The simulator asks whenever a Reaction can be used.' },
    { ko: '규칙이 궁금하면 화면의 규칙 번호를 눌러 룰북을 바로 볼 수 있어요.', en: 'Tap any rule number on screen to open the rulebook there.' },
  ]
  return (
    <div className="sim-center sim-lesson-end sim-lesson-intro">
      <Swords size={36} aria-hidden className="sim-lesson-cap" />
      <h2>{t(`${PRACTICE_NO}장 · AI와 실전 한 판`, `Chapter ${PRACTICE_NO} · A real game vs AI`)}</h2>
      <p className="sim-lesson-intro-lead">{t('이 장에서는', 'In this chapter')}</p>
      <ol className="sim-lesson-recap">
        {goals.map((r, i) => (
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

/** 튜토리얼 버튼을 누르면: 장 목록 + 실전 장 + 룰북 */
export function LessonPicker({ onLesson, onPractice, onClose }: { onLesson: (l: Lesson) => void; onPractice: () => void; onClose: () => void }) {
  const t = useT()
  const [book, setBook] = useState(false)
  return (
    <Modal title={t('튜토리얼', 'Tutorial')} onClose={onClose} className="sim-lesson-modal">
      <p className="sim-lesson-lead">{t('스타크래프트 미니어처 게임이 처음이라면 1장부터 따라 해 보세요. 네 장으로 게임의 감을 잡고, 5장에서 AI와 실전 한 판을 해요. 나머지 규칙은 룰북에서 익혀요.', 'New to the game? Start with chapter 1. Four short chapters give you the feel, chapter 5 is a real game against the AI. Learn the rest from the rulebook.')}</p>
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
        <h4 className="sim-lesson-part">{t('실전', 'For real')}</h4>
        <button type="button" className="sim-lesson-item" onClick={onPractice}>
          <span className="sim-lesson-no">{PRACTICE_NO}</span>
          <span className="sim-lesson-body">
            <b>{t(`${PRACTICE_NO}장 · AI와 실전 한 판`, `Chapter ${PRACTICE_NO} · A real game vs AI`)}</b>
            <small>{t('연습용 테란 로스터로 AI 저그와 끝까지 한 판 해요. 대본 없이 자유롭게.', 'A full game with a practice Terran roster against the AI Zerg, no script.')}</small>
          </span>
        </button>
        <h4 className="sim-lesson-part">{t('그다음', 'Then')}</h4>
        <button type="button" className="sim-lesson-item is-practice" onClick={() => setBook(true)}>
          <span className="sim-lesson-no">
            <BookOpen size={16} aria-hidden />
          </span>
          <span className="sim-lesson-body">
            <b>{t('룰북 읽기', 'Read the rulebook')}</b>
            <small>{t('나머지 규칙은 룰북에서 차례대로 익혀요. 처음부터 다음 항목으로 넘기며 읽을 수 있어요.', 'Learn the remaining rules from the rulebook, section by section.')}</small>
          </span>
        </button>
      </div>
      {book && <RulebookModal sectionKey="1" onClose={() => setBook(false)} />}
    </Modal>
  )
}

/** 코치 상자: 지금 배우는 것 (진행 칸 이름) + 짧은 설명 + 할 일 한 줄 + 규칙서 번호 */
export function LessonCoach({
  lesson,
  line,
  onExit,
  action,
  compact,
  onReopen,
}: {
  lesson: Lesson
  line: CoachLine
  onExit: () => void
  action?: { label: string; onClick: () => void }
  /** 설명 글은 가운데 카드(LessonCard)로 보여 주고, 여기엔 배우는 것과 누를 것만 */
  compact?: boolean
  /** 가운데 카드 다시 보기 */
  onReopen?: () => void
}) {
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
      {text && !compact && (
        <p className="sim-lesson-now">
          {text} {!line.do && line.ref && <LessonRef refNum={line.ref} />}
        </p>
      )}
      {line.do && (
        <p className="sim-lesson-do">
          <Play size={12} aria-hidden /> {t(line.do.ko, line.do.en)} {line.ref && <LessonRef refNum={line.ref} />}
        </p>
      )}
      {compact && text && onReopen && (
        <button type="button" className="sim-lesson-reopen" onClick={onReopen}>
          {t('설명 다시 보기', 'Show the explanation again')}
        </button>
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
  const [book, setBook] = useState(false)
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
      {!onNext && (
        <p className="sim-lesson-finale">
          {t(
            `이제 게임의 감은 다 잡았어요! ${PRACTICE_NO}장에서 AI와 실전 한 판을 해 봐요. 시뮬레이터가 할 수 있는 행동과 쓸 수 있는 능력을 그때그때 알려 줘요.`,
            `You have the feel of the game now! In chapter ${PRACTICE_NO}, play a real game against the AI. The simulator shows what you can do and which abilities are usable at each moment.`,
          )}
        </p>
      )}
      <div className="sim-row">
        <button type="button" className="btn sim-primary" onClick={onNext ?? onPractice}>
          {onNext ? t('다음 장', 'Next chapter') : t(`${PRACTICE_NO}장 · AI와 실전 한 판`, `Chapter ${PRACTICE_NO} · Real game vs AI`)}
        </button>
        {!onNext && (
          <button type="button" className="btn" onClick={() => setBook(true)}>
            <BookOpen size={14} aria-hidden /> {t('룰북 읽기', 'Read the rulebook')}
          </button>
        )}
        <button type="button" className="btn" onClick={onRetry}>
          {t('다시 하기', 'Play again')}
        </button>
        <button type="button" className="btn" onClick={onExit}>
          {t('처음 화면', 'Start screen')}
        </button>
      </div>
      {book && <RulebookModal sectionKey="1" onClose={() => setBook(false)} />}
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
/** 튜토리얼 가운데 카드: 판 위 가운데에 떠서 설명 한 토막을 보여 주고, 버튼 하나로 넘어간다 (Esc = 버튼, 정해 둔 장면이면 Esc 없음) */
function LessonCardShell({ head, children, button, onButton, esc }: { head: ReactNode; children: ReactNode; button: string; onButton: () => void; esc: boolean }) {
  const zIndex = useModalLayer(esc ? onButton : noop)
  const spot = useCardSpot()
  const cls = spot?.at === 'side' ? ' is-side' : spot?.at === 'below' ? ' is-below' : ''
  const pos = spot?.at === 'side' ? { paddingTop: spot.top, paddingLeft: spot.left } : spot?.at === 'below' ? { paddingTop: spot.top } : {}
  return (
    <div className={`sim-lcard-back${cls}`} style={{ zIndex, ...pos }}>
      <section className="sim-lcard" role="dialog" aria-modal="true">
        <header className="sim-lcard-head">{head}</header>
        <div className="sim-lcard-body">{children}</div>
        <footer className="sim-lcard-foot">
          <button type="button" className="btn sim-primary sim-lcard-btn" onClick={onButton} autoFocus>
            {button} →
          </button>
        </footer>
      </section>
    </div>
  )
}
const noop = () => {}
/** 받침 따라 이/가: 테란이, 저그가 */
const iGa = (w: string) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return w + (c >= 0 && c < 11172 && c % 28 ? '이' : '가') }

/** 카드를 판 밖에 띄운다 (쓰러진 모형·피해를 보면서 읽게, 사용자 2026-12-19: PC에서 카드가 쓰러진 유닛을 가림).
 * 판 오른쪽에 카드 너비만큼 자리가 있으면 판 옆(PC·가로 태블릿), 아니면 판 아래(폰·세로 태블릿), 둘 다 안 되면 가운데 */
type CardSpot = { at: 'side'; top: number; left: number } | { at: 'below'; top: number } | null
/** 판 옆에 띄울 때 카드의 최소 너비 (좁으면 카드가 그 너비로 줄어든다, 가로 태블릿 1024px) */
const SIDE_MIN_W = 360
const GAP = 16
function useCardSpot(): CardSpot {
  const [spot, setSpot] = useState<CardSpot>(null)
  useLayoutEffect(() => {
    const measure = () => {
      const b = document.querySelector('svg.sim-board')?.getBoundingClientRect()
      const W = window.innerWidth
      const H = window.innerHeight
      if (!b || b.bottom <= 0 || b.top >= H) return setSpot(null)
      if (W - b.right - GAP * 2 >= SIDE_MIN_W) return setSpot({ at: 'side', top: Math.max(GAP, Math.round(b.top)), left: Math.round(b.right + GAP) })
      if (b.bottom < H * 0.6) return setSpot({ at: 'below', top: Math.round(b.bottom + 8) })
      setSpot(null)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  return spot
}

/** 코치 설명 한 토막 (새 설명이 나올 때마다 가운데에) */
type CardProps = { lesson: Lesson; line: CoachLine; button?: string; onButton: () => void; esc: boolean }
export function LessonCard(p: CardProps) {
  // 새 설명마다 돌격 주사위를 다시 굴린다
  return <LessonCardInner key={`${p.line.stage}:${p.line.ko}`} {...p} />
}
const CHARGE_ROLL_MS = 750
function LessonCardInner({ lesson, line, button, onButton, esc }: CardProps) {
  const t = useT()
  const stage = lesson.stages[Math.min(line.stage, lesson.stages.length - 1)]
  /** 돌격 굴림: idle(아직) → rolling → done */
  const [roll, setRoll] = useState<'idle' | 'rolling' | 'done'>(line.charge ? 'idle' : 'done')
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (roll !== 'rolling') return
    const iv = window.setInterval(() => setTick((x) => x + 1), 80)
    const to = window.setTimeout(() => setRoll('done'), CHARGE_ROLL_MS)
    return () => {
      window.clearInterval(iv)
      window.clearTimeout(to)
    }
  }, [roll])
  const rolled = roll === 'done'
  const ch = line.charge
  return (
    <LessonCardShell
      esc={esc}
      button={rolled ? (button ?? t('알겠어요', 'Got it')) : t('주사위 굴리기', 'Roll the die')}
      onButton={rolled ? onButton : () => roll === 'idle' && setRoll('rolling')}
      head={
        <>
          <GraduationCap size={15} aria-hidden className="sim-lesson-cap" />
          <span className="sim-lcard-kicker">{t(`${lesson.no}장 · ${lesson.title.ko}`, `Ch. ${lesson.no} · ${lesson.title.en}`)}</span>
          <span className="sim-lesson-step" aria-hidden>
            {lesson.stages.map((_, i) => (
              <i key={i} className={i < line.stage ? 'is-done' : i === line.stage ? 'is-on' : ''} />
            ))}
          </span>
        </>
      }
    >
      <h3 className="sim-lcard-title">{t(stage.ko, stage.en)}</h3>
      {ch && (
        <div className="sim-lcard-dice">
          <span className="sim-lcard-dice-what">{t('돌격 굴림', 'Charge roll')}</span>
          <span className="sim-lcard-charge">
            <span className={`sim-die${roll === 'rolling' ? ' is-rolling' : ''}${roll === 'idle' ? ' is-idle' : ''}`}>
              <DieFace value={roll === 'rolling' ? ((tick * 5) % 6) + 1 : rolled ? ch.die : 1} />
            </span>
            {rolled ? (
              <span>
                {t(`주사위 ${ch.die} + 속도 ${ch.speed} = `, `${ch.die} + Speed ${ch.speed} = `)}
                <b>{ch.die + ch.speed}″</b>
                {t(` · 필요 약 ${ch.need}″ → `, ` · need ~${ch.need}″ → `)}
                <b className={ch.die + ch.speed >= ch.need ? 'sim-lcard-ok' : 'sim-lcard-dice-dmg'}>
                  {ch.die + ch.speed >= ch.need ? t('닿음', 'reached') : t('못 닿음', 'short')}
                </b>
              </span>
            ) : (
              <span>
                {t(`주사위 ? + 속도 ${ch.speed} · 필요 약 ${ch.need}″ → `, `? + Speed ${ch.speed} · need ~${ch.need}″ → `)}
                <b>{t(`${Math.max(1, Math.ceil(ch.need - ch.speed))} 이상이면 닿아요`, `${Math.max(1, Math.ceil(ch.need - ch.speed))}+ reaches`)}</b>
              </span>
            )}
          </span>
        </div>
      )}
      {line.dice && (
        <div className="sim-lcard-dice">
          <span className="sim-lcard-dice-what">{t(line.dice.what.ko, line.dice.what.en)}</span>
          <DiceLadder key={JSON.stringify(line.dice)} data={summaryLadder(line.dice)} upTo={line.dice.upTo ?? 'damage'} prev={line.dice.prev} />
          <span className="sim-lcard-dice-sum">
            {t(`명중 ${line.dice.hit}`, `${line.dice.hit} hit`)}
            {!!line.dice.surge && t(` · 상성 ${line.dice.surge}(방어 없이 피해)`, ` · ${line.dice.surge} Surge (no save)`)}
            {(line.dice.upTo ?? 'damage') === 'damage' && (
              <>
                {t(` · 막음 ${line.dice.blocked}`, ` · ${line.dice.blocked} blocked`)}
                {!!line.dice.evaded && t(` · 회피 ${line.dice.evaded}`, ` · ${line.dice.evaded} evaded`)}
                {' · '}
                <b className="sim-lcard-dice-dmg">{t(`피해 ${line.dice.dmg}`, `${line.dice.dmg} damage`)}</b>
              </>
            )}
          </span>
        </div>
      )}
      {rolled ? (
        <p className="sim-lcard-text">
          {t(line.ko, line.en)} {line.ref && <LessonRef refNum={line.ref} />}
        </p>
      ) : (
        ch?.pre && <p className="sim-lcard-text">{t(ch.pre.ko, ch.pre.en)}</p>
      )}
      {rolled && line.do && (
        <p className="sim-lcard-do">
          <Play size={12} aria-hidden /> {t(line.do.ko, line.do.en)}
        </p>
      )}
    </LessonCardShell>
  )
}

export function PhaseNote({ game, from, to, onClose }: { game: Game; from: Phase; to: Phase; onClose: () => void }) {
  const t = useT()
  const name = (p: string) => PHASE_NAME[p] ?? [p, p]
  const roundEnd = to === 'movement'
  const first = game.config.players[game.firstPlayer]?.name ?? game.firstPlayer
  const does = PHASE_DOES[to]
  return (
    <LessonCardShell
      esc
      button={t('계속', 'Continue')}
      onButton={onClose}
      head={<span className="sim-lcard-kicker">{roundEnd ? t('라운드 끝', 'Round over') : t(`${name(from)[0]} 끝`, `${name(from)[1]} over`)}</span>}
    >
      <p className="sim-lcard-phases">
        <span className="sim-lcard-phase is-past">{t(name(from)[0], name(from)[1])}</span>
        <span aria-hidden>→</span>
        <span className="sim-lcard-phase is-now">{t(name(to)[0], name(to)[1])}</span>
      </p>
      {does && <p className="sim-lcard-text">{t(does[0], does[1])}</p>}
      {(to === 'assault' || to === 'combat' || roundEnd) && (
        <p className={`sim-lcard-first sim-lcard-first-${game.firstPlayer}`}>
          <i aria-hidden />
          {to === 'assault'
            ? t(`이동 단계에서 먼저 패스한 ${iGa(first)} 먼저 해요.`, `${first} passed first in Movement, so ${first} goes first.`)
            : t(`${iGa(first)} 먼저 해요.`, `${first} goes first.`)}
        </p>
      )}
    </LessonCardShell>
  )
}
