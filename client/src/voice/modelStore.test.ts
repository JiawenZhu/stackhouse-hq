import { describe, expect, it } from 'vitest';
import { storedName } from './modelStore';

describe('storedName', () => {
  it('turns a model URL into a safe, stable file name', () => {
    const url = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/onnx/model.onnx';
    expect(storedName(url)).toBe('huggingface.co_onnx-community_Kokoro-82M-v1.0-ONNX_resolve_main_onnx_model.onnx');
    expect(storedName(url)).toBe(storedName(url));
    expect(storedName(url).endsWith(storedName('model.onnx'))).toBe(true);
  });

  it('keeps names short enough for any file system', () => {
    expect(storedName(`https://x.test/${'a/'.repeat(200)}model.onnx`).length).toBeLessThanOrEqual(180);
  });
});
