import { submitFeedback } from '../roster/feedback'
import { ratingDoc, type AiRatingInput } from './aiRating'

/** AI 평가를 feedback/에 익명 문서로 보낸다 (aiRating.ts 머리말) */
export async function sendAiRating(r: AiRatingInput): Promise<void> {
  const { text, context } = ratingDoc(r)
  await submitFeedback({ category: 'other', text, files: [], author: null, canUpload: false, origin: { source: 'simulator', context } })
}
