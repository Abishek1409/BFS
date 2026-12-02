// Ambience, modelled on the shop photos: white ceiling with black crisscross beams (seen from
// below), ceiling fans, three TV screens over the counters, steel shelves with
// water and soft drink bottles, a wash basin with a round mirror, a red digital clock, framed
// pictures, glass door drinks fridges, a chest freezer, the dry fruits wall with the BFS sign,
// the glass storefront and a soft ground halo. No external assets.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Instance, Instances } from '@react-three/drei/core/Instances.js';
import { CanvasTexture, Color, MeshBasicMaterial, SRGBColorSpace, type Group } from 'three';
import { SHOP_LAYOUT } from '../lib/layout.ts';
import { useMaterials } from './materials.ts';

const CEIL_Y = 3.0;
const hw = SHOP_LAYOUT.floor.width / 2;
const hd = SHOP_LAYOUT.floor.depth / 2;

interface MenuRow { name: string; price: number; cat: string; }

const MENU_FALLBACK: MenuRow[] = [
  { name: 'Veg Burger', price: 80, cat: 'Burgers' }, { name: 'Paneer Burger', price: 120, cat: 'Burgers' },
  { name: 'Mushroom Sandwich', price: 80, cat: 'Sandwich' }, { name: 'Paneer Sandwich', price: 100, cat: 'Sandwich' },
  { name: 'Watermelon Juice', price: 40, cat: 'Fresh Juices' }, { name: 'Mint Mojito', price: 70, cat: 'Mojito' },
];

/** The shop's own menu (window.BFS_MENU from menu-data.js). */
function menuAll(): MenuRow[] {
  const raw = (globalThis as { BFS_MENU?: unknown }).BFS_MENU;
  if (!Array.isArray(raw)) return MENU_FALLBACK;
  const rows = (raw as Array<Partial<MenuRow>>).filter((r): r is MenuRow =>
    typeof r?.name === 'string' && typeof r.price === 'number' && typeof r.cat === 'string');
  return rows.length ? rows : MENU_FALLBACK;
}

function texFrom(c: HTMLCanvasElement): CanvasTexture {
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** A TV screen: one category of the menu with prices, on a dark gold framed slide. */
function tvTexture(cat: string, title: string, accent: string): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 576;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 1024, 576);
  bg.addColorStop(0, '#16110a'); bg.addColorStop(1, '#2a1d0c');
  g.fillStyle = bg; g.fillRect(0, 0, 1024, 576);
  g.strokeStyle = '#e8bd58'; g.lineWidth = 8; g.strokeRect(18, 18, 988, 540);
  g.fillStyle = accent; g.font = 'bold 84px Arial'; g.textAlign = 'left';
  g.fillText(title, 60, 130);
  g.fillStyle = '#f3e6c8'; g.font = '30px Arial';
  g.fillText('Best Fruits Stall', 62, 180);
  const rows = menuAll().filter(r => r.cat === cat).slice(0, 5);
  rows.forEach((r, i) => {
    const y = 260 + i * 62;
    g.textAlign = 'left'; g.fillStyle = '#fff8e8'; g.font = '40px Arial';
    g.fillText(r.name.length > 26 ? r.name.slice(0, 25) + '…' : r.name, 70, y);
    g.textAlign = 'right'; g.fillStyle = '#e8bd58'; g.font = 'bold 40px Arial';
    g.fillText('₹' + r.price, 950, y);
  });
  return texFrom(c);
}

const TVS: Array<{ x: number; cat: string; title: string; accent: string }> = [
  { x: -1.95, cat: 'Burgers', title: 'Burgers', accent: '#ffcf6b' },
  { x: 0, cat: 'Fresh Juices', title: 'Fresh Juices', accent: '#7fe08a' },
  { x: 1.95, cat: 'Sandwich', title: 'Sandwich', accent: '#ffb36b' },
];

