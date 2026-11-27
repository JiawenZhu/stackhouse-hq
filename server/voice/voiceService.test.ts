import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getVoiceBackendStatus, probePocketTts, synthesizeWithPocketTts } from './voiceService.ts';

let server: http.Server;
let baseUrl = '';

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/voices' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ model: 'mlx-community/pocket-tts', voices: ['cosette', 'marius'] }));
      return;
    }
    if (req.url === '/speak' && req.method === 'POST') {
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('X-Synth-Ms', '142');
      res.end(Buffer.from('RIFF....WAVEfmt '));
      return;
    }
    res.statusCode = 404;
    res.end('not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (addr && typeof addr === 'object') {
    baseUrl = `http://127.0.0.1:${addr.port}`;
  }
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('Open-source Pocket TTS voice service', () => {
  it('probes Pocket TTS voices successfully', async () => {
    const res = await probePocketTts(baseUrl);
    expect(res.up).toBe(true);
    expect(res.voices).toEqual(['cosette', 'marius']);
  });

  it('synthesizes WAV audio and reads X-Synth-Ms latency header', async () => {
    const res = await synthesizeWithPocketTts('CI checks are all green.', 'cosette', baseUrl);
    expect(res.contentType).toContain('audio/wav');
    expect(res.audio.subarray(0, 4).toString()).toBe('RIFF');
    expect(res.synthMs).toBe(142);
  });

  it('rejects empty text cleanly', async () => {
    await expect(synthesizeWithPocketTts('   ', 'cosette', baseUrl)).rejects.toThrow(/text required/i);
  });

  it('reports combined voice & nano backend status gracefully', async () => {
    const status = await getVoiceBackendStatus(baseUrl, 'http://127.0.0.1:1');
    expect(status.pocketTtsAvailable).toBe(true);
    expect(status.nanoServerAvailable).toBe(false);
  });
});
