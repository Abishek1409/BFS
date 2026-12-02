// Shared PBR materials for the Live Map scene (Req 3.2).
// Created once per scene mount and provided to all scene components via context.
// Wood and floor use small procedural canvas textures, so nothing is downloaded.
import { createContext, useContext } from 'react';
import {
  BackSide, CanvasTexture, Color, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
  RepeatWrapping, SRGBColorSpace, type Material, type Texture,
} from 'three';
import type { SceneTheme } from '../lib/theme.ts';

export interface SceneMaterials {
  instanced: MeshStandardMaterial;   // white base, tinted per instance
  floor: MeshStandardMaterial;
  rug: MeshStandardMaterial;
  wall: MeshStandardMaterial;
  wainscot: MeshStandardMaterial;
  baseboard: MeshStandardMaterial;
  wood: MeshStandardMaterial;
  woodDark: MeshStandardMaterial;
  counter: MeshStandardMaterial;
  stone: MeshStandardMaterial;       // counter tops
  trim: MeshStandardMaterial;
  metal: MeshStandardMaterial;
  glass: MeshPhysicalMaterial;
  juice: MeshStandardMaterial;
  leaf: MeshStandardMaterial;
  pot: MeshStandardMaterial;
  screen: MeshStandardMaterial;
  bulb: MeshBasicMaterial;
  steam: MeshBasicMaterial;
  gold: MeshBasicMaterial;           // unlit gold for rings
  goldWall: MeshStandardMaterial;    // textured gold wall panels, like the shop
  pillar: MeshStandardMaterial;      // black ribbed pillars between the gold panels
  curtain: MeshStandardMaterial;     // beige curtains behind the counters
  ceiling: MeshStandardMaterial;     // white ceiling with black crisscross beams (seen from below)
  led: MeshBasicMaterial;            // white LED strip lights
  steel: MeshStandardMaterial;       // stainless steel counters
  textures: Texture[];
}

const std = (color: string | Color, extra: Partial<MeshStandardMaterial> = {}) =>
  Object.assign(new MeshStandardMaterial({ color, roughness: 0.6, metalness: 0 }), extra);

/** Small seeded random so the procedural textures look the same on every load. */
function seeded(start: number) {
  let seed = start;
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D, rnd: () => number) => void, seed = 11): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  draw(g, seeded(seed));
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Gold textured wall panel with fine vertical ribs and darker mottling (the shop's walls). */
const goldWallTexture = () => canvasTexture(256, 512, (g, rnd) => {
  g.fillStyle = '#b8862e'; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 260; i++) {
    const dark = rnd() < 0.55;
    g.fillStyle = dark ? `rgba(92, 58, 14, ${0.18 + rnd() * 0.25})` : `rgba(240, 196, 98, ${0.15 + rnd() * 0.25})`;
    g.beginPath();
    g.ellipse(rnd() * 256, rnd() * 512, 4 + rnd() * 16, 6 + rnd() * 26, rnd() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  for (let x = 0; x < 256; x += 8) {
    g.fillStyle = 'rgba(60, 36, 8, 0.35)'; g.fillRect(x, 0, 2, 512);
    g.fillStyle = 'rgba(255, 222, 140, 0.18)'; g.fillRect(x + 3, 0, 2, 512);
  }
}, 21);

/** Black pillar cladding with thin vertical grooves. */
const pillarTexture = () => canvasTexture(128, 256, g => {
  g.fillStyle = '#121212'; g.fillRect(0, 0, 128, 256);
  for (let x = 0; x < 128; x += 10) {
    g.fillStyle = '#2a2a2a'; g.fillRect(x, 0, 3, 256);
    g.fillStyle = '#050505'; g.fillRect(x + 4, 0, 2, 256);
  }
}, 5);

/** Dark grey floor tiles with grout lines. */
const tileTexture = () => canvasTexture(512, 512, (g, rnd) => {
  const n = 4, s = 512 / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const l = 20 + rnd() * 5;
    g.fillStyle = `hsl(24, 8%, ${l}%)`;
    g.fillRect(i * s, j * s, s, s);
    for (let k = 0; k < 40; k++) {
      g.fillStyle = `rgba(255,255,255,${rnd() * 0.04})`;
      g.fillRect(i * s + rnd() * s, j * s + rnd() * s, 2 + rnd() * 6, 2 + rnd() * 6);
    }
  }
  g.strokeStyle = 'rgba(8, 6, 5, 0.8)'; g.lineWidth = 3;
  for (let i = 0; i <= n; i++) {
    g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, 512); g.stroke();
    g.beginPath(); g.moveTo(0, i * s); g.lineTo(512, i * s); g.stroke();
  }
}, 9);

/** Beige curtain folds. */
const curtainTexture = () => canvasTexture(256, 64, g => {
  for (let x = 0; x < 256; x++) {
    const l = 62 + 14 * Math.sin((x / 256) * Math.PI * 2 * 8);
    g.fillStyle = `hsl(32, 48%, ${l}%)`;
    g.fillRect(x, 0, 1, 64);
  }
}, 3);

