// Ambience: pendant lamps over tables, potted plants, the menu board, wall shelves with bottles,
// a drinks cooler, a water dispenser, the glass storefront, entrance mat and a soft
// ground halo that fades the shop into the backdrop. No external assets.
import { useEffect, useMemo } from 'react';
import { Instance, Instances } from '@react-three/drei/core/Instances.js';
import { CanvasTexture, Color, MeshBasicMaterial, SRGBColorSpace } from 'three';
import { SHOP_LAYOUT } from '../lib/layout.ts';
import { useMaterials } from './materials.ts';

const LAMP_Y = 2.6;

function PendantLamp({ x, z }: { x: number; z: number }) {
  const m = useMaterials();
  return (
    <group position={[x, LAMP_Y, z]}>
      <mesh position={[0, 0.6, 0]} material={m.woodDark}>
        <cylinderGeometry args={[0.006, 0.006, 1.2, 6]} />
      </mesh>
      <mesh material={m.trim} castShadow>
        <coneGeometry args={[0.22, 0.2, 32, 1, true]} />
      </mesh>
      <mesh position={[0, -0.06, 0]} material={m.bulb}>
        <sphereGeometry args={[0.07, 16, 12]} />
      </mesh>
    </group>
  );
}

function Plant({ x, z, s = 1 }: { x: number; z: number; s?: number }) {
  const m = useMaterials();
  return (
    <group position={[x, 0, z]} scale={s}>
      <mesh position={[0, 0.2, 0]} material={m.pot} castShadow receiveShadow>
        <cylinderGeometry args={[0.2, 0.15, 0.4, 24]} />
      </mesh>
      {[[0, 0.62, 0, 0.26], [0.12, 0.8, 0.05, 0.2], [-0.1, 0.78, -0.06, 0.19], [0.02, 0.98, -0.02, 0.15]].map(([px, py, pz, r], i) => (
        <mesh key={i} position={[px, py, pz]} material={m.leaf} castShadow>
          <icosahedronGeometry args={[r, 1]} />
        </mesh>
      ))}
    </group>
  );
}

interface MenuRow { name: string; price: number; cat: string; }

const MENU_FALLBACK: MenuRow[] = [
  { name: 'Watermelon Juice', price: 50, cat: 'Fresh Juices' }, { name: 'Mappilai Juice', price: 80, cat: 'Fresh Juices' },
  { name: 'Mint Mojito', price: 70, cat: 'Mojito' }, { name: 'Oreo Milkshake', price: 100, cat: 'Milk Shakes' },
  { name: 'Cold Coffee', price: 90, cat: 'Cold' }, { name: 'Masala Tea', price: 20, cat: 'Hot' },
  { name: 'Peri Peri Fries', price: 90, cat: 'Fries' }, { name: 'Chicken Wrap', price: 110, cat: 'Wraps' },
];

/** The shop's own menu (window.BFS_MENU from menu-data.js), a few items from the first categories. */
function menuRows(): MenuRow[] {
  const raw = (globalThis as { BFS_MENU?: unknown }).BFS_MENU;
  if (!Array.isArray(raw)) return MENU_FALLBACK;
  const byCat = new Map<string, MenuRow[]>();
  for (const r of raw as Array<Partial<MenuRow>>) {
    if (typeof r?.name !== 'string' || typeof r.price !== 'number' || typeof r.cat !== 'string') continue;
    const list = byCat.get(r.cat) ?? [];
    if (list.length < 4) list.push({ name: r.name, price: r.price, cat: r.cat });
    byCat.set(r.cat, list);
  }
  const rows = [...byCat.values()].slice(0, 6).flat();
  return rows.length ? rows : MENU_FALLBACK;
}

