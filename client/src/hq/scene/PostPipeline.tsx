// The tower's post-processing, by graphics tier: ambient occlusion in the corners (N8AO), bloom from anything
// brighter than white, filmic tone mapping, a light colour grade (a touch more contrast and saturation), a vignette,
// and on High a lens finish (faint fringe at the edges, fine animated grain). Medium antialiases with SMAA, High
// with 4x MSAA. Low has no composer at all: the renderer tone-maps straight to the screen.

import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { N8AOPostPass } from 'n8ao';
import {
  BlendFunction,
  BloomEffect,
  BrightnessContrastEffect,
  ChromaticAberrationEffect,
  EffectComposer,
  EffectPass,
  HueSaturationEffect,
  NoiseEffect,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import type { TierSpec } from '../quality';

export function PostPipeline({
  spec,
  bloom,
  walking,
  exposure,
}: {
  spec: TierSpec;
  bloom: boolean;
  walking: boolean;
  exposure: number;
}) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);

  const built = useMemo(() => {
    if (!spec.post) return null;
    try {
      const samples = Math.min(spec.msaa, gl.capabilities.maxSamples || 0);
      const composer = new EffectComposer(gl, { frameBufferType: THREE.HalfFloatType, multisampling: samples });
      composer.addPass(new RenderPass(scene, camera));

      let ao: N8AOPostPass | null = null;
      if (spec.ao) {
        try {
          ao = new N8AOPostPass(scene, camera);
          ao.autoDetectTransparency = false;
          ao.configuration.halfRes = true;
          ao.configuration.aoSamples = spec.aoSamples;
          ao.configuration.denoiseSamples = spec.aoSamples > 10 ? 8 : 5;
          ao.configuration.denoiseRadius = 6;
          ao.configuration.aoRadius = 1.1;
          ao.configuration.distanceFalloff = 0.7;
          ao.configuration.intensity = 1.9;
          composer.addPass(ao);
        } catch {
          ao = null; // a WebGL context without what N8AO needs: carry on without it
        }
      }

      const bloomFx = new BloomEffect({
        mipmapBlur: true,
        luminanceThreshold: 0.92,
        luminanceSmoothing: 0.25,
        intensity: 0.62,
        radius: 0.66,
      });
      const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
      const sat = new HueSaturationEffect({ saturation: 0.15 });
      const contrast = new BrightnessContrastEffect({ contrast: 0.13 });
      const vignette = new VignetteEffect({ offset: 0.3, darkness: 0.5 });
      composer.addPass(new EffectPass(camera, bloomFx, tone, sat, contrast, vignette));

      if (spec.lens) {
        const fringe = new ChromaticAberrationEffect({
          offset: new THREE.Vector2(0.0007, 0.0005),
          radialModulation: true,
          modulationOffset: 0.35,
        });
        const grain = new NoiseEffect({ blendFunction: BlendFunction.SOFT_LIGHT, premultiply: false });
        grain.blendMode.opacity.value = 0.14;
        composer.addPass(new EffectPass(camera, fringe, grain));
      }
      if (spec.smaa) composer.addPass(new EffectPass(camera, new SMAAEffect()));
      return { composer, bloomFx, vignette };
    } catch {
      return null;
    }
  }, [spec, gl, scene, camera]);

  useEffect(() => {
    built?.composer.setSize(size.width, size.height);
  }, [built, size.width, size.height]);

  useEffect(() => () => built?.composer.dispose(), [built]);

  useEffect(() => {
    if (!built) return;
    built.bloomFx.intensity = bloom ? 0.62 : 0;
    // First person reads better with a slightly heavier frame.
    built.vignette.darkness = walking ? 0.62 : 0.5;
  }, [built, bloom, walking]);

  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = exposure;
  }, [gl, exposure]);

  // With a composer, it draws the frame (priority 1 takes over R3F's own render).
  useFrame((_, delta) => {
    if (!built) {
      gl.render(scene, camera);
      return;
    }
    built.composer.render(Math.min(delta, 0.05));
  }, 1);

  return null;
}
