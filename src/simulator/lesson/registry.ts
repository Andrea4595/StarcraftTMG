import { ABILITY_LESSON } from './abilityLesson'
import { CONTROL_LESSON } from './controlLesson'
import { DICE_LESSON } from './diceLesson'
import { BASICS_LESSON, type Lesson } from './lessons'
import { STEALTH_LESSON } from './stealthLesson'

/** 튜토리얼 장 목록 (차례대로) */
export const LESSONS: Lesson[] = [BASICS_LESSON, DICE_LESSON, CONTROL_LESSON, ABILITY_LESSON, STEALTH_LESSON]
