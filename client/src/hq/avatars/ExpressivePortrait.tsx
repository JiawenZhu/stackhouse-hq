// High-craft stylized-3D studio portrait rig for StackHouse's Click-to-Talk Big Avatar Panel.
// Combines a cleanly sculpted chiseled 3D bust, custom tapered ribbon-blade hair strands,
// tailored shirt & blazer lapels, and a conformal high-DPI real-time Bezier facial expression
// layer (razor-sharp glossy eyes with twin catchlights, smooth eyelid blinks, expressive brows,
// nose-bridge shading, and live audio-driven viseme mouth shapes at 60 FPS).

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { AvatarAppearance } from '../../../../shared/hqTypes';
import type { VisemeFrame } from '../../voice/speakers';

const IRIS_PALETTE = ['#2563eb', '#0d9488', '#7c3aed', '#b45309', '#0284c7', '#059669'];

function hexMix(a: string, b: string, t: number): string {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
}

/** Smoothly sculpted stylized studio head geometry (balanced cheekbones, refined jawline, subtle nose). */
function sculptHeadVertex(nx: number, ny: number, nz: number, feminine: boolean): THREE.Vector3 {
  let x = nx * (feminine ? 0.77 : 0.81);
  let y = ny * 0.94;
  let z = nz * 0.85;

  // Slightly fuller upper back cranium for realistic head profile
  if (ny > 0.05 && nz < 0) {
    z -= Math.sin(Math.min(1, ny) * Math.PI * 0.5) * 0.09 * Math.abs(nz);
  }

  // Refined stylized jawline & smooth chin (balanced proportion, never pinched!)
  if (ny < -0.12) {
    const t = Math.min(1, (-ny - 0.12) / 0.88);
    const taper = feminine ? 0.28 : 0.2;
    x *= 1 - Math.pow(t, 1.8) * taper;
    // Soft jaw definition along lower sides
    const jawCorner =
      Math.exp(-Math.pow((Math.abs(nx) - 0.64) / 0.22, 2)) *
      Math.exp(-Math.pow((ny + 0.48) / 0.2, 2));
    x += Math.sign(nx) * jawCorner * (feminine ? 0.025 : 0.055);
    // Subtle natural chin contour
    if (nz > 0.1) {
      const chin = Math.exp(-Math.pow(nx / 0.3, 2)) * Math.exp(-Math.pow((ny + 0.86) / 0.24, 2));
      z += chin * (feminine ? 0.04 : 0.06);
    }
  }

  // Clean stylized frontal facial plane with delicate nose ridge
  if (nz > 0.2) {
    const cheek =
      Math.exp(-Math.pow((Math.abs(nx) - 0.52) / 0.24, 2)) *
      Math.exp(-Math.pow((ny + 0.08) / 0.22, 2));
    z += cheek * 0.02;

    // Delicate anime/stylized nose tip (clean highlight catch, zero bulbous protrusion)
    const bridge =
      Math.exp(-Math.pow(nx / 0.068, 2)) *
      Math.exp(-Math.pow((ny + 0.06) / 0.14, 2));
    const tip =
      Math.exp(-Math.pow(nx / 0.072, 2)) *
      Math.exp(-Math.pow((ny + 0.17) / 0.06, 2));
    z += bridge * 0.032 + tip * 0.046;
  }

  return new THREE.Vector3(x, y, z);
}

