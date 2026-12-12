/**
 * 이 기기에만 기억하는 화면 설정(로스터 데이터가 아니라 동기화하지 않는 값)을 localStorage에 읽고 쓴다.
 * 저장이 막힌 환경(사파리 개인 정보 보호 모드 등)에서도 앱이 멈추지 않도록 오류는 삼킨다:
 * 읽기는 null을 돌려주고, 쓰기는 이번 실행에서만 값이 유지될 뿐이다.
 */
export function readLocalPref(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** value가 null이면 지운다 */
export function writeLocalPref(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // 저장 못 해도 지금 화면에서는 그대로 쓴다
  }
}
