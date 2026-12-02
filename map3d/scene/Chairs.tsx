// All stools (4 per table) in one instanced mesh (Req 3.1, 17.2).
// Like the shop: light pine slatted stools on folding X legs.
import { Instance, Instances } from '@react-three/drei/core/Instances.js';
import { useEffect, useMemo } from 'react';
import { BoxGeometry, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SHOP_LAYOUT } from '../lib/layout.ts';
import { useMaterials } from './materials.ts';

const SEAT_Y = 0.45;
const SEAT_W = 0.56;   // along x (parallel to the table)
const SEAT_D = 0.3;

function stoolGeometry(): BufferGeometry {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
    new BoxGeometry(w, h, d).translate(x, y, z);
  // Folding X legs at each end: two crossed boards seen from the side.
  const legLen = Math.hypot(SEAT_Y, SEAT_D * 0.9);
  const tilt = Math.atan2(SEAT_D * 0.9, SEAT_Y);
  const xLeg = (x: number, s: number) =>
    new BoxGeometry(0.035, legLen, 0.035).rotateX(s * tilt).translate(x, SEAT_Y / 2, 0);
  const parts: BufferGeometry[] = [
    // four seat slats with small gaps
    ...[-0.105, -0.035, 0.035, 0.105].map(z => box(SEAT_W, 0.03, 0.06, 0, SEAT_Y, z)),
    // rails under the slats
    box(0.04, 0.04, SEAT_D, -SEAT_W / 2 + 0.06, SEAT_Y - 0.035, 0),
    box(0.04, 0.04, SEAT_D, SEAT_W / 2 - 0.06, SEAT_Y - 0.035, 0),
    xLeg(-SEAT_W / 2 + 0.06, 1), xLeg(-SEAT_W / 2 + 0.06, -1),
    xLeg(SEAT_W / 2 - 0.06, 1), xLeg(SEAT_W / 2 - 0.06, -1),
    // stretcher between the leg pairs
    box(SEAT_W - 0.12, 0.03, 0.03, 0, 0.16, 0),
  ];
  const merged = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return merged;
}

export function Chairs() {
  const m = useMaterials();
  const geometry = useMemo(stoolGeometry, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const chairs = useMemo(() => SHOP_LAYOUT.tables.flatMap(t => t.chairs), []);
  const color = useMemo(() => m.wood.color.clone().multiplyScalar(0.92), [m]);

  return (
    <Instances limit={chairs.length} geometry={geometry} material={m.instanced} castShadow receiveShadow>
      {chairs.map((c, i) => (
        <Instance key={i} position={[c.position[0], 0, c.position[1]]} rotation={[0, c.rotation, 0]} color={color} />
      ))}
    </Instances>
  );
}
