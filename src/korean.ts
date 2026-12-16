/**
 * 한국어 조사 고르기. 앞말의 마지막 글자에 받침이 있는지 보고 '이/가', '을/를' 같은 조사를 고른다.
 * 한글 음절은 (코드 - 0xAC00) % 28 이 받침 번호(0이면 받침 없음, 8이면 ㄹ). 숫자는 한자어로 읽은 소리로 본다.
 */
const DIGIT_FINAL: Record<string, number> = { '0': 21, '1': 8, '2': 0, '3': 16, '4': 0, '5': 0, '6': 1, '7': 8, '8': 8, '9': 0 }

/** 마지막 글자의 받침 번호. 0이면 받침 없음, 8이면 ㄹ. 판단할 수 없으면 0 */
function finalConsonant(word: string): number {
  const s = word.replace(/[\s)\]"'’”.,!?·]+$/u, '')
  const ch = s.at(-1)
  if (!ch) return 0
  const code = ch.charCodeAt(0)
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28
  if (ch in DIGIT_FINAL) return DIGIT_FINAL[ch]
  return 0
}

export type Josa = '이/가' | '을/를' | '은/는' | '과/와' | '으로/로' | '이라/라' | '이에요/예요' | '아/야'

/** word 뒤에 알맞은 조사를 붙여 돌려준다. 예: josa('저글링', '이/가') → '저글링이' */
export function josa(word: string, pair: Josa): string {
  const [withFinal, without] = pair.split('/')
  const f = finalConsonant(word)
  if (pair === '으로/로') return word + (f === 0 || f === 8 ? without : withFinal)
  return word + (f === 0 ? without : withFinal)
}

/** 조사만 돌려준다. 예: particle('중장갑', '이/가') → '이' (괄호 뒤에 붙일 때) */
export function particle(word: string, pair: Josa): string {
  return josa(word, pair).slice(word.length)
}
