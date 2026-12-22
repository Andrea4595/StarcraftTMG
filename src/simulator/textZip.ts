/** 글을 그대로 gzip으로 눌러 base64 문자열로 담기 (굳힌 다시 보기 공유, 2026-12-22). 브라우저·Node 기본 CompressionStream */
/** 문자열을 gzip으로 눌러 base64로 */
export async function gzipText(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

export async function gunzipText(b64: string): Promise<string> {
  const bin = atob(b64)
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).text()
}
