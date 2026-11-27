// Procedural PBR materials & live CanvasTexture display generators for StackHouse.
// Uses MeshStandardMaterial / MeshPhysicalMaterial with procedural roughness & bump maps
// so the architectural cutaway looks crisp and realistic at 60 FPS with zero external asset deps.

import * as THREE from 'three';
import type { BuildingFloor, RepoAgent } from '../../../../shared/hqTypes';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function makeWoodTexture(base: string, grain: string, plankLines: string, repeatX = 4, repeatY = 2): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  const planks = 8;
  const ph = 512 / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(0, y, 512, ph);
    // Subtle wood grain streaks
    ctx.strokeStyle = grain;
    ctx.lineWidth = 1.2;
    for (let g = 0; g < 18; g++) {
      const gy = y + (g + 0.5) * (ph / 18);
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(170, gy + Math.sin(i + g) * 3, 340, gy - Math.cos(i + g) * 3, 512, gy);
      ctx.stroke();
    }
    // Plank seam
    ctx.fillStyle = plankLines;
    ctx.fillRect(0, y, 512, 1.5);
    const joint = ((i * 173 + 90) % 440) + 36;
    ctx.fillRect(joint, y, 1.5, ph);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

function makeConcreteTexture(base = '#94989d', dark = '#7e8389', repeatX = 2, repeatY = 3): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  // Subtle aggregate speckles
  for (let i = 0; i < 2400; i++) {
    const x = (i * 97) % 512;
    const y = (i * 193 + (i % 7) * 31) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.055)';
    ctx.fillRect(x, y, 3, 3);
  }
  // Architectural board-form panel joints & tie holes
  ctx.strokeStyle = dark;
  ctx.lineWidth = 2;
  for (let y = 0; y < 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(30,32,36,0.28)';
  for (let y = 64; y < 512; y += 128) {
    for (let x = 64; x < 512; x += 128) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

function makeBrickTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#c8c2b8'; // mortar
  ctx.fillRect(0, 0, 512, 512);
  const rows = 16;
  const cols = 6;
  const rh = 512 / rows;
  const cw = 512 / cols;
  const tones = ['#9d5c48', '#8c4e3d', '#a96752', '#7f4637', '#965744'];
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cw / 2);
    for (let col = -1; col <= cols; col++) {
      ctx.fillStyle = tones[(r * 5 + col + 12) % tones.length];
      ctx.fillRect(col * cw + offset + 3, r * rh + 3, cw - 6, rh - 6);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 4);
  tex.anisotropy = 4;
  return tex;
}

function makeMarbleTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.fillStyle = '#f4f2ee';
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = 'rgba(130,136,146,0.22)';
  for (let i = 0; i < 16; i++) {
    ctx.lineWidth = 1 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(0, (i * 29) % 256);
    ctx.bezierCurveTo(160, (i * 53) % 256, 330, (i * 71) % 256, 512, (i * 41) % 256);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePingPongTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.fillStyle = '#1b3a5c';
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 240);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(8, 128);
  ctx.lineTo(504, 128);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWhiteboardTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 512);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 1024, 512);
  // Subtle dot grid
  ctx.fillStyle = '#cbd5e1';
  for (let x = 24; x < 1024; x += 32) {
    for (let y = 24; y < 512; y += 32) {
      ctx.fillRect(x, y, 2, 2);
    }
  }
  // Architecture diagram boxes
  const boxes = [
    { x: 60, y: 110, w: 180, h: 86, label: 'Voice STT + VAD', color: '#0ea5e9' },
    { x: 320, y: 110, w: 195, h: 86, label: 'Gemini Nano Brain', color: '#8b5cf6' },
    { x: 600, y: 80, w: 190, h: 74, label: 'Pocket / Kokoro TTS', color: '#10b981' },
    { x: 600, y: 200, w: 190, h: 74, label: 'Runtime Dispatch', color: '#f59e0b' },
    { x: 320, y: 290, w: 220, h: 80, label: 'GitHub RepoContext', color: '#ec4899' },
  ];
  ctx.font = 'bold 20px ui-sans-serif, system-ui, sans-serif';
  for (const b of boxes) {
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 4;
    ctx.fillStyle = `${b.color}18`;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeRect(b.x, b.y, b.w, b.h);
    ctx.fillStyle = '#0f172a';
    ctx.fillText(b.label, b.x + 14, b.y + 48);
  }
  // Arrows
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;
  const arrow = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  arrow(240, 152, 320, 152);
  arrow(515, 138, 600, 118);
  arrow(515, 175, 600, 232);
  arrow(425, 290, 425, 196);
  // Sticky notes on right
  const stickies = [
    { x: 845, y: 70, c: '#fef08a', t: 'TTFT < 250ms' },
    { x: 845, y: 170, c: '#bbf7d0', t: 'WebGPU fp32' },
    { x: 845, y: 270, c: '#fecdd3', t: '60 FPS Cutaway' },
  ];
  ctx.font = 'bold 16px ui-sans-serif, system-ui, sans-serif';
  for (const s of stickies) {
    ctx.fillStyle = s.c;
    ctx.fillRect(s.x, s.y, 135, 78);
    ctx.fillStyle = '#1e293b';
    ctx.fillText(s.t, s.x + 12, s.y + 44);
  }
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 26px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('THE LAB — AGENT ARCHITECTURE & VOICE PIPELINE', 60, 54);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface PbrPalette {
  oakFloor: THREE.MeshStandardMaterial;
  blondeOak: THREE.MeshStandardMaterial;
  darkWalnut: THREE.MeshStandardMaterial;
  cedarDeck: THREE.MeshStandardMaterial;
  slateFloor: THREE.MeshStandardMaterial;
  travertineFloor: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  brickPier: THREE.MeshStandardMaterial;
  terracottaWall: THREE.MeshStandardMaterial;
  warmPlaster: THREE.MeshStandardMaterial;
  darkSlateWall: THREE.MeshStandardMaterial;
  blackSteel: THREE.MeshStandardMaterial;
  aluminum: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  marble: THREE.MeshStandardMaterial;
  poolFelt: THREE.MeshStandardMaterial;
  pingPongTop: THREE.MeshStandardMaterial;
  whiteboard: THREE.MeshStandardMaterial;
  leatherCaramel: THREE.MeshStandardMaterial;
  fabricCharcoal: THREE.MeshStandardMaterial;
  foliage: THREE.MeshStandardMaterial;
  foliageDark: THREE.MeshStandardMaterial;
  lawn: THREE.MeshStandardMaterial;
  asphalt: THREE.MeshStandardMaterial;
  slideMetal: THREE.MeshPhysicalMaterial;
  glassPod: THREE.MeshPhysicalMaterial;
  glassRailing: THREE.MeshPhysicalMaterial;
  coveLight: THREE.MeshBasicMaterial;
  stringLightBulb: THREE.MeshBasicMaterial;
}

let cachedPalette: PbrPalette | null = null;

