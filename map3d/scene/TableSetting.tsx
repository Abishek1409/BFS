// What sits on and around a table, driven by the live order:
// customers in the chairs while the table is in use, an order tent card while the order is
// placed / preparing, and one glass per drink (coloured by the item) once it is ready.
import { useEffect, useMemo } from 'react';
import { CanvasTexture, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { shortOrderNo } from '../lib/format.ts';
import type { TableSlot } from '../lib/layout.ts';
import type { OrderItem, TableView } from '../lib/types.ts';
import { useMaterials } from './materials.ts';
import { lookFor, Person } from './People.tsx';

const TOP_Y = 0.75;
const MAX_GLASSES = 6;

/** Drink colour from the item name; food items return null (they get a plate). */
const DRINK_COLORS: Array<[RegExp, string]> = [
  [/watermelon|strawberry|pomegranate|rose|dragon|grape|falooda|sharjah|sharjha/i, '#d63a4a'],
  [/kiwi|mint|mojito|avocado|lime|muskmelon|curacao/i, '#7cc25a'],
  [/orange|mango|pineapple|saathukudi|apple|lemon|sweet/i, '#f5a623'],
  [/coffee|milo|boost|horlicks|chocolate|oreo|dates|fig|tea/i, '#7a4a2a'],
  [/milk|lassi|badam|vanilla|butterscotch/i, '#f3ead8'],
  [/blueberry|blue/i, '#3a6fd8'],
  [/juice|shake|soda|sarbath|nannari|water/i, '#f2c14e'],
];
const FOOD = /fries|burger|wrap|sandwich|puff|popcorn|chicken|paneer|roll|omelette|mushroom|wings|rings|leg/i;

function drinkColor(name: string): string | null {
  if (FOOD.test(name)) return null;
  for (const [re, c] of DRINK_COLORS) if (re.test(name)) return c;
  return '#f2c14e';
}

type Serving = { drink: string | null; takeaway: boolean };

/** One entry per unit ordered (qty expanded), capped so the table stays readable. */
function servings(items: OrderItem[]): Serving[] {
  const out: Serving[] = [];
  for (const it of items) {
    for (let q = 0; q < Math.max(1, it.qty) && out.length < MAX_GLASSES; q++) {
      out.push({ drink: drinkColor(it.name), takeaway: it.takeaway === true });
    }
  }
  return out;
}

/** Takeaway: a brown paper bag with a sealed, folded top and a BFS sticker. */
function PaperBag({ x, z }: { x: number; z: number }) {
  const mats = useMemo(() => ({
    paper: new MeshStandardMaterial({ color: '#b98a55', roughness: 0.95 }),
    sticker: new MeshStandardMaterial({ color: '#c9972f', roughness: 0.5, metalness: 0.2 }),
  }), []);
  useEffect(() => () => { mats.paper.dispose(); mats.sticker.dispose(); }, [mats]);
  return (
    <group position={[x, TOP_Y, z]} rotation={[0, x * 3, 0]}>
      <mesh position={[0, 0.085, 0]} material={mats.paper} castShadow>
        <boxGeometry args={[0.11, 0.17, 0.07]} />
      </mesh>
      <mesh position={[0, 0.182, 0]} material={mats.paper} castShadow>
        <boxGeometry args={[0.115, 0.025, 0.02]} />
      </mesh>
      <mesh position={[0, 0.12, 0.036]} material={mats.sticker}>
        <circleGeometry args={[0.022, 16]} />
      </mesh>
    </group>
  );
}

function TentCard({ text }: { text: string }) {
  const mat = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff8e8'; g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#c9972f'; g.lineWidth = 8; g.strokeRect(6, 6, 244, 116);
    g.fillStyle = '#2b1a10'; g.font = 'bold 54px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 128, 68);
    const map = new CanvasTexture(c);
    map.colorSpace = SRGBColorSpace;
    return new MeshBasicMaterial({ map });
  }, [text]);
  useEffect(() => () => { mat.map?.dispose(); mat.dispose(); }, [mat]);
  return (
    <group position={[0.25, TOP_Y + 0.05, 0.2]} rotation={[0, -0.5, 0]}>
      {[-1, 1].map(s => (
        <mesh key={s} position={[0, 0, s * 0.012]} rotation={[s * 0.22, s === 1 ? 0 : Math.PI, 0]} material={mat}>
          <planeGeometry args={[0.16, 0.08]} />
        </mesh>
      ))}
    </group>
  );
}

