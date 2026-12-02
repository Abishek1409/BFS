// Billing counter at the front right, like the shop: a glass display counter with a blue LED
// edge, snack boxes and sweet jars inside, sweet jars and the till on top (Req 3.1).
import { Instance, Instances } from '@react-three/drei/core/Instances.js';
import { useEffect, useMemo } from 'react';
import { Color, MeshBasicMaterial } from 'three';
import { counterSlot } from './CounterBase.tsx';
import { useMaterials } from './materials.ts';

const BOX_COLORS = ['#d93a3a', '#f2c14e', '#3a6fd8', '#ffffff', '#7cc25a', '#e86fb0', '#f08a24'].map(c => new Color(c));

export function BillingCounter() {
  const m = useMaterials();
  const slot = counterSlot('billing');
  const [w, d] = slot.size;
  const baseH = 0.62;
  const caseH = slot.height - baseH;
  const blue = useMemo(() => new MeshBasicMaterial({ color: new Color('#3d7bff').multiplyScalar(1.8), toneMapped: false }), []);
  useEffect(() => () => blue.dispose(), [blue]);
  // two shelves of snack boxes inside the glass case
  const boxes = useMemo(() => [0.08, 0.24].flatMap((y, r) =>
    Array.from({ length: 11 }, (_, i) => ({
      x: -w / 2 + 0.2 + i * ((w - 0.4) / 10), y, color: BOX_COLORS[(i * 2 + r * 3) % BOX_COLORS.length],
    }))), [w]);

  return (
    <group position={[slot.position[0], 0, slot.position[1]]}>
      {/* dark base cabinet */}
      <mesh position={[0, baseH / 2, 0]} material={m.pillar} castShadow receiveShadow>
        <boxGeometry args={[w, baseH, d]} />
      </mesh>
      {/* blue LED strips along the room side and the top edge of the glass */}
      <mesh position={[0, baseH - 0.02, -d / 2 - 0.006]} material={blue}>
        <boxGeometry args={[w, 0.025, 0.01]} />
      </mesh>
      <mesh position={[-w / 2 - 0.006, (baseH + slot.height) / 2, 0]} material={blue}>
        <boxGeometry args={[0.012, caseH, 0.02]} />
      </mesh>
      {/* glass display case */}
      <group position={[0, baseH, 0]}>
        <mesh position={[0, caseH / 2, 0]} material={m.glass}>
          <boxGeometry args={[w, caseH, d]} />
        </mesh>
        <mesh position={[0, 0.15, 0]} material={m.glass}>
          <boxGeometry args={[w - 0.04, 0.012, d - 0.04]} />
        </mesh>
        <Instances limit={boxes.length} material={m.instanced} castShadow>
          <boxGeometry args={[0.18, 0.12, 0.2]} />
          {boxes.map((b, i) => <Instance key={i} position={[b.x, b.y, -0.05]} color={b.color} />)}
        </Instances>
      </group>
      {/* top: till screen facing the cashier (+z) and sweet jars */}
      <group position={[0, slot.height, 0]}>
        <mesh position={[0.7, 0.12, 0.05]} material={m.metal}>
          <cylinderGeometry args={[0.04, 0.06, 0.24, 16]} />
        </mesh>
        <mesh position={[0.7, 0.36, 0.05]} rotation={[0.3, Math.PI, 0]} material={m.pillar}>
          <boxGeometry args={[0.5, 0.33, 0.03]} />
        </mesh>
        <mesh position={[0.7, 0.36, 0.068]} rotation={[0.3, Math.PI, 0]} material={m.screen}>
          <boxGeometry args={[0.44, 0.27, 0.005]} />
        </mesh>
        {/* receipt printer */}
        <mesh position={[1.15, 0.08, 0.1]} material={m.pillar}>
          <boxGeometry args={[0.26, 0.16, 0.24]} />
        </mesh>
        {[-0.9, -0.55].map((x, i) => (
          <group key={x} position={[x, 0, -0.05]}>
            <mesh position={[0, 0.14, 0]} material={m.glass}>
              <cylinderGeometry args={[0.11, 0.11, 0.28, 24]} />
            </mesh>
            <mesh position={[0, 0.09, 0]} material={i ? m.juice : m.leaf}>
              <cylinderGeometry args={[0.095, 0.095, 0.16, 20]} />
            </mesh>
            <mesh position={[0, 0.3, 0]} material={i ? m.juice : m.pot}>
              <cylinderGeometry args={[0.085, 0.085, 0.05, 20]} />
            </mesh>
          </group>
        ))}
        {/* payment QR stand */}
        <mesh position={[-0.2, 0.11, -0.12]} rotation={[-0.2, 0, 0]}>
          <boxGeometry args={[0.14, 0.2, 0.01]} />
          <meshStandardMaterial color="#5b2d91" roughness={0.6} />
        </mesh>
      </group>
    </group>
  );
}
