import { ABILITY_LESSON } from './abilityLesson'
import { CHARGE_LESSON, DEPLOY_LESSON, DICE_LESSON, EVADE_LESSON, MELEE_LESSON, MOVE_LESSON, SHOOT_LESSON, SURGE_LESSON, TURNS_LESSON } from './conceptLessons'
import { CONTROL_LESSON, VP_LESSON } from './controlLesson'
import { BASICS_LESSON, type Lesson } from './lessons'
import { STEALTH_LESSON } from './stealthLesson'
import { FEEL_REACT, FEEL_SCORE, FEEL_SURGE } from './feelLessons'

/** 만들어 둔 장 전부 (장 번호는 여기서 매긴다). 앞 네 장은 감 잡기 (같은 판 두 번), 그다음은 한 장에 개념 하나 */
export const ALL_LESSONS: Lesson[] = [
  TURNS_LESSON,
  FEEL_SURGE,
  FEEL_SCORE,
  FEEL_REACT,
  DEPLOY_LESSON,
  MOVE_LESSON,
  SHOOT_LESSON,
  DICE_LESSON,
  CHARGE_LESSON,
  MELEE_LESSON,
  EVADE_LESSON,
  SURGE_LESSON,
  BASICS_LESSON,
  CONTROL_LESSON,
  VP_LESSON,
  ABILITY_LESSON,
  STEALTH_LESSON,
].map((l, i) => ({ ...l, no: i + 1 }))

/** 튜토리얼에 보이는 장: 감 잡기 네 장만 (사용자 2026-12-19: 나머지는 룰북을 보며 익히고 AI와 한 판). 개념 장은 코드만 남겨 둔다 */
export const LESSONS: Lesson[] = ALL_LESSONS.filter((l) => l.part === 1)

/** 장 고르기 창의 갈래 이름 */
export const PARTS: Record<Lesson['part'], { ko: string; en: string }> = {
  1: { ko: '감 잡기', en: 'Get the feel' },
  2: { ko: '기초', en: 'Basics' },
  3: { ko: '공격과 주사위', en: 'Attacks and dice' },
  4: { ko: '흐름과 점수', en: 'Flow and scoring' },
  5: { ko: '심화', en: 'More rules' },
}
