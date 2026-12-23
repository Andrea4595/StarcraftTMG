import type { ChoiceEntry, Side } from '../engine'

export interface OpenActivation {
  side: Side
  unit: string
  /** 행동을 이미 했다 (8.2: 한 활성화에 행동은 하나) */
  acted: 'after' | 'deploy' | 'move' | 'hold' | 'mission' | 'attack' | 'charge' | 'pileIn' | null
  /** 이번 활성화에 쏜 무기 id (보조 무기 이어 쏘기) */
  weapons: string[]
}

/**
 * 저장한 기록이 활성화 한가운데서 끝났는지 (사용자 2026-12-23: 전개 뒤 새로고침하면 이동을 또 고를 수 있었다).
 * 화면은 '행동 뒤 능력 고르는 중'을 기록 밖에 들고 있어서, 이어 할 때 마지막 끝내기 뒤의 명령으로 되살린다
 */
export function openActivation(entries: ChoiceEntry[]): OpenActivation | null {
  let open: OpenActivation | null = null
  for (const e of entries) {
    if (!('c' in e)) continue
    const c = e.c
    switch (c.t) {
      case 'ability':
      case 'place':
      case 'deploy':
      case 'move':
      case 'pileIn':
      case 'hold':
      case 'mission':
      case 'attack':
      case 'charge': {
        // 라운드 종료 전개(표지·까꿍!)는 활성화가 아니다
        if (c.t === 'deploy' && (c.route.kind === 'drop' || c.route.kind === 'surprise')) break
        if (!open || open.unit !== c.unit) open = { side: c.side, unit: c.unit, acted: null, weapons: [] }
        if (c.t === 'ability') {
          if (c.after && !open.acted) open.acted = 'after'
        } else if (c.t !== 'place' && !(c.t === 'move' && c.how === 'free')) {
          open.acted = c.t
          if (c.t === 'attack') open.weapons.push(c.weapon)
        }
        break
      }
      case 'displace':
        break
      // 활성화를 끝냈거나 활성화 밖 (굴림 대결·득점·라운드 종료)
      default:
        open = null
    }
  }
  return open
}
