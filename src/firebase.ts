import { initializeApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'
import { getAuth, GoogleAuthProvider } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

/**
 * 이 값들은 비밀키가 아니라 공개 식별자다. 실제 접근 제어는 Firestore 보안 규칙이 담당하므로
 * 클라이언트 코드에 그대로 커밋해도 안전하다.
 */
const firebaseConfig = {
  apiKey: 'AIzaSyDDlGEvfDiWjOqBJiH6sSt11EcQIpY_DAA',
  authDomain: 'starcrafttmg-3157c.firebaseapp.com',
  projectId: 'starcrafttmg-3157c',
  storageBucket: 'starcrafttmg-3157c.firebasestorage.app',
  messagingSenderId: '332418510235',
  appId: '1:332418510235:web:2ba71dc90500323b65853e',
}

export const app = initializeApp(firebaseConfig)

/**
 * App Check: 이 앱 화면(reCAPTCHA Enterprise = Google Cloud Fraud Defense가 사람이 쓰는 브라우저라고 본 곳)에서 온 요청만 Firestore·Storage가 받게 한다.
 * 스크립트로 익명 계정을 만들어 기록을 대량으로 써 넣는 것을 막는다. 사이트 키는 공개 값이다.
 * 실제로 막는 것은 Firebase 콘솔의 'App Check → 적용(Enforce)' 스위치이고, 켜기 전에는 토큰만 붙여 보낸다.
 * 로컬 개발(npm run dev)은 디버그 토큰을 쓴다: VITE_APPCHECK_DEBUG_TOKEN에 콘솔에 등록한 토큰을 넣거나,
 * 비워 두면 브라우저 콘솔에 찍히는 토큰을 콘솔 'App Check → 앱 → 디버그 토큰 관리'에 등록한다.
 */
const APP_CHECK_SITE_KEY = '6LdoyUwuAAAAAIrUPQTqpv5kFHYlLSkHKAv4W6dR'
if (APP_CHECK_SITE_KEY && typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (import.meta.env.DEV) {
    ;(self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true
  }
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY), isTokenAutoRefreshEnabled: true })
}
export const auth = getAuth(app)
export const db = getFirestore(app)
export const googleProvider = new GoogleAuthProvider()
