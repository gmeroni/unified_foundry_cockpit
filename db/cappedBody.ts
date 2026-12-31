// A request body read as UTF-8 text, refused past a byte cap.
//
// COUNTED AS THE BYTES ARRIVE. A `Content-Length` check alone is no cap: a
// chunked request carries none, and `request.text()` then buffers whatever the
// platform lets through before anything can look at its size. So the declared
// length is a cheap early refusal, and the stream is still counted and
// cancelled the moment it passes the cap.
//
// server/timelines/http.ts has the same loop for the Timelines routes, with
// their fixed 1 MB cap; this one takes the cap as an argument for the snapshot
// and Monitor endpoints.

export type CappedBody = { readonly ok: true; readonly text: string } | { readonly ok: false };

export async function readCappedText(request: Request, maxBytes: number): Promise<CappedBody> {
  const declared = Number(request.headers.get('content-length') ?? Number.NaN);
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false };
  if (request.body === null) return { ok: true, text: '' };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { ok: false };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(bytes) };
}