function Glass({ color, x, z }: { color: string; x: number; z: number }) {
  const m = useMaterials();
  const juice = useMemo(() => new MeshStandardMaterial({ color, roughness: 0.25, emissive: color, emissiveIntensity: 0.08 }), [color]);
  useEffect(() => () => juice.dispose(), [juice]);
  return (
    <group position={[x, TOP_Y, z]}>
      <mesh position={[0, 0.055, 0]} material={juice}>
        <cylinderGeometry args={[0.032, 0.026, 0.1, 16]} />
      </mesh>
      <mesh position={[0, 0.065, 0]} material={m.glass}>
        <cylinderGeometry args={[0.038, 0.03, 0.13, 16, 1, true]} />
      </mesh>
      <mesh position={[0.012, 0.13, 0]} rotation={[0, 0, -0.25]} material={m.trim}>
        <cylinderGeometry args={[0.004, 0.004, 0.13, 6]} />
      </mesh>
    </group>
  );
}

function Plate({ x, z }: { x: number; z: number }) {
  const m = useMaterials();
  return (
    <group position={[x, TOP_Y, z]}>
      <mesh position={[0, 0.008, 0]} material={m.stone} receiveShadow>
        <cylinderGeometry args={[0.09, 0.07, 0.016, 24]} />
      </mesh>
      <mesh position={[0, 0.03, 0]} scale={[1, 0.45, 1]} material={m.juice} castShadow>
        <sphereGeometry args={[0.05, 12, 10]} />
      </mesh>
    </group>
  );
}

function BillTray() {
  const m = useMaterials();
  return (
    <group position={[-0.28, TOP_Y + 0.008, 0.3]} rotation={[0, 0.4, 0]}>
      <mesh material={m.woodDark}><boxGeometry args={[0.12, 0.012, 0.2]} /></mesh>
      <mesh position={[0, 0.008, 0]} material={m.steam}><boxGeometry args={[0.09, 0.003, 0.15]} /></mesh>
    </group>
  );
}

export function TableSetting({ slot, view, reduced }: { slot: TableSlot; view: TableView; reduced: boolean }) {
  const inUse = view.status !== 'free';
  const seed = Number(slot.number) || 1;
  // A 6-seater party fills three chairs; others two. Extra orders bring one more guest.
  const guests = inUse ? Math.min(slot.chairs.length, (slot.seats >= 6 ? 3 : 2) + Math.min(1, view.extraOrders)) : 0;
  const served = view.status === 'ready_to_serve' || view.status === 'needs_bill';
  const items = view.primary?.items;
  const list = useMemo(() => (served && items ? servings(items) : []), [served, items]);
  const [px, pz] = slot.position;

  return (
    <>
      {/* guests sit in world space on their chairs, facing the table */}
      {slot.chairs.slice(0, guests).map((c, i) => (
        <group key={i} position={[c.position[0] - px, 0, c.position[1] - pz]} rotation={[0, c.rotation, 0]}>
          <Person look={lookFor(seed * 7 + i)} pose="sit" reduced={reduced} seed={seed + i} />
        </group>
      ))}
      {view.primary && !served && <TentCard text={`#${shortOrderNo(view.primary.orderNo)}`} />}
      {list.map((s, i) => {
        // Around the table edge, starting in front of the seated guests.
        const a = (i / Math.max(list.length, 1)) * Math.PI * 2 + Math.PI / 4;
        const x = Math.sin(a) * 0.36;
        const z = -Math.cos(a) * 0.36;
        if (s.takeaway) return <PaperBag key={i} x={x} z={z} />;
        return s.drink ? <Glass key={i} color={s.drink} x={x} z={z} /> : <Plate key={i} x={x} z={z} />;
      })}
      {view.status === 'needs_bill' && <BillTray />}
    </>
  );
}
