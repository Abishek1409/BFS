// Dark tiled floor, like the shop (Req 3.1). Receives shadows.
import { SHOP_LAYOUT } from '../lib/layout.ts';
import { useMaterials } from './materials.ts';

const FLOOR_H = 0.1;

export function Floor() {
  const m = useMaterials();
  const { width, depth } = SHOP_LAYOUT.floor;
  return (
    <mesh position={[0, -FLOOR_H / 2, 0]} material={m.floor} receiveShadow>
      <boxGeometry args={[width, FLOOR_H, depth]} />
    </mesh>
  );
}
