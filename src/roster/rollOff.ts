const d6 = () => Math.floor(Math.random() * 6) + 1

/** 굴림 대결(기본 규칙서 3.2) 한 사람 몫: 2D6. 굴리기 전에는 values가 null */
export type RollOffRoll = { values: [number, number] | null; id: number }
export const EMPTY_ROLLOFF_ROLL: RollOffRoll = { values: null, id: 0 }
/** 2D6을 새로 굴린다 */
export const rollTwoD6 = (r: RollOffRoll): RollOffRoll => ({ values: [d6(), d6()], id: r.id + 1 })
/** 2D6 합. 아직 안 굴렸으면 null */
export const rollOffTotal = (r: RollOffRoll) => (r.values ? r.values[0] + r.values[1] : null)
