import { registerSW } from 'virtual:pwa-register'

/**
 * 앱(로스터 화면)과 시뮬레이터가 같이 쓰는 서비스워커. 둘은 같은 범위(/StarcraftTMG/)의 서비스워커 하나를 쓰고,
 * autoUpdate라서 새 버전이 깔리면 열린 화면이 저절로 다시 불러와진다.
 */
const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000

let registration: ServiceWorkerRegistration | undefined
let swUrl: string | undefined

/** 서비스워커를 등록하고 15분마다 새 버전이 있나 확인한다 */
export function registerAppSW() {
  registerSW({
    immediate: true,
    onRegisteredSW(url, reg) {
      if (!reg) return
      registration = reg
      swUrl = url
      // 옛 서비스워커가 /engine/?replay=… 링크에 로스터 앱을 띄운 경우: 새 워커를 바로 받아 오면 autoUpdate가 새로 고쳐 시뮬레이터로 연다
      if (/\/engine(\/(index\.html)?)?$/.test(location.pathname)) void reg.update()
      setInterval(async () => {
        if (reg.installing || !navigator.onLine) return
        const resp = await fetch(url, { cache: 'no-store' })
        if (resp.status === 200) await reg.update()
      }, UPDATE_CHECK_INTERVAL_MS)
    },
  })
}

export type UpdateCheckResult = 'updating' | 'latest' | 'offline' | 'failed'

/**
 * 지금 바로 새 버전이 있나 확인한다. 있으면 받는 중('updating')이고, 다 깔리면 화면이 저절로 다시 불러와진다.
 * 서비스워커가 없는 환경(개발 서버 등)에서는 그냥 다시 불러온다.
 */
export async function checkForUpdate(): Promise<UpdateCheckResult> {
  if (!navigator.onLine) return 'offline'
  const reg = registration ?? (await navigator.serviceWorker?.getRegistration().catch(() => undefined))
  if (!reg) {
    window.location.reload()
    return 'updating'
  }
  try {
    if (swUrl) {
      const resp = await fetch(swUrl, { cache: 'no-store' })
      if (resp.status !== 200) return 'failed'
    }
    await reg.update()
  } catch {
    return 'failed'
  }
  const pending = reg.installing ?? reg.waiting
  if (!pending) return 'latest'
  // 대기 중인 새 버전이 넘어오지 않고 있으면 바로 넘어오라고 알린다 (autoUpdate는 보통 저절로 넘어온다)
  if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' })
  return 'updating'
}