export function getPbrPalette(): PbrPalette {
  if (cachedPalette) return cachedPalette;

  const oakTex = makeWoodTexture('#c79d6c', 'rgba(92,58,28,0.18)', 'rgba(65,38,16,0.36)', 6, 3);
  const blondeTex = makeWoodTexture('#d8bc93', 'rgba(130,96,58,0.16)', 'rgba(92,68,40,0.28)', 6, 3);
  const walnutTex = makeWoodTexture('#5c3d28', 'rgba(28,15,8,0.26)', 'rgba(18,10,5,0.46)', 6, 3);
  const cedarTex = makeWoodTexture('#9d6b43', 'rgba(58,34,16,0.25)', 'rgba(42,24,10,0.46)', 6, 3);
  const concreteTex = makeConcreteTexture('#8a9099', '#6e757f', 2, 3);
  const slateTex = makeConcreteTexture('#2c333f', '#1d222b', 4, 2);
  const travertineTex = makeConcreteTexture('#ddd4c6', '#c2b6a4', 5, 2);
  const brickTex = makeBrickTexture();
  const marbleTex = makeMarbleTexture();
  const pingPongTex = makePingPongTexture();
  const wbTex = makeWhiteboardTexture();

  cachedPalette = {
    oakFloor: new THREE.MeshStandardMaterial({ map: oakTex, bumpMap: oakTex, bumpScale: 0.015, roughness: 0.4, metalness: 0.04 }),
    blondeOak: new THREE.MeshStandardMaterial({ map: blondeTex, bumpMap: blondeTex, bumpScale: 0.014, roughness: 0.44, metalness: 0.03 }),
    darkWalnut: new THREE.MeshStandardMaterial({ map: walnutTex, bumpMap: walnutTex, bumpScale: 0.018, roughness: 0.34, metalness: 0.06 }),
    cedarDeck: new THREE.MeshStandardMaterial({ map: cedarTex, bumpMap: cedarTex, bumpScale: 0.022, roughness: 0.58, metalness: 0.02 }),
    slateFloor: new THREE.MeshStandardMaterial({ map: slateTex, bumpMap: slateTex, bumpScale: 0.012, roughness: 0.36, metalness: 0.14 }),
    travertineFloor: new THREE.MeshStandardMaterial({ map: travertineTex, bumpMap: travertineTex, bumpScale: 0.014, roughness: 0.32, metalness: 0.04 }),
    concrete: new THREE.MeshStandardMaterial({ map: concreteTex, bumpMap: concreteTex, bumpScale: 0.028, roughness: 0.78, metalness: 0.05 }),
    concreteDark: new THREE.MeshStandardMaterial({ color: '#262b34', roughness: 0.72, metalness: 0.16 }),
    brickPier: new THREE.MeshStandardMaterial({ map: brickTex, bumpMap: brickTex, bumpScale: 0.038, roughness: 0.84, metalness: 0.02 }),
    terracottaWall: new THREE.MeshStandardMaterial({ color: '#c4684b', roughness: 0.82, metalness: 0.02 }),
    warmPlaster: new THREE.MeshStandardMaterial({ color: '#e6dfd4', roughness: 0.86, metalness: 0.01 }),
    darkSlateWall: new THREE.MeshStandardMaterial({ color: '#1c222d', roughness: 0.74, metalness: 0.14 }),
    blackSteel: new THREE.MeshStandardMaterial({ color: '#1b1f26', roughness: 0.32, metalness: 0.85 }),
    aluminum: new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.24, metalness: 0.88 }),
    brass: new THREE.MeshStandardMaterial({ color: '#d4a653', roughness: 0.28, metalness: 0.86 }),
    marble: new THREE.MeshStandardMaterial({ map: marbleTex, roughness: 0.18, metalness: 0.05 }),
    poolFelt: new THREE.MeshStandardMaterial({ color: '#136f4a', roughness: 0.92, metalness: 0.0 }),
    pingPongTop: new THREE.MeshStandardMaterial({ map: pingPongTex, roughness: 0.55, metalness: 0.04 }),
    whiteboard: new THREE.MeshStandardMaterial({ map: wbTex, roughness: 0.22, metalness: 0.04 }),
    leatherCaramel: new THREE.MeshStandardMaterial({ color: '#9c5a32', roughness: 0.48, metalness: 0.05 }),
    fabricCharcoal: new THREE.MeshStandardMaterial({ color: '#333b48', roughness: 0.88, metalness: 0.0 }),
    foliage: new THREE.MeshStandardMaterial({ color: '#3e7d45', roughness: 0.78, metalness: 0.0 }),
    foliageDark: new THREE.MeshStandardMaterial({ color: '#2d5e35', roughness: 0.82, metalness: 0.0 }),
    lawn: new THREE.MeshStandardMaterial({ color: '#4d7c47', roughness: 0.94, metalness: 0.0 }),
    asphalt: new THREE.MeshStandardMaterial({ color: '#2f343c', roughness: 0.9, metalness: 0.02 }),
    slideMetal: new THREE.MeshPhysicalMaterial({
      color: '#d97352',
      roughness: 0.18,
      metalness: 0.42,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    }),
    glassPod: new THREE.MeshPhysicalMaterial({
      color: '#d9f0ff',
      transparent: true,
      opacity: 0.3,
      roughness: 0.06,
      metalness: 0.05,
      transmission: 0.55,
      ior: 1.48,
      thickness: 0.15,
      depthWrite: false,
    }),
    glassRailing: new THREE.MeshPhysicalMaterial({
      color: '#cce7ff',
      transparent: true,
      opacity: 0.24,
      roughness: 0.05,
      metalness: 0.08,
      depthWrite: false,
    }),
    // HDR > 1.0 emissive colors trigger selective bloom cleanly!
    coveLight: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.25, 0.95), toneMapped: false }),
    stringLightBulb: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.85, 0.9), toneMapped: false }),
  };

  return cachedPalette;
}