/** White ceiling panels crossed by thick black beams at odd angles. */
const ceilingTexture = () => canvasTexture(1024, 1024, (g, rnd) => {
  g.fillStyle = '#d9d4cc'; g.fillRect(0, 0, 1024, 1024);
  // jittered grid points, then beams between neighbours, so the panels are irregular triangles
  const n = 6, s = 1024 / n;
  const pt: Array<[number, number]>[] = [];
  for (let i = 0; i <= n; i++) {
    pt.push([]);
    for (let j = 0; j <= n; j++) {
      const edge = i === 0 || j === 0 || i === n || j === n;
      pt[i].push([i * s + (edge ? 0 : (rnd() - 0.5) * s * 0.7), j * s + (edge ? 0 : (rnd() - 0.5) * s * 0.7)]);
    }
  }
  const beam = (a: [number, number], b: [number, number]) => {
    g.strokeStyle = '#141414'; g.lineWidth = 16; g.lineCap = 'round';
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    g.strokeStyle = 'rgba(200, 170, 110, 0.55)'; g.lineWidth = 2; g.setLineDash([6, 10]);
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    g.setLineDash([]);
  };
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    if (i < n) beam(pt[i][j], pt[i + 1][j]);
    if (j < n) beam(pt[i][j], pt[i][j + 1]);
    if (i < n && j < n) beam((i + j) % 2 ? pt[i][j] : pt[i + 1][j], (i + j) % 2 ? pt[i + 1][j + 1] : pt[i][j + 1]);
  }
}, 17);

export function createMaterials(theme: SceneTheme): SceneMaterials {
  const gold = new Color(theme.gold);
  const tiles = tileTexture();
  if (tiles) tiles.repeat.set(3.5, 2.5);
  const goldTex = goldWallTexture();
  if (goldTex) goldTex.repeat.set(4, 1);
  const pillarTex = pillarTexture();
  const curtainTex = curtainTexture();
  if (curtainTex) curtainTex.repeat.set(3, 1);
  const ceilingTex = ceilingTexture();
  if (ceilingTex) ceilingTex.repeat.set(2, 1.5);
  const textures = [tiles, goldTex, pillarTex, curtainTex, ceilingTex].filter((t): t is CanvasTexture => !!t);

  return {
    instanced: std('#ffffff', { roughness: 0.55 }),
    floor: std(tiles ? '#ffffff' : '#3a3431', { map: tiles, roughness: 0.35, metalness: 0.05 }),
    rug: std('#5b3a2a', { roughness: 0.95 }),
    wall: std('#efe3cf', { roughness: 0.9 }),
    wainscot: std('#6b4a32', { roughness: 0.55 }),
    baseboard: std('#5a3a24', { roughness: 0.6 }),
    wood: std('#e2bf86', { roughness: 0.5 }),      // light pine, like the shop tables and stools
    woodDark: std('#4a2e1c', { roughness: 0.5 }),
    counter: std('#a9aeb3', { roughness: 0.32, metalness: 0.8 }),   // stainless steel counters
    stone: std('#d3d7da', { roughness: 0.22, metalness: 0.85 }),
    trim: std(gold, { metalness: 0.85, roughness: 0.3 }),
    metal: std('#b9bec4', { metalness: 0.9, roughness: 0.28 }),
    glass: new MeshPhysicalMaterial({
      color: '#ffffff', metalness: 0, roughness: 0.05, transmission: 0, transparent: true,
      opacity: 0.25, clearcoat: 1, depthWrite: false,
    }),
    juice: std('#ff9a1f', { emissive: new Color('#ff7a00'), emissiveIntensity: 0.25, roughness: 0.2 }),
    leaf: std('#3f8f4f', { roughness: 0.7 }),
    pot: std('#c8673f', { roughness: 0.8 }),
    screen: std('#1d2a3a', { emissive: new Color('#4fc3ff'), emissiveIntensity: 0.6, roughness: 0.2 }),
    bulb: new MeshBasicMaterial({ color: new Color('#ffd9a0').multiplyScalar(1.6), toneMapped: false }),
    steam: new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, depthWrite: false }),
    gold: new MeshBasicMaterial({ color: gold.clone(), transparent: true, depthWrite: false, toneMapped: false }),
    goldWall: std(goldTex ? '#ffffff' : '#b8862e', { map: goldTex, bumpMap: goldTex, bumpScale: 2, roughness: 0.55, metalness: 0.35 }),
    pillar: std(pillarTex ? '#ffffff' : '#141414', { map: pillarTex, roughness: 0.45, metalness: 0.2 }),
    curtain: std(curtainTex ? '#ffffff' : '#d8b48a', { map: curtainTex, roughness: 0.9 }),
    ceiling: std(ceilingTex ? '#ffffff' : '#d9d4cc', { map: ceilingTex, roughness: 0.9, side: BackSide }),
    led: new MeshBasicMaterial({ color: new Color('#f4f8ff').multiplyScalar(2.2), toneMapped: false }),
    steel: std('#c3c8cc', { roughness: 0.28, metalness: 0.9 }),
    textures,
  };
}

export function disposeMaterials(m: SceneMaterials): void {
  for (const v of Object.values(m)) if ((v as Material).isMaterial) (v as Material).dispose();
  for (const t of m.textures) t.dispose();
}

export const MaterialsContext = createContext<SceneMaterials | null>(null);

export function useMaterials(): SceneMaterials {
  const m = useContext(MaterialsContext);
  if (!m) throw new Error('[live-map] MaterialsContext missing');
  return m;
}
