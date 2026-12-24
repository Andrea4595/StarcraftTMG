import { useId, useSyncExternalStore } from 'react'
import { hasStatus, isCross, type Base, type Model, type Unit } from '../engine'
import { cardImageFile, cardImageFocus, cardImageUrl } from '../components/card/cardImages'
import { BaseShape } from './Board'

/**
 * 판 위 모형 베이스 안에 유닛 사진(카드 일러스트)을 둥글게 잘라 넣는다.
 * 사진에는 모형 여러 개가 함께 찍혀 있어, 파일마다 정한 자리(BASE_ART_CROP)를 잘라 한 모형 정도만 보이게 한다.
 * 사진 비율은 파일마다 달라 처음 한 번 읽어 와서 알아낸다. 그동안(또는 사진이 없으면) 원래 도형 그림을 쓴다
 */
const ZOOM = 1.6

/**
 * 파일별로 한 모형이 담기게 자르는 자리: [가운데 x(사진 너비 비율), 가운데 y(사진 높이 비율), 자를 정사각형 한 변(사진 너비 비율)].
 * 이 정사각형이 베이스 지름에 꼭 맞게 그려진다. 목록에 없는 파일은 가운데를 ZOOM배 당겨 카드 사진의 세로 초점에 맞춘다
 */
const BASE_ART_CROP: Record<string, [number, number, number]> = {
  'adept': [.5, .33, 1.0],
  'alarak': [.5, .42, .9],
  'artanis': [.45, .38, 1.0],
  'auto-turret': [.5, .6, .75],
  'bile-launcher': [.55, .5, 1.0],
  'corpser-roach': [.5, .45, .7],
  'defiler': [.5, .5, 1.0],
  'firebat': [.7, .32, .55],
  'goliath': [.45, .45, 1.0],
  'high-templar': [.5, .45, .95],
  'holo-decoy': [.45, .45, .9],
  'hydralisk': [.5, .45, .9],
  'immortal': [.5, .48, 1.0],
  'infested-marine': [.55, .65, .7],
  'infested-missile-turret': [.5, .5, 1.0],
  'infested-trooper': [.5, .55, .65],
  'jim-raynor': [.5, .35, .9],
  'kerrigan': [.5, .38, .9],
  'kerrigan-swarm-raptor-zergling': [.55, .55, .8],
  'marauder': [.5, .5, .95],
  'marine': [.45, .6, .75],
  'medic': [.5, .4, .95],
  'nerazim-watchers-adept': [.5, .42, .9],
  'nova-assault-mode': [.5, .38, .9],
  'nova-stealth-mode': [.38, .35, .8],
  'omega-worm': [.5, .42, 1.0],
  'phasing-scarab-alt': [.55, .52, .9],
  'point-defense-drone': [.45, .42, .75],
  'praetor-guard-zealot': [.45, .55, .8],
  'pylon': [.5, .5, 1.0],
  'queen': [.55, .45, 1.0],
  'raptor-zergling': [.5, .4, .9],
  'ravager': [.5, .48, 1.0],
  'raven': [.55, .42, .9],
  'raynors-raider-marine': [.55, .58, .7],
  'reaver-alt': [.4, .5, .85],
  'roach': [.5, .6, .85],
  'roachling': [.53, .3, .5],
  'sabotage-drone': [.45, .38, .75],
  'scarab-alt': [.45, .55, .85],
  'sentry': [.6, .38, .6],
  'siege-tank': [.5, .5, 1.0],
  'siege-tank-tank-mode': [.5, .5, 1.0],
  'slayer-stalker': [.45, .55, .9],
  'solarite-scarab-alt': [.55, .45, .8],
  'spec-ops-marauder-marauder': [.45, .62, .75],
  'stalker': [.5, .5, 1.0],
  'stukov': [.5, .45, .9],
  'swarmling-zergling': [.5, .55, .7],
  'taldarim-pylon': [.45, .48, 1.0],
  'tassadar': [.55, .38, .9],
  'twilight-templar-high-templar': [.45, .4, .95],
  'vile-roach': [.55, .6, .85],
  'vileling-zergling': [.6, .55, .55],
  'zagara': [.5, .45, 1.0],
  'zealot': [.5, .45, .8],
  'zeratul': [.55, .42, .95],
  'zergling': [.72, .32, .42],
}

/** 주소 → 세로/가로 비율. 읽는 중이면 0, 못 읽으면 -1 */
const aspects = new Map<string, number>()
const listeners = new Set<() => void>()
let version = 0

function load(url: string) {
  if (aspects.has(url)) return
  aspects.set(url, 0)
  const img = new Image()
  img.onload = () => done(img.naturalWidth ? img.naturalHeight / img.naturalWidth : -1)
  img.onerror = () => done(-1)
  img.src = url
  function done(v: number) {
    aspects.set(url, v)
    version++
    listeners.forEach((l) => l())
  }
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

function useAspect(url: string | undefined): number {
  useSyncExternalStore(subscribe, () => version)
  if (!url) return -1
  load(url)
  return aspects.get(url) ?? 0
}

/**
 * 십자(X자) 베이스를 다 덮는 원의 반지름: 중심에서 막대 끝 모서리까지.
 * 십자 베이스 유닛(밤까마귀 등 공중 유닛)은 이 원 안에 사진을 넣어 X자를 덮고, 마우스를 올리면(터치는 누르는 동안) 사진을 숨겨 X자만 보인다
 */
export const crossCoverR = (b: Base) => Math.hypot(b.a, b.tip ?? b.arm ?? 0)

/**
 * 상태에 따라 다른 사진을 쓰는 유닛: 카드 사진은 공성 모드 모습이라, 공성 전차(감염된 공성 전차 포함)는 공성 모드가 아닐 때 전차 모드 사진을 쓴다
 */
function modeFile(unit: Unit): string | undefined {
  if (cardImageFile(unit.card.id) === 'siege-tank' && !hasStatus(unit, 'SIEGE MODE')) return 'siege-tank-tank-mode'
  return undefined
}

/** 이 유닛의 베이스 사진을 그릴 수 있으면 그 요소를, 아니면 null (사진 없음·읽는 중) */
export function useBaseArt(unit: Unit): ((m: Model) => React.ReactNode) | null {
  const cross = isCross(unit.base)
  const mode = modeFile(unit)
  const url = cardImageUrl(unit.card.id, mode && `${mode}.webp`)
  const aspect = useAspect(url)
  const clip = useId()
  if (!url || aspect <= 0) return null
  const file = mode ?? cardImageFile(unit.card.id) ?? ''
  const [cx, cy, size] = BASE_ART_CROP[file] ?? [0.5, cardImageFocus(unit.card.id), 1 / ZOOM]
  const D = 2 * (cross ? crossCoverR(unit.base) : Math.max(unit.base.a, unit.base.b))
  const W = D / size
  const H = W * aspect
  // 사진 끝이 베이스 안으로 들어오지 않게 자리를 사진 안쪽으로 당긴다
  const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  return (m: Model) => {
    const x = within(m.x - cx * W, m.x + D / 2 - W, m.x - D / 2)
    const y = within(m.y - cy * H, m.y + D / 2 - H, m.y - D / 2)
    return (
      <>
        <clipPath id={clip}>
          {cross ? <circle cx={m.x} cy={m.y} r={D / 2} /> : <BaseShape m={m} base={unit.base} />}
        </clipPath>
        <image
          className="sim-base-art"
          href={url}
          x={x}
          y={y}
          width={W}
          height={H}
          preserveAspectRatio="none"
          clipPath={`url(#${clip})`}
          pointerEvents="none"
        />
      </>
    )
  }
}