/** Three TV screens hanging from the ceiling in front of the back counters. */
function TvScreens() {
  const m = useMaterials();
  const mats = useMemo(() => TVS.map(t => new MeshBasicMaterial({ map: tvTexture(t.cat, t.title, t.accent), toneMapped: false })), []);
  useEffect(() => () => mats.forEach(mt => { mt.map?.dispose(); mt.dispose(); }), [mats]);
  const z = -hd + 1.55;
  return (
    <group>
      {TVS.map((t, i) => (
        <group key={t.x} position={[t.x, 2.3, z]}>
          {[-0.4, 0.4].map(rx => (
            <mesh key={rx} position={[rx, 0.55, -0.03]} material={m.pillar}>
              <boxGeometry args={[0.03, 0.55, 0.03]} />
            </mesh>
          ))}
          <mesh material={m.pillar} castShadow>
            <boxGeometry args={[1.5, 0.86, 0.06]} />
          </mesh>
          <mesh position={[0, 0, 0.032]} material={mats[i]}>
            <planeGeometry args={[1.42, 0.8]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

const BOTTLE_COLORS = ['#d63a4a', '#f5a623', '#7cc25a', '#1a1a1a', '#ff7a3d', '#f2c14e', '#3a6fd8', '#c0392b'].map(c => new Color(c));
const WATER = new Color('#cfe9ff');

/** Steel shelf frame over a back counter, with a glass shelf of bottles (water or soft drinks). */
function CounterShelf({ x, water }: { x: number; water: boolean }) {
  const m = useMaterials();
  const z = -hd + 1.05;
  const width = 3.6;
  const bottles = useMemo(() => Array.from({ length: 26 }, (_, i) => ({
    x: -width / 2 + 0.12 + i * ((width - 0.24) / 25),
    color: water ? WATER : BOTTLE_COLORS[(i * 3) % BOTTLE_COLORS.length],
  })), [water]);
  return (
    <group position={[x, 0, z]}>
      {[-width / 2, width / 2].map(px => (
        <mesh key={px} position={[px, 1.32, 0]} material={m.steel} castShadow>
          <boxGeometry args={[0.05, 0.64, 0.05]} />
        </mesh>
      ))}
      <mesh position={[0, 1.64, 0]} material={m.steel} castShadow receiveShadow>
        <boxGeometry args={[width + 0.08, 0.04, 0.42]} />
      </mesh>
      <Instances limit={bottles.length} material={m.instanced} castShadow>
        <cylinderGeometry args={[0.05, 0.055, 0.3, 12]} />
        {bottles.map((b, i) => <Instance key={i} position={[b.x, 1.81, 0]} color={b.color} />)}
      </Instances>
      {/* "self service" glass box on the juice side, snack boxes on the drinks side */}
      {water ? (
        <mesh position={[0.9, 1.18, 0.05]} material={m.glass}>
          <boxGeometry args={[1.3, 0.34, 0.5]} />
        </mesh>
      ) : (
        <Instances limit={8} material={m.instanced} castShadow>
          <boxGeometry args={[0.36, 0.22, 0.3]} />
          {Array.from({ length: 8 }, (_, i) => (
            <Instance key={i} position={[-1.55 + i * 0.44, 1.12, 0]} color={BOTTLE_COLORS[(i * 5 + 1) % BOTTLE_COLORS.length]} />
          ))}
        </Instances>
      )}
    </group>
  );
}

/** Ceiling, seen only from below (back-face), so the top-down camera still sees into the shop. */
function Ceiling() {
  const m = useMaterials();
  return (
    <mesh position={[0, CEIL_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.ceiling}>
      <planeGeometry args={[SHOP_LAYOUT.floor.width, SHOP_LAYOUT.floor.depth]} />
    </mesh>
  );
}

/** Ceiling fan with a black motor and three brown blades. */
function CeilingFan({ x, z, reduced }: { x: number; z: number; reduced: boolean }) {
  const m = useMaterials();
  const blades = useRef<Group>(null);
  useFrame((_, dt) => {
    if (!reduced && blades.current) blades.current.rotation.y += Math.min(dt, 0.1) * 5;
  });
  return (
    <group position={[x, CEIL_Y, z]}>
      <mesh position={[0, -0.2, 0]} material={m.pillar}>
        <cylinderGeometry args={[0.02, 0.02, 0.4, 8]} />
      </mesh>
      <mesh position={[0, -0.46, 0]} material={m.pillar} castShadow>
        <cylinderGeometry args={[0.12, 0.1, 0.14, 20]} />
      </mesh>
      <group ref={blades} position={[0, -0.47, 0]}>
        {[0, 1, 2].map(i => (
          <mesh key={i} rotation={[0, (i * Math.PI * 2) / 3, 0]} castShadow>
            <boxGeometry args={[0.12, 0.012, 1.0]} />
            <meshStandardMaterial color="#5a3a26" roughness={0.6} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Wash basin on a round wooden pedestal with a tap, a round gold mirror and a blue bin. */
function WashArea({ z }: { z: number }) {
  const m = useMaterials();
  const x = -hw + 0.45;
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.42, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.24, 0.26, 0.84, 24]} />
        <meshStandardMaterial color="#4a2c1a" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.88, 0]} castShadow>
        <cylinderGeometry args={[0.26, 0.22, 0.1, 24]} />
        <meshStandardMaterial color="#f4f4f2" roughness={0.2} />
      </mesh>
      <mesh position={[-0.2, 1.02, 0]} rotation={[0, 0, -0.5]} material={m.steel}>
        <cylinderGeometry args={[0.015, 0.015, 0.26, 8]} />
      </mesh>
      {/* round mirror with a gold frame on the wall above */}
      <group position={[-0.32, 1.65, 0]} rotation={[0, Math.PI / 2, 0]}>
        <mesh scale={[0.8, 1, 1]} material={m.trim}>
          <torusGeometry args={[0.3, 0.025, 10, 40]} />
        </mesh>
        <mesh scale={[0.8, 1, 1]}>
          <circleGeometry args={[0.29, 40]} />
          <meshStandardMaterial color="#9fb3bd" metalness={1} roughness={0.08} />
        </mesh>
      </group>
      <mesh position={[0.05, 0.22, 0.48]} castShadow>
        <cylinderGeometry args={[0.16, 0.13, 0.44, 20]} />
        <meshStandardMaterial color="#1f5fd1" roughness={0.5} />
      </mesh>
    </group>
  );
}

/** Red digital clock on the left wall. */
function WallClock({ z }: { z: number }) {
  const mat = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 320;
    const g = c.getContext('2d')!;
    g.fillStyle = '#0c0c0c'; g.fillRect(0, 0, 256, 320);
    g.fillStyle = '#ff3b2f'; g.textAlign = 'center';
    g.font = 'bold 110px monospace'; g.fillText('12:26', 128, 130);
    g.font = 'bold 80px monospace'; g.fillText('7:04', 128, 250);
    return new MeshBasicMaterial({ map: texFrom(c), toneMapped: false });
  }, []);
  useEffect(() => () => { mat.map?.dispose(); mat.dispose(); }, [mat]);
  return (
    <mesh position={[-hw + 0.22, 1.7, z]} rotation={[0, Math.PI / 2, 0]} material={mat}>
      <planeGeometry args={[0.3, 0.38]} />
    </mesh>
  );
}

/** Black framed picture on a wall (rotation faces the room). */
function Frame({ position, rotationY, w = 0.6, h = 0.45, gold = false }: {
  position: [number, number, number]; rotationY: number; w?: number; h?: number; gold?: boolean;
}) {
  const m = useMaterials();
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh material={gold ? m.trim : m.pillar}>
        <boxGeometry args={[w, h, 0.04]} />
      </mesh>
      <mesh position={[0, 0, 0.022]}>
        <planeGeometry args={[w - 0.1, h - 0.1]} />
        <meshStandardMaterial color={gold ? '#3a2a12' : '#d9d9d9'} roughness={0.7} />
      </mesh>
    </group>
  );
}

const FRIDGE_ROWS = [0.45, 0.85, 1.25, 1.65];

/** Glass door drinks fridge with a blue lit header, lit from inside (no branding). */
function DrinksFridge({ z }: { z: number }) {
  const m = useMaterials();
  const x = -hw + 0.42;
  return (
    <group position={[x, 0, z]} rotation={[0, Math.PI / 2, 0]}>
      <mesh position={[0, 1.0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.8, 2.0, 0.62]} />
        <meshStandardMaterial color="#0b1a3a" metalness={0.3} roughness={0.4} />
      </mesh>
      <mesh position={[0, 1.0, 0.312]}>
        <planeGeometry args={[0.66, 1.55]} />
        <meshBasicMaterial color="#e6f4ff" toneMapped={false} />
      </mesh>
      <Instances limit={24} material={m.instanced}>
        <cylinderGeometry args={[0.035, 0.035, 0.22, 10]} />
        {FRIDGE_ROWS.flatMap((y, r) => Array.from({ length: 6 }, (_, i) => (
          <Instance key={`${r}-${i}`} position={[-0.26 + i * 0.104, y + 0.1, 0.27]} color={BOTTLE_COLORS[(i + r * 2) % BOTTLE_COLORS.length]} />
        )))}
      </Instances>
      <mesh position={[0, 1.0, 0.33]} material={m.glass}>
        <planeGeometry args={[0.7, 1.6]} />
      </mesh>
      <mesh position={[0, 1.88, 0.316]}>
        <boxGeometry args={[0.76, 0.2, 0.01]} />
        <meshBasicMaterial color={new Color('#2f6bff').multiplyScalar(1.4)} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Red and white chest freezer with a glass top. */
function ChestFreezer({ z }: { z: number }) {
  const m = useMaterials();
  return (
    <group position={[hw - 0.5, 0, z]}>
      <mesh position={[0, 0.4, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.7, 0.8, 1.3]} />
        <meshStandardMaterial color="#f2f2f0" roughness={0.35} />
      </mesh>
      <mesh position={[-0.351, 0.4, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[1.2, 0.5]} />
        <meshStandardMaterial color="#d32f2f" roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.82, 0]} material={m.glass}>
        <boxGeometry args={[0.66, 0.04, 1.26]} />
      </mesh>
    </group>
  );
}

const TUB_COLORS = ['#8a5a2b', '#c9a46a', '#d94a4a', '#4c9a3f', '#f0e2c0', '#5a2f1d', '#a8742c', '#3b3b5c'].map(c => new Color(c));
const DRY_SHELVES = [0.85, 1.2, 1.55, 1.9];

/** Dry fruits wall on the right: dark ribbed panel, glass shelves of tubs and the gold BFS sign. */
function DryFruitWall() {
  const m = useMaterials();
  const x = hw - 0.12;
  const z0 = 0.4, z1 = 4.7;
  const len = z1 - z0;
  const sign = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 512;
    const g = c.getContext('2d')!;
    g.fillStyle = '#0a0a0a'; g.fillRect(0, 0, 1024, 512);
    g.strokeStyle = '#c9972f'; g.lineWidth = 10; g.strokeRect(14, 14, 996, 484);
    g.fillStyle = '#e2b04a'; g.textAlign = 'center';
    g.font = 'bold 200px Georgia'; g.fillText('BFS', 512, 250);
    g.font = '86px Georgia'; g.fillText('Best Fruits Stall', 512, 400);
    return new MeshBasicMaterial({ map: texFrom(c), toneMapped: false });
  }, []);
  useEffect(() => () => { sign.map?.dispose(); sign.dispose(); }, [sign]);
  const tubs = useMemo(() => DRY_SHELVES.flatMap((y, r) =>
    Array.from({ length: 14 }, (_, i) => ({
      z: z0 + 0.25 + i * ((len - 1.7) / 13), y, color: TUB_COLORS[(i * 3 + r * 5) % TUB_COLORS.length],
    }))), [len]);
  return (
    <group>
      <mesh position={[x - 0.02, 1.2, (z0 + z1) / 2]} material={m.pillar} receiveShadow>
        <boxGeometry args={[0.04, 2.3, len]} />
      </mesh>
      {DRY_SHELVES.map(y => (
        <mesh key={y} position={[x - 0.22, y - 0.02, z0 + (len - 1.2) / 2]} material={m.glass}>
          <boxGeometry args={[0.36, 0.02, len - 1.2]} />
        </mesh>
      ))}
      <Instances limit={tubs.length} material={m.instanced} castShadow>
        <boxGeometry args={[0.24, 0.12, 0.2]} />
        {tubs.map((t, i) => <Instance key={i} position={[x - 0.22, t.y + 0.06, t.z]} color={t.color} />)}
      </Instances>
      {/* gold BFS sign at the front end of the wall */}
      <mesh position={[x - 0.05, 1.45, z1 - 0.62]} rotation={[0, -Math.PI / 2, 0]} material={sign}>
        <planeGeometry args={[1.0, 0.5]} />
      </mesh>
    </group>
  );
}

/** Entrance gap in the storefront, left of centre. */
const DOOR_X = -3.2;
const DOOR_W = 1.6;

/** Glass storefront with black frames along the open front, with the entrance gap. */
function Storefront() {
  const m = useMaterials();
  const segs: Array<[number, number]> = [[-hw, DOOR_X - DOOR_W / 2], [DOOR_X + DOOR_W / 2, hw]];
  return (
    <group position={[0, 0, hd]}>
      {segs.map(([a, b]) => {
        const seg = b - a;
        const posts = Math.max(2, Math.round(seg / 1.5) + 1);
        return (
          <group key={a} position={[(a + b) / 2, 0, 0]}>
            <mesh position={[0, 0.06, 0]} material={m.pillar} castShadow receiveShadow>
              <boxGeometry args={[seg, 0.12, 0.12]} />
            </mesh>
            <mesh position={[0, 0.7, 0]} material={m.glass}>
              <boxGeometry args={[seg, 1.16, 0.02]} />
            </mesh>
            <mesh position={[0, 1.3, 0]} material={m.pillar}>
              <boxGeometry args={[seg, 0.04, 0.06]} />
            </mesh>
            {Array.from({ length: posts }, (_, i) => (
              <mesh key={i} position={[-seg / 2 + (seg / (posts - 1)) * i, 0.68, 0]} material={m.pillar}>
                <boxGeometry args={[0.04, 1.24, 0.05]} />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}

/** Radial halo texture: warm centre fading to transparent at the edge. */
function useHalo(): MeshBasicMaterial {
  const mat = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(128, 128, 20, 128, 128, 128);
    grad.addColorStop(0, 'rgba(255, 196, 120, 0.35)');
    grad.addColorStop(0.5, 'rgba(120, 70, 40, 0.18)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const map = new CanvasTexture(c);
    map.colorSpace = SRGBColorSpace;
    return new MeshBasicMaterial({ map, transparent: true, depthWrite: false });
  }, []);
  useEffect(() => () => { mat.map?.dispose(); mat.dispose(); }, [mat]);
  return mat;
}

export function Decor({ reduced = false }: { reduced?: boolean }) {
  const m = useMaterials();
  const halo = useHalo();
  return (
    <group>
      <mesh position={[0, -0.11, 0]} rotation={[-Math.PI / 2, 0, 0]} material={halo}>
        <planeGeometry args={[34, 34]} />
      </mesh>
      <Ceiling />
      {/* fans sit over the aisle in front of the counters so they never hide a table */}
      <CeilingFan x={-3.7} z={-2.45} reduced={reduced} />
      <CeilingFan x={3.7} z={-2.45} reduced={reduced} />
      <TvScreens />
      <CounterShelf x={-4.5} water />
      <CounterShelf x={4.5} water={false} />
      <WashArea z={-2.3} />
      <WallClock z={-0.9} />
      <Frame position={[-hw + 0.13, 1.85, 0.6]} rotationY={Math.PI / 2} />
      <Frame position={[hw - 0.13, 1.85, -2.6]} rotationY={-Math.PI / 2} w={0.5} h={0.62} gold />
      <DrinksFridge z={3.35} />
      <DrinksFridge z={4.2} />
      <ChestFreezer z={-1.9} />
      <DryFruitWall />
      <Storefront />
      {/* entrance mat */}
      <mesh position={[DOOR_X, 0.006, hd - 0.3]} rotation={[-Math.PI / 2, 0, 0]} material={m.pillar} receiveShadow>
        <planeGeometry args={[1.5, 0.5]} />
      </mesh>
    </group>
  );
}
