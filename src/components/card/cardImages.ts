/**
 * 유닛 사진/카드 일러스트 주소.
 * 이미지는 Archon Studio의 허락을 받은 뒤 Firebase Storage에 올리고, 여기서 유닛/카드 id로 주소를 찾아 돌려준다.
 * 퍼블릭 레포에서 원본을 한꺼번에 받아 갈 수 없도록 이미지 파일은 레포에 절대 넣지 않는다.
 * 아직 올린 이미지가 없으니 지금은 항상 undefined를 돌려주고, 그러면 화면에는 자리표시가 그려진다.
 */
export function cardImageUrl(id: string): string | undefined {
  void id
  return undefined
}
