// Compressed JSON for the big responses polled over Firebase Hosting → Cloud Run (no websocket there): the HQ
// snapshot is ~100 KB of JSON every 2.5 s per open tab, and Express sends it uncompressed. Brotli at a low quality
// costs about a millisecond and shrinks it ~10×.

import zlib from 'node:zlib';
import type { Request, Response } from 'express';

/** Below this, compressing costs more than it saves. */
export const MIN_COMPRESS_BYTES = 1024;

/** The best encoding the client accepts (brotli, then gzip), or null. Honours `;q=0`. */
export function pickEncoding(acceptEncoding: string | undefined): 'br' | 'gzip' | null {
  if (!acceptEncoding) return null;
  const accepted = new Set(
    acceptEncoding
      .split(',')
      .map((part) => part.trim().toLowerCase().split(';'))
      .filter(([, ...params]) => !params.some((p) => /^q=0(\.0*)?$/.test(p.trim())))
      .map(([name]) => name),
  );
  if (accepted.has('br')) return 'br';
  if (accepted.has('gzip') || accepted.has('*')) return 'gzip';
  return null;
}

/** The JSON body, compressed when it's worth it, and the Content-Encoding to send with it. */
export function encodeJson(body: unknown, acceptEncoding: string | undefined): { data: Buffer; encoding: 'br' | 'gzip' | null } {
  const raw = Buffer.from(JSON.stringify(body ?? null));
  const encoding = raw.length >= MIN_COMPRESS_BYTES ? pickEncoding(acceptEncoding) : null;
  if (encoding === 'br') {
    return {
      data: zlib.brotliCompressSync(raw, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length },
      }),
      encoding,
    };
  }
  if (encoding === 'gzip') return { data: zlib.gzipSync(raw, { level: 6 }), encoding };
  return { data: raw, encoding: null };
}

/** Sends `body` as JSON, compressed for clients that accept it. */
export function sendCompressedJson(req: Request, res: Response, body: unknown): void {
  const { data, encoding } = encodeJson(body, req.headers['accept-encoding']);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('Cache-Control', 'no-store');
  if (encoding) res.setHeader('Content-Encoding', encoding);
  res.setHeader('Content-Length', String(data.length));
  res.end(data);
}