function createStylizedHeadGeometry(feminine: boolean): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 72, 56);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const s = sculptHeadVertex(v.x, v.y, v.z, feminine);
    pos.setXYZ(i, s.x, s.y, s.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Conformal front-face patch sharing the exact curvature of the sculpted 3D head,
 * with distortion-free planar UVs [0..1] dedicated 100% to our razor-sharp 512×512 live facial canvas!
 */
function createConformalFacePatch(feminine: boolean): THREE.BufferGeometry {
  const segX = 36;
  const segY = 36;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Cover front face azimuth [-56°..+56°] and elevation [-62°..+48°]
  const minPhi = -0.96;
  const maxPhi = 0.96;
  const minEl = -1.04;
  const maxEl = 0.78;

  for (let iy = 0; iy <= segY; iy++) {
    const ty = iy / segY; // 0 = bottom, 1 = top
    const el = minEl + ty * (maxEl - minEl);
    const cosEl = Math.cos(el);
    const ny = Math.sin(el);
    for (let ix = 0; ix <= segX; ix++) {
      const tx = ix / segX; // 0 = left, 1 = right
      const phi = minPhi + tx * (maxPhi - minPhi);
      const nx = Math.sin(phi) * cosEl;
      const nz = Math.cos(phi) * cosEl;
      const p = sculptHeadVertex(nx, ny, nz, feminine);
      // Offset slightly outward along radial front normal to prevent Z-fighting cleanly
      positions.push(p.x * 1.008, p.y * 1.006, p.z + 0.008);
      // Planar UVs mapped straight from head X/Y so canvas art has zero spherical distortion
      const u = 0.5 + p.x / 1.32;
      const v = 0.5 + p.y / 1.72;
      uvs.push(u, v);
    }
  }

  const stride = segX + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Custom tapered 3D hair blade/ribbon geometry with a crisp diamond cross-section that
 * starts full at the root, curves gracefully along `points`, and tapers to a sharp stylized tip!
 */
function createHairBladeGeometry(
  points: [number, number, number][],
  baseWidth: number,
  baseThickness: number,
  segments = 24,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const frames = curve.computeFrenetFrames(segments, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();
  const radial = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, p);
    const tangent = frames.tangents[i];
    // Outward radial normal from head center keeps ribbon flat against the skull!
    radial.copy(p).normalize();
    side.crossVectors(tangent, radial);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    else side.normalize();
    up.crossVectors(side, tangent).normalize();

    // Smooth taper: slight flare from root, razor-sharp pointed tip at end
    const rootEase = Math.min(1, t * 4.5 + 0.45);
    const tipEase = Math.pow(Math.max(0.02, 1 - t), 0.72);
    const w = baseWidth * rootEase * tipEase;
    const h = baseThickness * rootEase * tipEase;

    // 4-point diamond ring: left, outer-ridge, right, inner-ridge
    const ring: THREE.Vector3[] = [
      p.clone().addScaledVector(side, -w),
      p.clone().addScaledVector(up, h),
      p.clone().addScaledVector(side, w),
      p.clone().addScaledVector(up, -h * 0.55),
    ];
    for (let k = 0; k < 4; k++) {
      positions.push(ring[k].x, ring[k].y, ring[k].z);
      uvs.push(k / 3, t);
    }
  }

  for (let i = 0; i < segments; i++) {
    const rowA = i * 4;
    const rowB = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const kNext = (k + 1) % 4;
      indices.push(rowA + k, rowB + k, rowB + kNext);
      indices.push(rowA + k, rowB + kNext, rowA + kNext);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Soft studio hair texture with sleek anisotropic highlight sheen band. */
function makeHairTexture(hairColor: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, hexMix(hairColor, '#090b10', 0.28));
  grad.addColorStop(0.3, hairColor);
  grad.addColorStop(0.42, hexMix(hairColor, '#cbd5e1', 0.09)); // subtle silky studio hair sheen
  grad.addColorStop(0.56, hairColor);
  grad.addColorStop(1, hexMix(hairColor, '#05070c', 0.36));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  for (let x = 0; x < 256; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(x, 0, 1.5, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface FaceDrawParams {
  feminine: boolean;
  skinTone: string;
  hairColor: string;
  irisColor: string;
  gazeX: number;
  gazeY: number;
  blink: number;
  squint: number;
  jaw: number;
  wide: number;
  round: number;
  smile: number;
  browLeftY: number;
  browRightY: number;
  browLeftTilt: number;
  browRightTilt: number;
  speaking: boolean;
  thinking: boolean;
}

/**
 * Draws razor-sharp, anti-aliased stylized-anime / Arcane studio facial features
 * onto the conformal 512×512 face overlay canvas at 60 FPS (<0.15ms per frame).
 */
function drawExpressiveFace(ctx: CanvasRenderingContext2D, p: FaceDrawParams) {
  const W = 512;
  const H = 512;
  ctx.clearRect(0, 0, W, H);

  const cx = W * 0.5;
  const eyeY = H * 0.5; // Classical anime/portrait vertical eye midpoint
  const eyeGap = p.feminine ? 94 : 96;
  const eyeW = p.feminine ? 68 : 61;
  const baseEyeH = p.feminine ? 46 : 34;
  const openFactor = Math.max(0.02, (1 - p.blink) * (1 - p.squint * 0.32));
  const eyeH = baseEyeH * openFactor;

  const blushColor = p.feminine ? 'rgba(236, 114, 122, 0.26)' : 'rgba(210, 108, 96, 0.14)';
  const skinShadow = hexMix(p.skinTone, '#6b3b2c', 0.38);
  const lipColor = p.feminine ? hexMix(p.skinTone, '#c95163', 0.62) : hexMix(p.skinTone, '#a85b55', 0.38);
  const browColor = hexMix(p.hairColor, '#14171f', 0.22);

  // 1. Soft Studio Cheek Subsurface Blush
  for (const dir of [-1, 1]) {
    const bx = cx + dir * (eyeGap + 24);
    const by = eyeY + 56;
    const bg = ctx.createRadialGradient(bx, by, 4, bx, by, 54);
    bg.addColorStop(0, blushColor);
    bg.addColorStop(1, 'rgba(236, 114, 122, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.ellipse(bx, by, 54, 34, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Razor-Sharp Stylized Eyes (Left & Right)
  for (const dir of [-1, 1]) {
    const ex = cx + dir * eyeGap;
    const outerX = ex + dir * eyeW;
    const innerX = ex - dir * (eyeW * 0.88);
    const topY = eyeY - eyeH;
    const botY = eyeY + eyeH * 0.72;

    if (openFactor > 0.12) {
      // Almond eye path for clipping sclera + iris + highlights
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(innerX, eyeY + 3);
      ctx.bezierCurveTo(
        ex - dir * (eyeW * 0.35), topY - 4,
        ex + dir * (eyeW * 0.45), topY - 3,
        outerX, eyeY - (p.feminine ? 4 : 1),
      );
      ctx.bezierCurveTo(
        ex + dir * (eyeW * 0.45), botY + 3,
        ex - dir * (eyeW * 0.3), botY + 4,
        innerX, eyeY + 3,
      );
      ctx.closePath();
      ctx.clip();

      // Sclera with realistic upper-lid cast shadow gradient
      const scleraGrad = ctx.createLinearGradient(0, topY - 4, 0, botY + 4);
      scleraGrad.addColorStop(0, '#c8d0df');
      scleraGrad.addColorStop(0.26, '#f6f8fc');
      scleraGrad.addColorStop(1, '#ffffff');
      ctx.fillStyle = scleraGrad;
      ctx.fillRect(ex - eyeW - 10, eyeY - baseEyeH - 12, eyeW * 2 + 20, baseEyeH * 2 + 24);

      // Glossy Multi-Layered Iris + Pupil + Radial Fibers + Twin Catchlights
      const ix = ex + p.gazeX * 18;
      const iy = eyeY - 1 + p.gazeY * 12;
      const irisRx = p.feminine ? 35 : 29;
      const irisRy = p.feminine ? 38 : 31;

      // Deep limbal ring
      ctx.fillStyle = hexMix(p.irisColor, '#070a12', 0.72);
      ctx.beginPath();
      ctx.ellipse(ix, iy, irisRx + 2.5, irisRy + 2.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Luminous top-to-bottom anime-realistic iris gradient
      const irisGrad = ctx.createLinearGradient(0, iy - irisRy, 0, iy + irisRy);
      irisGrad.addColorStop(0, hexMix(p.irisColor, '#090d18', 0.58));
      irisGrad.addColorStop(0.42, p.irisColor);
      irisGrad.addColorStop(0.8, hexMix(p.irisColor, '#7dd3fc', 0.46));
      irisGrad.addColorStop(1, hexMix(p.irisColor, '#ffffff', 0.55));
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(ix, iy, irisRx, irisRy, 0, 0, Math.PI * 2);
      ctx.fill();

      // Crisp inner pupil
      ctx.fillStyle = '#090c14';
      ctx.beginPath();
      ctx.ellipse(ix, iy - 1, irisRx * 0.44, irisRy * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();

      // Luminous lower crescent glow inside iris
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ix, iy + 2, irisRx * 0.68, 0.35, Math.PI - 0.35);
      ctx.stroke();

      // Primary sharp studio catchlight + secondary sparkle
      ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
      ctx.beginPath();
      ctx.ellipse(ix - 8.5, iy - 8.5, 7.2, 5.6, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
      ctx.beginPath();
      ctx.arc(ix + 8, iy + 7.5, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Soft upper eyelid shadow falling across the top of iris & sclera
      const topShadow = ctx.createLinearGradient(0, topY - 4, 0, topY + 18);
      topShadow.addColorStop(0, 'rgba(15, 20, 34, 0.45)');
      topShadow.addColorStop(1, 'rgba(15, 20, 34, 0)');
      ctx.fillStyle = topShadow;
      ctx.fillRect(ex - eyeW - 8, topY - 6, eyeW * 2 + 16, 22);

      ctx.restore();

      // Crisp tapered dark upper eyelash curve with clean outer wing
      ctx.strokeStyle = '#11141d';
      ctx.lineCap = 'round';
      ctx.lineWidth = p.feminine ? 7.5 : 5.8;
      ctx.beginPath();
      ctx.moveTo(innerX, eyeY + 2);
      ctx.bezierCurveTo(
        ex - dir * (eyeW * 0.35), topY - 5,
        ex + dir * (eyeW * 0.45), topY - 4,
        outerX + dir * (p.feminine ? 6 : 2), eyeY - (p.feminine ? 7 : 1),
      );
      ctx.stroke();

      // Subtle crisp lower lash accent (outer half only for modern sleek look)
      ctx.strokeStyle = 'rgba(24, 28, 40, 0.55)';
      ctx.lineWidth = p.feminine ? 2.6 : 2.0;
      ctx.beginPath();
      ctx.moveTo(ex - dir * 8, botY + 2);
      ctx.quadraticCurveTo(ex + dir * (eyeW * 0.45), botY + 2, outerX - dir * 4, eyeY + 5);
      ctx.stroke();
    } else {
      // Graceful curved closed-eye blink arc
      ctx.strokeStyle = '#141722';
      ctx.lineCap = 'round';
      ctx.lineWidth = p.feminine ? 6.5 : 5.2;
      ctx.beginPath();
      ctx.moveTo(innerX + dir * 2, eyeY + 4);
      ctx.quadraticCurveTo(ex, eyeY + (p.smile > 0.45 ? -5 : 10), outerX + dir * 3, eyeY + 2);
      ctx.stroke();
    }

    // Crisp delicate double-eyelid crease line above eye
    ctx.strokeStyle = skinShadow;
    ctx.globalAlpha = 0.46;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(innerX + dir * 8, topY - 11);
    ctx.quadraticCurveTo(ex + dir * 4, topY - 19, outerX - dir * 4, topY - 6);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // 3. Sharp Tapered Expressive Eyebrows
  for (const dir of [-1, 1]) {
    const isLeft = dir === -1;
    const bx = cx + dir * (eyeGap + 2);
    const by = eyeY - (p.feminine ? 64 : 56) - (isLeft ? p.browLeftY : p.browRightY) * 20;
    const tilt = isLeft ? p.browLeftTilt : p.browRightTilt;
    const halfLen = p.feminine ? 54 : 60;
    const thick = p.feminine ? 8.5 : 13.5;

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(tilt);
    ctx.fillStyle = browColor;
    ctx.beginPath();
    // Sleek tapered polygon/bezier brow: fuller inner head, clean arch, sharp outer tail
    ctx.moveTo(-dir * halfLen, 3);
    ctx.quadraticCurveTo(dir * 6, -thick * 0.9, dir * halfLen, 5);
    ctx.quadraticCurveTo(dir * 4, thick * 0.25, -dir * halfLen, thick * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 4. Clean Stylized Nose Accent (delicate anime bridge shadow + tiny studio highlight)
  const noseY = eyeY + 62;
  ctx.fillStyle = skinShadow;
  ctx.globalAlpha = 0.28;
  ctx.beginPath();
  ctx.moveTo(cx + 2, eyeY + 34);
  ctx.lineTo(cx + 10, noseY);
  ctx.lineTo(cx + 1, noseY + 4);
  ctx.lineTo(cx - 5, noseY + 1);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Delicate studio nose-tip highlight dot
  ctx.fillStyle = 'rgba(255, 250, 245, 0.34)';
  ctx.beginPath();
  ctx.ellipse(cx - 1.5, noseY - 4, 3.5, 5.5, -0.15, 0, Math.PI * 2);
  ctx.fill();

  // 5. Razor-Sharp Articulated Viseme Mouth (Zero Floating Tubes!)
  const mouthY = eyeY + 114;
  const mouthHalfW = (p.feminine ? 44 : 52) * (1 + p.wide * 0.24 - p.round * 0.3);
  const openH = p.jaw * 38;
  const smileLift = p.thinking ? -3 : p.smile * 11;

  if (openH > 3.5) {
    // Open speaking mouth with crisp dark cavity, clean white upper teeth strip & soft coral tongue
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - mouthHalfW, mouthY - smileLift * 0.35);
    ctx.quadraticCurveTo(cx, mouthY - 5 - openH * 0.16, cx + mouthHalfW, mouthY - smileLift * 0.35);
    ctx.bezierCurveTo(
      cx + mouthHalfW * 0.78, mouthY + openH + 10,
      cx - mouthHalfW * 0.78, mouthY + openH + 10,
      cx - mouthHalfW, mouthY - smileLift * 0.35,
    );
    ctx.closePath();
    ctx.fillStyle = '#3b111a';
    ctx.fill();
    ctx.clip();

    // Gleaming upper teeth strip
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.roundRect(cx - mouthHalfW * 0.76, mouthY - 8, mouthHalfW * 1.52, Math.min(13, openH * 0.45 + 4), 4);
    ctx.fill();

    // Soft warm tongue curve in lower cavity
    ctx.fillStyle = '#c85a68';
    ctx.beginPath();
    ctx.ellipse(cx, mouthY + openH + 6, mouthHalfW * 0.62, Math.max(8, openH * 0.48), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Crisp upper & lower lip contour strokes
    ctx.strokeStyle = lipColor;
    ctx.lineCap = 'round';
    ctx.lineWidth = p.feminine ? 4.2 : 3.2;
    ctx.beginPath();
    ctx.moveTo(cx - mouthHalfW, mouthY - smileLift * 0.35);
    ctx.quadraticCurveTo(cx, mouthY - 6 - openH * 0.16, cx + mouthHalfW, mouthY - smileLift * 0.35);
    ctx.stroke();

    // Soft lower-lip cushion shadow beneath mouth
    ctx.strokeStyle = skinShadow;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx - mouthHalfW * 0.45, mouthY + openH + 13);
    ctx.quadraticCurveTo(cx, mouthY + openH + 17, cx + mouthHalfW * 0.45, mouthY + openH + 13);
    ctx.stroke();
    ctx.globalAlpha = 1;
  } else {
    // Sleek confident closed smile or thoughtful smirk
    const smirkShift = p.thinking ? 6 : 0;
    if (p.feminine) {
      // Soft tinted upper & lower lip wash for feminine agents
      ctx.fillStyle = lipColor;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.moveTo(cx - mouthHalfW * 0.86, mouthY - smileLift * 0.4);
      ctx.quadraticCurveTo(cx, mouthY - 8, cx + mouthHalfW * 0.86, mouthY - smileLift * 0.4);
      ctx.quadraticCurveTo(cx, mouthY + 12, cx - mouthHalfW * 0.86, mouthY - smileLift * 0.4);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Crisp center mouth line
    ctx.strokeStyle = hexMix(lipColor, '#1f1014', 0.48);
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx - mouthHalfW + smirkShift, mouthY - smileLift * 0.5);
    ctx.quadraticCurveTo(
      cx + smirkShift,
      mouthY + (p.thinking ? -1 : smileLift * 0.65),
      cx + mouthHalfW + smirkShift,
      mouthY - smileLift * (p.thinking ? 0.9 : 0.5),
    );
    ctx.stroke();

    // Subtle lower-lip studio highlight + chin dimple shadow
    ctx.strokeStyle = 'rgba(255, 245, 240, 0.32)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 14, mouthY + 8);
    ctx.quadraticCurveTo(cx, mouthY + 10, cx + 14, mouthY + 8);
    ctx.stroke();

    ctx.strokeStyle = skinShadow;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 16, mouthY + 17);
    ctx.quadraticCurveTo(cx, mouthY + 21, cx + 16, mouthY + 17);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

/** Layered sculpted 3D hair built from tapered ribbon-blade locks (zero blunt pipes or jagged edges!). */
function StylizedHair({ appearance, hairMat }: { appearance: AvatarAppearance; hairMat: THREE.Material }) {
  const blades = useMemo(() => {
    const list: THREE.BufferGeometry[] = [];
    const add = (pts: [number, number, number][], w: number, h: number) =>
      list.push(createHairBladeGeometry(pts, w, h, 22));

    if (appearance.hairStyle === 'long' || appearance.hairStyle === 'waves') {
      // Lush anime/studio side-parted bangs sweeping gracefully across the forehead
      add([[-0.22, 0.94, 0.36], [-0.04, 0.82, 0.74], [0.22, 0.52, 0.85], [0.44, 0.24, 0.78]], 0.22, 0.068);
      add([[-0.18, 0.92, 0.44], [-0.28, 0.66, 0.82], [-0.36, 0.32, 0.82]], 0.18, 0.058);
      add([[-0.06, 0.94, 0.46], [0.04, 0.64, 0.86], [0.06, 0.32, 0.87]], 0.15, 0.05);
      add([[-0.32, 0.9, 0.36], [-0.56, 0.66, 0.66], [-0.74, 0.26, 0.62], [-0.78, -0.35, 0.36]], 0.22, 0.068);
      add([[0.18, 0.94, 0.38], [0.48, 0.72, 0.66], [0.72, 0.32, 0.62], [0.8, -0.32, 0.34]], 0.22, 0.068);
      // Full layered side locks framing jaw and shoulders
      add([[-0.46, 0.8, 0.14], [-0.82, 0.28, 0.22], [-0.92, -0.38, 0.16], [-0.8, -1.24, 0.08]], 0.26, 0.085);
      add([[0.46, 0.8, 0.14], [0.82, 0.28, 0.22], [0.92, -0.38, 0.16], [0.8, -1.24, 0.08]], 0.26, 0.085);
      // Full layered rear hair drape
      add([[-0.34, 0.78, -0.4], [-0.54, 0.08, -0.76], [-0.6, -0.68, -0.68], [-0.48, -1.35, -0.48]], 0.34, 0.1);
      add([[0.0, 0.82, -0.46], [0.0, 0.08, -0.84], [0.0, -0.68, -0.74], [0.0, -1.38, -0.54]], 0.38, 0.1);
      add([[0.34, 0.78, -0.4], [0.54, 0.08, -0.76], [0.6, -0.68, -0.68], [0.48, -1.35, -0.48]], 0.34, 0.1);
    } else if (appearance.hairStyle === 'bun') {
      // Sleek parted curtain bangs sweeping across forehead + framing cheeks
      add([[-0.1, 0.94, 0.4], [-0.36, 0.72, 0.74], [-0.66, 0.34, 0.68], [-0.76, -0.14, 0.44]], 0.2, 0.062);
      add([[0.06, 0.94, 0.4], [0.36, 0.72, 0.74], [0.66, 0.34, 0.68], [0.76, -0.14, 0.44]], 0.2, 0.062);
      add([[-0.08, 0.94, 0.48], [0.12, 0.66, 0.84], [0.3, 0.34, 0.84]], 0.17, 0.054);
      add([[0.02, 0.94, 0.48], [-0.14, 0.64, 0.85], [-0.26, 0.34, 0.84]], 0.16, 0.05);
    } else {
      // Lush razor-sharp anime/studio layered swept fringe & textured modern quiff!
      add([[-0.34, 0.92, 0.34], [-0.08, 0.98, 0.68], [0.24, 0.76, 0.84], [0.54, 0.38, 0.78]], 0.24, 0.08);
      add([[-0.16, 0.96, 0.42], [0.06, 0.7, 0.84], [0.2, 0.32, 0.87]], 0.18, 0.06);
      add([[-0.28, 0.94, 0.44], [-0.22, 0.64, 0.84], [-0.16, 0.3, 0.87]], 0.17, 0.058);
      add([[0.04, 0.96, 0.42], [0.32, 0.68, 0.82], [0.46, 0.34, 0.8]], 0.18, 0.06);
      add([[-0.46, 0.86, 0.36], [-0.54, 0.56, 0.74], [-0.52, 0.26, 0.76]], 0.17, 0.056);
      // Clean full temple/sideburn sweeps
      add([[-0.6, 0.72, 0.28], [-0.78, 0.34, 0.44], [-0.8, -0.06, 0.36]], 0.18, 0.06);
      add([[0.6, 0.72, 0.28], [0.78, 0.34, 0.44], [0.8, -0.06, 0.36]], 0.18, 0.06);
      // Full textured crown volume
      add([[-0.3, 1.0, 0.12], [0.06, 1.08, 0.38], [0.46, 0.92, 0.46], [0.76, 0.56, 0.32]], 0.28, 0.09);
      add([[-0.46, 0.92, -0.05], [-0.72, 0.6, 0.1], [-0.82, 0.1, 0.08]], 0.24, 0.08);
      add([[0.0, 1.0, -0.2], [0.0, 0.92, -0.72], [0.0, 0.24, -0.88], [0.0, -0.35, -0.72]], 0.42, 0.1);
    }
    return list;
  }, [appearance.hairStyle]);

  useEffect(() => () => blades.forEach((g) => g.dispose()), [blades]);

  return (
    <group>
      {/* Smooth lush high-resolution cranial hair volume wrapping cleanly around upper & rear skull */}
      <mesh position={[0, 0.2, -0.14]} scale={[0.91, 1.02, 0.94]} material={hairMat} castShadow>
        <sphereGeometry args={[0.96, 56, 40]} />
      </mesh>
      {appearance.hairStyle === 'bun' && (
        <mesh position={[0, 0.94, -0.64]} material={hairMat} castShadow>
          <sphereGeometry args={[0.34, 28, 22]} />
        </mesh>
      )}
      {/* Sculpted tapered 3D hair ribbon blades */}
      {blades.map((geo, idx) => (
        <mesh key={idx} geometry={geo} material={hairMat} castShadow />
      ))}
    </group>
  );
}

/**
 * Razor-sharp stylized-3D studio portrait driven live by CareerVivid open-source TTS visemes.
 */
export function ExpressivePortrait({
  appearance,
  callState,
  readViseme,
}: {
  appearance: AvatarAppearance;
  callState: 'idle' | 'listening' | 'thinking' | 'speaking';
  readViseme: () => VisemeFrame;
}) {
  const feminine = appearance.gender === 'feminine';
  const headGroupRef = useRef<THREE.Group | null>(null);
  const chestGroupRef = useRef<THREE.Group | null>(null);

  const headGeo = useMemo(() => createStylizedHeadGeometry(feminine), [feminine]);
  const facePatchGeo = useMemo(() => createConformalFacePatch(feminine), [feminine]);
  useEffect(
    () => () => {
      headGeo.dispose();
      facePatchGeo.dispose();
    },
    [headGeo, facePatchGeo],
  );

  // Offscreen 512×512 canvas texture updated dynamically every frame for razor-sharp facial animation
  const { faceCanvas, faceCtx, faceTex, irisColor } = useMemo(() => {
    let hash = 0;
    for (let i = 0; i < appearance.voiceId.length; i++) hash = (hash * 31 + appearance.voiceId.charCodeAt(i)) % 997;
    const iris = IRIS_PALETTE[hash % IRIS_PALETTE.length];

    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return { faceCanvas: c, faceCtx: ctx, faceTex: tex, irisColor: iris };
  }, [appearance.voiceId]);

  useEffect(() => () => faceTex.dispose(), [faceTex]);

  // Studio PBR materials for bust, hair, clothing & glasses
  const { mats, disposables } = useMemo(() => {
    const hairTex = makeHairTexture(appearance.hairColor);
    const skin = new THREE.MeshPhysicalMaterial({
      color: appearance.skinTone,
      roughness: 0.48,
      metalness: 0.0,
      sheen: 0.3,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color('#ffd0be'),
    });
    const neckShadowSkin = new THREE.MeshStandardMaterial({
      color: hexMix(appearance.skinTone, '#4a261c', 0.18),
      roughness: 0.56,
    });
    const faceOverlay = new THREE.MeshBasicMaterial({
      map: faceTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const hair = new THREE.MeshStandardMaterial({
      map: hairTex,
      roughness: 0.42,
      metalness: 0.1,
    });
    const shirt = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.74 });
    const blazer = new THREE.MeshStandardMaterial({
      color: appearance.jacketColor ?? appearance.outfitTop,
      roughness: 0.62,
      metalness: 0.06,
    });
    const lapelPin = new THREE.MeshStandardMaterial({
      color: appearance.accentColor,
      emissive: appearance.accentColor,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.4,
    });
    const glasses = new THREE.MeshStandardMaterial({ color: '#141923', roughness: 0.16, metalness: 0.9 });
    const lens = new THREE.MeshPhysicalMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.16,
      roughness: 0.04,
      clearcoat: 1,
    });

    return {
      mats: { skin, neckShadowSkin, faceOverlay, hair, shirt, blazer, lapelPin, glasses, lens },
      disposables: [hairTex, skin, neckShadowSkin, faceOverlay, hair, shirt, blazer, lapelPin, glasses, lens],
    };
  }, [appearance, faceTex]);

  useEffect(() => () => disposables.forEach((d) => d.dispose()), [disposables]);

  const smoothJaw = useRef(0);
  const smoothWide = useRef(0);
  const smoothRound = useRef(0);
  const smoothSmile = useRef(0.45);
  const gazeX = useRef(0);
  const gazeY = useRef(0);
  const browLY = useRef(0);
  const browRY = useRef(0);
  const browLTilt = useRef(0);
  const browRTilt = useRef(0);

  // Paint initial neutral expressive frame immediately on mount so frame 0 is already crisp!
  useEffect(() => {
    drawExpressiveFace(faceCtx, {
      feminine,
      skinTone: appearance.skinTone,
      hairColor: appearance.hairColor,
      irisColor,
      gazeX: 0,
      gazeY: 0,
      blink: 0,
      squint: 0.06,
      jaw: 0,
      wide: 0.15,
      round: 0,
      smile: 0.48,
      browLeftY: 0.05,
      browRightY: 0.05,
      browLeftTilt: -0.04,
      browRightTilt: 0.04,
      speaking: false,
      thinking: false,
    });
    faceTex.needsUpdate = true;
  }, [faceCanvas, faceCtx, faceTex, feminine, appearance.skinTone, appearance.hairColor, irisColor]);

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = clock.elapsedTime;
    const vis = readViseme();

    const targetJaw = callState === 'speaking' ? Math.max(0.08, Math.min(1, vis.jawOpen * 1.25)) : 0;
    const targetWide = callState === 'speaking' ? vis.lipWide : callState === 'listening' ? 0.25 : 0.12;
    const targetRound = callState === 'speaking' ? vis.lipRound : 0;
    const targetSmile =
      callState === 'listening' ? 0.72 : callState === 'thinking' ? 0.05 : callState === 'speaking' ? 0.36 : 0.5;

    smoothJaw.current = THREE.MathUtils.lerp(smoothJaw.current, targetJaw, Math.min(1, dt * 24));
    smoothWide.current = THREE.MathUtils.lerp(smoothWide.current, targetWide, Math.min(1, dt * 16));
    smoothRound.current = THREE.MathUtils.lerp(smoothRound.current, targetRound, Math.min(1, dt * 18));
    smoothSmile.current = THREE.MathUtils.lerp(smoothSmile.current, targetSmile, Math.min(1, dt * 7));

    // Natural eye blinking (crisp blink + occasional double blink)
    const cycle = t % 4.2;
    let blink = 0;
    if (cycle > 3.96) {
      blink = Math.sin(((cycle - 3.96) / 0.24) * Math.PI);
    } else if (Math.floor(t / 4.2) % 3 === 0 && cycle > 3.6 && cycle < 3.8) {
      blink = Math.sin(((cycle - 3.6) / 0.2) * Math.PI);
    }

    // Lively gaze saccades
    const tGazeX =
      callState === 'thinking'
        ? 0.42 + Math.sin(t * 0.9) * 0.08
        : Math.sin(t * 0.65) * 0.12 + (Math.sin(t * 2.1) > 0.93 ? 0.16 : 0);
    const tGazeY = callState === 'thinking' ? -0.32 : Math.cos(t * 0.5) * 0.07;
    gazeX.current = THREE.MathUtils.lerp(gazeX.current, tGazeX, Math.min(1, dt * 11));
    gazeY.current = THREE.MathUtils.lerp(gazeY.current, tGazeY, Math.min(1, dt * 11));

    // Expressive eyebrow targets per emotional state
    let tBrowLY = 0.05;
    let tBrowRY = 0.05;
    let tBrowLT = -0.04;
    let tBrowRT = 0.04;
    if (callState === 'speaking') {
      const beat = smoothJaw.current * 0.42 + Math.sin(t * 2.8) * 0.08;
      tBrowLY = 0.14 + beat;
      tBrowRY = 0.14 + beat;
      tBrowLT = -0.08;
      tBrowRT = 0.08;
    } else if (callState === 'listening') {
      tBrowLY = 0.3;
      tBrowRY = 0.3;
      tBrowLT = -0.1;
      tBrowRT = 0.1;
    } else if (callState === 'thinking') {
      tBrowLY = -0.18;
      tBrowRY = 0.35;
      tBrowLT = 0.14;
      tBrowRT = 0.02;
    }
    browLY.current = THREE.MathUtils.lerp(browLY.current, tBrowLY, Math.min(1, dt * 9));
    browRY.current = THREE.MathUtils.lerp(browRY.current, tBrowRY, Math.min(1, dt * 9));
    browLTilt.current = THREE.MathUtils.lerp(browLTilt.current, tBrowLT, Math.min(1, dt * 9));
    browRTilt.current = THREE.MathUtils.lerp(browRTilt.current, tBrowRT, Math.min(1, dt * 9));

    drawExpressiveFace(faceCtx, {
      feminine,
      skinTone: appearance.skinTone,
      hairColor: appearance.hairColor,
      irisColor,
      gazeX: gazeX.current,
      gazeY: gazeY.current,
      blink,
      squint: callState === 'thinking' ? 0.35 : callState === 'listening' ? 0.0 : 0.08,
      jaw: smoothJaw.current,
      wide: smoothWide.current,
      round: smoothRound.current,
      smile: smoothSmile.current,
      browLeftY: browLY.current,
      browRightY: browRY.current,
      browLeftTilt: browLTilt.current,
      browRightTilt: browRTilt.current,
      speaking: callState === 'speaking',
      thinking: callState === 'thinking',
    });
    faceTex.needsUpdate = true;

    // Expressive 3D head gestures & subtle studio chest breathing
    if (headGroupRef.current && chestGroupRef.current) {
      chestGroupRef.current.position.y = -1.56 + Math.sin(t * 1.55) * 0.014;
      if (callState === 'speaking') {
        headGroupRef.current.rotation.y = THREE.MathUtils.lerp(headGroupRef.current.rotation.y, Math.sin(t * 1.35) * 0.12, dt * 6);
        headGroupRef.current.rotation.x = THREE.MathUtils.lerp(headGroupRef.current.rotation.x, Math.sin(t * 2.1) * 0.04 - smoothJaw.current * 0.04, dt * 8);
        headGroupRef.current.rotation.z = THREE.MathUtils.lerp(headGroupRef.current.rotation.z, Math.cos(t * 1.05) * 0.045, dt * 6);
      } else if (callState === 'listening') {
        headGroupRef.current.rotation.y = THREE.MathUtils.lerp(headGroupRef.current.rotation.y, -0.05 + Math.sin(t * 0.8) * 0.04, dt * 5);
        headGroupRef.current.rotation.x = THREE.MathUtils.lerp(headGroupRef.current.rotation.x, 0.03 + Math.sin(t * 2.2) * 0.03, dt * 5);
        headGroupRef.current.rotation.z = THREE.MathUtils.lerp(headGroupRef.current.rotation.z, 0.065, dt * 5);
      } else if (callState === 'thinking') {
        headGroupRef.current.rotation.y = THREE.MathUtils.lerp(headGroupRef.current.rotation.y, 0.16, dt * 4);
        headGroupRef.current.rotation.x = THREE.MathUtils.lerp(headGroupRef.current.rotation.x, -0.06, dt * 4);
        headGroupRef.current.rotation.z = THREE.MathUtils.lerp(headGroupRef.current.rotation.z, -0.06, dt * 4);
      } else {
        headGroupRef.current.rotation.y = THREE.MathUtils.lerp(headGroupRef.current.rotation.y, Math.sin(t * 0.55) * 0.06, dt * 4);
        headGroupRef.current.rotation.x = THREE.MathUtils.lerp(headGroupRef.current.rotation.x, Math.sin(t * 0.85) * 0.02, dt * 4);
        headGroupRef.current.rotation.z = THREE.MathUtils.lerp(headGroupRef.current.rotation.z, 0.015 * Math.cos(t * 0.6), dt * 4);
      }
    }
  });

  return (
    <group position={[0, 0.06, 0]} scale={0.42}>
      {/* Clean Tailored Tech-Founder Wardrobe (Seamless Sculpted Blazer + Clean Collar Rim + Glowing Accent Pin) */}
      <group ref={chestGroupRef} position={[0, -1.56, -0.06]}>
        {/* Smooth sculpted blazer shoulders & torso */}
        <mesh position={[0, -0.2, -0.02]} scale={[1.42, 0.86, 0.6]} material={mats.blazer} castShadow>
          <sphereGeometry args={[1.08, 36, 26]} />
        </mesh>
        {/* Clean crisp studio collar rim hugging the neck seamlessly */}
        <mesh position={[0, 0.44, -0.02]} rotation={[Math.PI / 2 - 0.14, 0, 0]} material={mats.shirt}>
          <torusGeometry args={[0.32, 0.055, 14, 32]} />
        </mesh>
        <mesh position={[0, 0.38, -0.02]} rotation={[Math.PI / 2 - 0.14, 0, 0]} material={mats.blazer}>
          <torusGeometry args={[0.37, 0.075, 14, 32]} />
        </mesh>
        {/* Glowing subtle tech lapel pin */}
        <mesh position={[0.46, 0.18, 0.56]} rotation={[0.35, 0.2, 0]} material={mats.lapelPin}>
          <cylinderGeometry args={[0.042, 0.042, 0.024, 18]} />
        </mesh>
      </group>

      {/* Slender Anatomical Neck */}
      <mesh position={[0, -0.92, -0.08]} material={mats.neckShadowSkin} castShadow>
        <cylinderGeometry args={[0.25, 0.31, 0.72, 28]} />
      </mesh>

      {/* Articulated Stylized 3D Head */}
      <group ref={headGroupRef} position={[0, 0.06, 0]}>
        {/* Sculpted chiseled head base */}
        <mesh geometry={headGeo} material={mats.skin} castShadow receiveShadow />

        {/* Conformal HD real-time Bezier facial feature layer */}
        <mesh geometry={facePatchGeo} material={mats.faceOverlay} />

        {/* Subtle sculpted ears */}
        {[-0.73, 0.73].map((ex, i) => (
          <mesh
            key={i}
            position={[ex, -0.06, -0.06]}
            rotation={[0, i === 0 ? -0.24 : 0.24, i === 0 ? 0.12 : -0.12]}
            scale={[0.36, 0.92, 0.55]}
            material={mats.skin}
          >
            <sphereGeometry args={[0.19, 18, 16]} />
          </mesh>
        ))}

        {/* Sleek designer thin-wire glasses aligned to eye midpoint */}
        {appearance.glasses && (
          <group position={[0, 0.0, 0.9]}>
            {[-0.28, 0.28].map((gx, i) => (
              <group key={i} position={[gx, 0, 0]}>
                <mesh material={mats.glasses}>
                  <torusGeometry args={[0.205, 0.014, 10, 32]} />
                </mesh>
                <mesh material={mats.lens}>
                  <circleGeometry args={[0.195, 24]} />
                </mesh>
              </group>
            ))}
            <mesh position={[0, 0.02, 0.008]} material={mats.glasses}>
              <boxGeometry args={[0.15, 0.016, 0.016]} />
            </mesh>
            {[-0.49, 0.49].map((tx, i) => (
              <mesh key={i} position={[tx, 0.02, -0.4]} material={mats.glasses}>
                <boxGeometry args={[0.016, 0.016, 0.78]} />
              </mesh>
            ))}
          </group>
        )}

        {/* Tapered sculpted 3D hair locks */}
        <StylizedHair appearance={appearance} hairMat={mats.hair} />
      </group>
    </group>
  );
}
