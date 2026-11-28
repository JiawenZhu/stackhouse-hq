import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodeJson, MIN_COMPRESS_BYTES, pickEncoding } from './compressJson.ts';

describe('pickEncoding', () => {
  it('prefers brotli, then gzip', () => {
    expect(pickEncoding('gzip, deflate, br, zstd')).toBe('br');
    expect(pickEncoding('gzip, deflate')).toBe('gzip');
    expect(pickEncoding('*')).toBe('gzip');
  });

  it('honours q=0 and missing headers', () => {
    expect(pickEncoding('br;q=0, gzip')).toBe('gzip');
    expect(pickEncoding('br;q=0.0, gzip;q=0')).toBeNull();
    expect(pickEncoding('identity')).toBeNull();
    expect(pickEncoding(undefined)).toBeNull();
  });
});

describe('encodeJson', () => {
  const big = { agents: Array.from({ length: 200 }, (_, i) => ({ id: `agent-${i}`, status: 'working', note: 'x'.repeat(20) })) };

  it('round-trips brotli and gzip', () => {
    const br = encodeJson(big, 'br');
    expect(br.encoding).toBe('br');
    expect(JSON.parse(zlib.brotliDecompressSync(br.data).toString())).toEqual(big);
    const gz = encodeJson(big, 'gzip');
    expect(gz.encoding).toBe('gzip');
    expect(JSON.parse(zlib.gunzipSync(gz.data).toString())).toEqual(big);
    expect(br.data.length).toBeLessThan(JSON.stringify(big).length / 5);
  });

  it('leaves small bodies alone', () => {
    const small = { ok: true };
    expect(JSON.stringify(small).length).toBeLessThan(MIN_COMPRESS_BYTES);
    const out = encodeJson(small, 'br, gzip');
    expect(out.encoding).toBeNull();
    expect(out.data.toString()).toBe('{"ok":true}');
  });
});