/** Chalkboard-style menu drawn on a canvas: shop name, then categories in three columns. */
function menuTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 1024;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, 1024);
  bg.addColorStop(0, '#1d2420'); bg.addColorStop(1, '#141a17');
  g.fillStyle = bg; g.fillRect(0, 0, 2048, 1024);
  g.strokeStyle = '#e8bd58'; g.lineWidth = 10; g.strokeRect(24, 24, 2000, 976);
  g.fillStyle = '#e8bd58'; g.textAlign = 'center'; g.font = 'bold 110px Arial';
  g.fillText('BEST FRUITS STALL', 1024, 150);
  g.font = '44px Arial'; g.fillStyle = '#f3e6c8';
  g.fillText('Fresh juices  ·  Shakes  ·  Snacks', 1024, 215);
  const cats: Array<[string, MenuRow[]]> = [];
  for (const r of menuRows()) {
    const last = cats[cats.length - 1];
    if (last && last[0] === r.cat) last[1].push(r); else cats.push([r.cat, [r]]);
  }
  const colW = 620, x0 = 84, y0 = 310;
  cats.slice(0, 6).forEach(([cat, list], i) => {
    const x = x0 + (i % 3) * (colW + 40);
    let y = y0 + Math.floor(i / 3) * 360;
    g.textAlign = 'left'; g.fillStyle = '#ffcf6b'; g.font = 'bold 54px Arial';
    g.fillText(cat.toUpperCase(), x, y);
    y += 14;
    g.font = '42px Arial';
    for (const r of list) {
      y += 64;
      g.textAlign = 'left'; g.fillStyle = '#f7f1e3';
      g.fillText(r.name.length > 20 ? r.name.slice(0, 19) + '…' : r.name, x, y);
      g.textAlign = 'right'; g.fillStyle = '#e8bd58';
      g.fillText('₹' + r.price, x + colW - 30, y);
    }
  });
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function MenuBoard() {
  const m = useMaterials();
  const mat = useMemo(() => new MeshBasicMaterial({ map: menuTexture(), toneMapped: false }), []);
  useEffect(() => () => { mat.map?.dispose(); mat.dispose(); }, [mat]);
  const z = -SHOP_LAYOUT.floor.depth / 2 + 0.12;
  return (
    <group position={[0, 1.75, z]}>
      <mesh material={m.woodDark} castShadow>
        <boxGeometry args={[3.1, 1.6, 0.05]} />
      </mesh>
      <mesh position={[0, 0, 0.027]} material={mat}>
        <planeGeometry args={[2.96, 1.48]} />
      </mesh>
    </group>
  );
}

const BOTTLE_COLORS = ['#d63a4a', '#f5a623', '#7cc25a', '#f2c14e', '#8e44ad', '#ff7a3d', '#f3ead8', '#3a6fd8'].map(c => new Color(c));
const SHELF_LEVELS = [1.55, 2.0];

/** Two wall shelves above a counter with instanced juice bottles and fruit jars. */
function WallShelves({ x }: { x: number }) {
  const m = useMaterials();
  const z = -SHOP_LAYOUT.floor.depth / 2 + 0.28;
  const bottles = useMemo(() => SHELF_LEVELS.flatMap((y, li) =>
    Array.from({ length: 14 }, (_, i) => ({
      x: -1.6 + i * 0.245, y, color: BOTTLE_COLORS[(i * 3 + li * 5) % BOTTLE_COLORS.length], tall: (i + li) % 3 !== 0,
    }))), []);
  const tall = bottles.filter(b => b.tall);
  const jars = bottles.filter(b => !b.tall);
  return (
    <group position={[x, 0, z]}>
      {SHELF_LEVELS.map(y => (
        <group key={y}>
          <mesh position={[0, y - 0.02, 0]} material={m.wood} castShadow receiveShadow>
            <boxGeometry args={[3.7, 0.04, 0.3]} />
          </mesh>
          {[-1.7, 1.7].map(bx => (
            <mesh key={bx} position={[bx, y - 0.09, -0.08]} material={m.metal}>
              <boxGeometry args={[0.03, 0.12, 0.14]} />
            </mesh>
          ))}
        </group>
      ))}
      <Instances limit={tall.length} material={m.instanced} castShadow>
        <cylinderGeometry args={[0.055, 0.06, 0.26, 14]} />
        {tall.map((b, i) => <Instance key={i} position={[b.x, b.y + 0.13, 0]} color={b.color} />)}
      </Instances>
      <Instances limit={jars.length} material={m.instanced} castShadow>
        <cylinderGeometry args={[0.08, 0.08, 0.18, 16]} />
        {jars.map((b, i) => <Instance key={i} position={[b.x, b.y + 0.09, 0]} color={b.color} />)}
      </Instances>
    </group>
  );
}

const COOLER_ROWS = [0.45, 0.85, 1.25, 1.65];

/** Glass-door drinks cooler against the left wall, lit from inside. */
function Cooler() {
  const m = useMaterials();
  const x = -SHOP_LAYOUT.floor.width / 2 + 0.42;
  return (
    <group position={[x, 0, 2.7]} rotation={[0, Math.PI / 2, 0]}>
      <mesh position={[0, 1.0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.85, 2.0, 0.62]} />
        <meshStandardMaterial color="#d8dde2" metalness={0.4} roughness={0.35} />
      </mesh>
      <mesh position={[0, 1.05, 0.312]}>
        <planeGeometry args={[0.72, 1.7]} />
        <meshBasicMaterial color="#dff4ff" toneMapped={false} />
      </mesh>
      <Instances limit={24} material={m.instanced}>
        <cylinderGeometry args={[0.035, 0.035, 0.2, 10]} />
        {COOLER_ROWS.flatMap((y, r) => Array.from({ length: 6 }, (_, i) => (
          <Instance key={`${r}-${i}`} position={[-0.28 + i * 0.112, y + 0.1, 0.27]} color={BOTTLE_COLORS[(i + r * 2) % BOTTLE_COLORS.length]} />
        )))}
      </Instances>
      <mesh position={[0, 1.05, 0.33]} material={m.glass}>
        <planeGeometry args={[0.74, 1.72]} />
      </mesh>
      <mesh position={[0.3, 1.05, 0.36]} material={m.metal}>
        <boxGeometry args={[0.025, 0.5, 0.03]} />
      </mesh>
      <mesh position={[0, 1.93, 0.315]} material={m.screen}>
        <boxGeometry args={[0.8, 0.1, 0.01]} />
      </mesh>
    </group>
  );
}

