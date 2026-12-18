import { ABILITY_LESSON } from './abilityLesson'
import { CHARGE_LESSON, DEPLOY_LESSON, DICE_LESSON, EVADE_LESSON, MELEE_LESSON, MOVE_LESSON, SHOOT_LESSON, SURGE_LESSON, TURNS_LESSON } from './conceptLessons'
import { CONTROL_LESSON, VP_LESSON } from './controlLesson'
import { BASICS_LESSON, type Lesson } from './lessons'
import { STEALTH_LESSON } from './stealthLesson'

/** 튜토리얼 장 목록 (차례대로, 장 번호는 여기서 매긴다). 한 장에 개념 하나 */
export const LESSONS: Lesson[] = [
  TURNS_LESSON,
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

/** 장 고르기 창의 갈래 이름 */
export const PARTS: Record<Lesson['part'], { ko: string; en: string }> = {
  1: { ko: '기초', en: 'Basics' },
  2: { ko: '공격과 주사위', en: 'Attacks and dice' },
  3: { ko: '흐름과 점수', en: 'Flow and scoring' },
  4: { ko: '심화', en: 'More rules' },
}
