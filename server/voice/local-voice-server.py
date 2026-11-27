#!/usr/bin/env python3
"""
StackHouse Open-Source Local Voice Server (ported directly from CareerVivid):
Kyutai Pocket TTS (100M parameters, CC-BY-4.0) on Apple Silicon through MLX.

Loads in ~1 s, then synthesizes 4-8x faster than real time (~0.2-0.7 s per line)
for live low-latency voice calls with repo agents powered by Nano LLM.
Reached by the StackHouse Express server via /api/hq/voice/local-tts/*.

    python server/voice/local-voice-server.py          # port 8766

Requires mlx-audio, soundfile, numpy, fastapi, and uvicorn.
"""
import io
import os
import time

import numpy as np
import soundfile as sf
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel
from mlx_audio.tts.utils import load

MODEL_ID = os.environ.get('VOICE_MODEL', 'mlx-community/pocket-tts')
PORT = int(os.environ.get('VOICE_PORT', '8766'))
VOICES = ['alba', 'cosette', 'fantine', 'eponine', 'azelma', 'marius', 'javert', 'jean']

print(f'[StackHouse Voice] Loading {MODEL_ID} ...', flush=True)
started = time.time()
model = load(MODEL_ID)
for voice in VOICES:  # warm every voice once so the first spoken line is fast
    for _ in model.generate(text='Hi.', voice=voice):
        pass
print(f'[StackHouse Voice] Ready in {time.time() - started:.1f}s on http://127.0.0.1:{PORT}', flush=True)

app = FastAPI(title='StackHouse Open-Source Pocket TTS')


class SpeakRequest(BaseModel):
    text: str
    voice: str = 'cosette'


@app.get('/voices')
def voices():
    return {'model': MODEL_ID, 'voices': VOICES}


# async on purpose: MLX must execute on the thread that loaded the model.
@app.post('/speak')
async def speak(req: SpeakRequest):
    text = req.text.strip()
    if not text or len(text) > 1000:
        raise HTTPException(400, 'text required (max 1000 chars)')
    if req.voice not in VOICES:
        raise HTTPException(400, f'voice must be one of {VOICES}')
    t = time.time()
    chunks, rate = [], getattr(model, 'sample_rate', 24000)
    for result in model.generate(text=text, voice=req.voice):
        chunks.append(np.array(result.audio))
        rate = getattr(result, 'sample_rate', rate)
    audio = np.concatenate(chunks) if chunks else np.zeros(1, dtype=np.float32)
    buf = io.BytesIO()
    sf.write(buf, audio, rate, format='WAV', subtype='PCM_16')
    ms = (time.time() - t) * 1000
    print(f'[StackHouse Voice] {req.voice:8} {ms:5.0f} ms  {len(audio) / rate:4.1f}s  {text[:60]}', flush=True)
    return Response(buf.getvalue(), media_type='audio/wav', headers={'X-Synth-Ms': f'{ms:.0f}'})


if __name__ == '__main__':
    uvicorn.run(app, host='127.0.0.1', port=PORT, log_level='warning')
