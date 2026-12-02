// Back and side walls from SHOP_LAYOUT, styled like the shop: textured gold panels split by
// black ribbed pillars, a white LED strip along the top edge, and beige curtains on the back wall.
import { SHOP_LAYOUT } from '../lib/layout.ts';
import { useMaterials } from './materials.ts';

const PILLAR_W = 0.5;
const PILLAR_SPACING = 3.4;

export function Walls() {
  const m = useMaterials();
  return (
    <group>
      {SHOP_LAYOUT.walls.map((w, i) => {
        const [x1, z1] = w.from;
        const [x2, z2] = w.to;
        const len = Math.hypot(x2 - x1, z2 - z1) + w.thickness;
        const rot = -Math.atan2(z2 - z1, x2 - x1);
        const cx = (x1 + x2) / 2;
        const cz = (z1 + z2) / 2;
        const back = w.height > 2.5;
        const pillars = Math.max(2, Math.round(len / PILLAR_SPACING));
        return (
          <group key={i} position={[cx, 0, cz]} rotation={[0, rot, 0]}>
            <mesh position={[0, w.height / 2, 0]} material={m.goldWall} castShadow receiveShadow>
              <boxGeometry args={[len, w.height, w.thickness]} />
            </mesh>
            {/* black skirting */}
            <mesh position={[0, 0.06, 0]} material={m.pillar}>
              <boxGeometry args={[len, 0.12, w.thickness + 0.03]} />
            </mesh>
            {/* black ribbed pillars between the gold panels */}
            {Array.from({ length: pillars }, (_, k) => (
              <mesh key={k} position={[-len / 2 + (len / pillars) * (k + 0.5), w.height / 2, 0]} material={m.pillar} castShadow>
                <boxGeometry args={[PILLAR_W, w.height, w.thickness + 0.08]} />
              </mesh>
            ))}
            {/* beige curtains on the room side of the back wall, behind the counters */}
            {back && (
              <mesh position={[0, 1.45, w.thickness / 2 + 0.03]} material={m.curtain} receiveShadow>
                <boxGeometry args={[len - 1.4, 2.7, 0.04]} />
              </mesh>
            )}
            {/* black cap and the LED strip that runs along the top of every wall */}
            <mesh position={[0, w.height + 0.02, 0]} material={m.pillar}>
              <boxGeometry args={[len, 0.04, w.thickness + 0.06]} />
            </mesh>
            {[-1, 1].map(s => (
              <mesh key={s} position={[0, w.height - 0.04, s * (w.thickness / 2 + 0.045)]} material={m.led}>
                <boxGeometry args={[len - 0.1, 0.035, 0.03]} />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}