/** Water dispenser on the right wall. */
function WaterDispenser() {
  const m = useMaterials();
  const x = SHOP_LAYOUT.floor.width / 2 - 0.38;
  return (
    <group position={[x, 0, 2.7]} rotation={[0, -Math.PI / 2, 0]}>
      <mesh position={[0, 0.5, 0]} material={m.stone} castShadow receiveShadow>
        <boxGeometry args={[0.36, 1.0, 0.36]} />
      </mesh>
      <mesh position={[0, 1.22, 0]} castShadow>
        <cylinderGeometry args={[0.15, 0.15, 0.42, 24]} />
        <meshPhysicalMaterial color="#7fc8ff" transparent opacity={0.55} roughness={0.05} clearcoat={1} />
      </mesh>
      {[-0.07, 0.07].map(tx => (
        <mesh key={tx} position={[tx, 0.72, 0.19]} material={tx < 0 ? m.metal : m.juice}>
          <boxGeometry args={[0.04, 0.05, 0.05]} />
        </mesh>
      ))}
    </group>
  );
}

/** Entrance gap in the storefront, left of the billing counter. */
const DOOR_X = -3.2;
const DOOR_W = 1.6;

/** Low glass storefront along the open front, with the entrance gap. */
function Storefront() {
  const m = useMaterials();
  const hw = SHOP_LAYOUT.floor.width / 2;
  const z = SHOP_LAYOUT.floor.depth / 2;
  const segs: Array<[number, number]> = [[-hw, DOOR_X - DOOR_W / 2], [DOOR_X + DOOR_W / 2, hw]];
  return (
    <group position={[0, 0, z]}>
      {segs.map(([a, b]) => {
        const seg = b - a;
        const posts = Math.max(2, Math.round(seg / 1.5) + 1);
        return (
          <group key={a} position={[(a + b) / 2, 0, 0]}>
            <mesh position={[0, 0.15, 0]} material={m.wainscot} castShadow receiveShadow>
              <boxGeometry args={[seg, 0.3, 0.16]} />
            </mesh>
            <mesh position={[0, 0.75, 0]} material={m.glass}>
              <boxGeometry args={[seg, 0.9, 0.02]} />
            </mesh>
            <mesh position={[0, 1.22, 0]} material={m.metal}>
              <boxGeometry args={[seg, 0.04, 0.06]} />
            </mesh>
            {Array.from({ length: posts }, (_, i) => (
              <mesh key={i} position={[-seg / 2 + (seg / (posts - 1)) * i, 0.75, 0]} material={m.metal}>
                <boxGeometry args={[0.05, 0.94, 0.06]} />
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

export function Decor() {
  const m = useMaterials();
  const halo = useHalo();
  const hw = SHOP_LAYOUT.floor.width / 2;
  const hd = SHOP_LAYOUT.floor.depth / 2;
  return (
    <group>
      <mesh position={[0, -0.11, 0]} rotation={[-Math.PI / 2, 0, 0]} material={halo}>
        <planeGeometry args={[34, 34]} />
      </mesh>
      {SHOP_LAYOUT.tables.map(t => <PendantLamp key={t.number} x={t.position[0]} z={t.position[1]} />)}
      <Plant x={-hw + 0.45} z={-hd + 0.45} s={1.2} />
      <Plant x={hw - 0.45} z={-hd + 0.45} s={1.2} />
      <Plant x={-hw + 0.45} z={hd - 0.6} />
      <Plant x={hw - 0.45} z={hd - 0.6} />
      <MenuBoard />
      <WallShelves x={-4.5} />
      <WallShelves x={4.5} />
      <Cooler />
      <WaterDispenser />
      <Storefront />
      {/* entrance mat */}
      <mesh position={[DOOR_X, 0.006, hd - 0.3]} rotation={[-Math.PI / 2, 0, 0]} material={m.baseboard} receiveShadow>
        <planeGeometry args={[1.5, 0.5]} />
      </mesh>
    </group>
  );
}
