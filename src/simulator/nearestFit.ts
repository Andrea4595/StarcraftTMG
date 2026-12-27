import type { Model, PlacementCheck } from "../engine";

/** 원형이 아닌 베이스를 누른 자리에 못 놓을 때 둘레에서 빈자리를 찾는 반지름(″) */
export const NEAR_FIT = 1;

/**
 * at 둘레(NEAR_FIT″ 안)에서 at에 가장 가까운, 같은 방향으로 놓을 수 있는 자리. 안쪽 고리(0.1″ 간격)부터 재서 처음 찾은 자리를 고른다.
 * fit은 판 안으로 당기는 등 자리를 고치는 함수 (없으면 그대로)
 */
export function nearestFit(
  at: Model,
  check: (m: Model) => PlacementCheck,
  fit: (m: Model) => Model = (m) => m,
): { m: Model; check: PlacementCheck } | null {
  for (let i = 1; i <= Math.round(NEAR_FIT / 0.1); i++) {
    const r = i * 0.1;
    const n = Math.max(12, Math.ceil((Math.PI * 2 * r) / 0.1));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const m = fit({
        ...at,
        x: at.x + Math.cos(a) * r,
        y: at.y + Math.sin(a) * r,
      });
      const c = check(m);
      if (c.ok) return { m, check: c };
    }
  }
  return null;
}