/** Generate a crisp live desk monitor CanvasTexture reflecting an agent's repo & runtime. */
export function createDeskMonitorTexture(agent?: RepoAgent): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 288);
  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, 512, 288);

  // Top bar
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 512, 34);
  ctx.fillStyle = '#ef4444';
  ctx.beginPath(); ctx.arc(16, 17, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath(); ctx.arc(32, 17, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#22c55e';
  ctx.beginPath(); ctx.arc(48, 17, 5, 0, Math.PI * 2); ctx.fill();

  const title = agent ? `${agent.repo.name} · ${agent.repo.activeBranch}` : 'stackhouse-workstation';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(title.slice(0, 40), 70, 22);

  if (agent) {
    const statusColor =
      agent.state === 'working'
        ? '#38bdf8'
        : agent.state === 'thinking'
          ? '#a855f7'
          : agent.state === 'waiting_approval'
            ? '#f59e0b'
            : '#22c55e';
    ctx.fillStyle = statusColor;
    ctx.fillRect(390, 8, 110, 18);
    ctx.fillStyle = '#090d16';
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.fillText(agent.state.toUpperCase().slice(0, 12), 398, 21);

    ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, monospace';
    const lines = [
      `$ runtime: ${agent.runtime} (${agent.model})`,
      `$ ci: ${agent.repo.ciStatus.toUpperCase()} | PRs: ${agent.repo.openPrs.length} | Issues: ${agent.repo.openIssues.length}`,
      agent.currentTask ? `> task: ${agent.currentTask}` : `> status: ${agent.statusDetail}`,
      agent.lastTool ? `  tool -> ${agent.lastTool}` : `  commit -> ${agent.repo.recentCommits[0]?.sha.slice(0, 7) ?? 'HEAD'}`,
      ...agent.recentLogs.slice(-4).map((l) => `  ${l.text}`),
    ];
    lines.forEach((line, idx) => {
      ctx.fillStyle = idx === 0 ? '#38bdf8' : idx === 1 ? '#4ade80' : '#cbd5e1';
      ctx.fillText(line.slice(0, 56), 16, 66 + idx * 26);
    });
  } else {
    ctx.fillStyle = '#64748b';
    ctx.font = '15px ui-monospace, monospace';
    ctx.fillText('// Ready for GitHub repository assignment', 20, 110);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Generate the Ops Control Floor 03 live CI/CD + PR + Terminal wall monitor CanvasTexture. */
export function createOpsWallTexture(agents: RepoAgent[]): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 384);
  ctx.fillStyle = '#060c18';
  ctx.fillRect(0, 0, 1024, 384);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 1024, 48);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('OPS CONTROL // LIVE CI/CD & MULTI-RUNTIME TELEMETRY', 24, 31);

  const active = agents.filter((a) => a.state === 'working' || a.state === 'thinking').length;
  const passing = agents.filter((a) => a.repo.ciStatus === 'passing').length;
  ctx.fillStyle = '#22c55e';
  ctx.font = 'bold 18px ui-monospace, monospace';
  ctx.fillText(`ACTIVE: ${active}/${agents.length}   CI GREEN: ${passing}/${agents.length}`, 680, 31);

  // Repo status rows
  ctx.font = '16px ui-monospace, monospace';
  const rows = agents.slice(0, 8);
  rows.forEach((a, i) => {
    const col = i < 4 ? 0 : 1;
    const row = i % 4;
    const x = 24 + col * 500;
    const y = 74 + row * 72;
    ctx.fillStyle = '#0f1b2e';
    ctx.fillRect(x, y, 476, 58);
    ctx.strokeStyle = a.repo.ciStatus === 'failing' ? '#ef4444' : a.state === 'working' ? '#38bdf8' : '#1e293b';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, 476, 58);

    ctx.fillStyle = a.repo.ciStatus === 'failing' ? '#f87171' : '#4ade80';
    ctx.beginPath();
    ctx.arc(x + 18, y + 29, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.fillText(`${a.repo.name} [${a.runtime}]`, x + 34, y + 25);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px ui-monospace, monospace';
    ctx.fillText(`${a.state.toUpperCase()} · ${a.repo.activeBranch} · PRs:${a.repo.openPrs.length} · ${a.statusDetail}`.slice(0, 56), x + 34, y + 46);
    ctx.font = '16px ui-monospace, monospace';
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Generate Floor 05 Bridge executive GitHub Org KPI wall screen CanvasTexture. */
export function createKpiWallTexture(agents: RepoAgent[], floors: BuildingFloor[]): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 384);
  ctx.fillStyle = '#0a0f1c';
  ctx.fillRect(0, 0, 1024, 384);

  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 24px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('THE BRIDGE — GITHUB ORGANIZATION KPI TELEMETRY', 28, 44);

  const openPrs = agents.reduce((s, a) => s + a.repo.openPrs.length, 0);
  const openIssues = agents.reduce((s, a) => s + a.repo.openIssues.length, 0);
  const passing = agents.filter((a) => a.repo.ciStatus === 'passing').length;
  const passPct = agents.length ? Math.round((passing / agents.length) * 100) : 100;

  const cards = [
    { label: 'REPOS / AGENTS', val: String(agents.length), color: '#38bdf8' },
    { label: 'OPEN PRs', val: String(openPrs), color: '#a855f7' },
    { label: 'OPEN ISSUES', val: String(openIssues), color: '#f59e0b' },
    { label: 'CI HEALTH', val: `${passPct}%`, color: '#22c55e' },
  ];
  cards.forEach((card, i) => {
    const x = 28 + i * 244;
    ctx.fillStyle = '#111827';
    ctx.fillRect(x, 70, 224, 118);
    ctx.strokeStyle = card.color;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, 70, 224, 118);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(card.label, x + 18, 100);
    ctx.fillStyle = card.color;
    ctx.font = 'bold 48px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(card.val, x + 18, 162);
  });

  // Velocity bar chart across floors
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 15px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('DEPARTMENT DEPLOYMENT VELOCITY', 28, 226);

  const bars = [0.65, 0.82, 0.74, 0.94, 0.88, 0.96, 0.78, 0.91, 0.85, 0.98, 0.72, 0.89];
  bars.forEach((v, idx) => {
    const bx = 28 + idx * 78;
    const bh = v * 106;
    ctx.fillStyle = idx % 2 === 0 ? '#f59e0b' : '#38bdf8';
    ctx.fillRect(bx, 352 - bh, 52, bh);
  });

  ctx.fillStyle = '#64748b';
  ctx.font = '14px ui-monospace, monospace';
  ctx.fillText(`FLOORS ONLINE: ${floors.length}`, 810, 44);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
