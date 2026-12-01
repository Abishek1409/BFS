// Staff: a waiter walking SHOP_LAYOUT.staffPath on a closed Catmull-Rom loop (Req 4.3), a juicer
// behind the juice station who works while any order is preparing, and a cashier at billing.
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { CatmullRomCurve3, Vector3, type Group } from 'three';
import { SHOP_LAYOUT } from '../lib/layout.ts';
import { Person, type Look } from './People.tsx';

const SPEED = 0.9;   // metres per second, a relaxed walk
const UNIFORM: Look = { skin: '#a8703f', shirt: '#f4f1ea', pants: '#1f2a36', hair: '#141010' };
const APRON = '#2f4f4a';

function Waiter({ reduced }: { reduced: boolean }) {
  const ref = useRef<Group>(null);
  const curve = useMemo(
    () => new CatmullRomCurve3(SHOP_LAYOUT.staffPath.map(([x, y, z]) => new Vector3(x, y, z)), true, 'centripetal'),
    [],
  );
  const length = useMemo(() => curve.getLength(), [curve]);
  const tmp = useMemo(() => ({ p: new Vector3(), t: new Vector3() }), []);
  const dist = useRef(0);

  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    if (!reduced) dist.current = (dist.current + SPEED * Math.min(dt, 0.1)) % length;
    const u = dist.current / length;
    curve.getPointAt(u, tmp.p);
    curve.getTangentAt(u, tmp.t);
    g.position.set(tmp.p.x, 0, tmp.p.z);
    // Turn smoothly toward the walking direction.
    const want = Math.atan2(tmp.t.x, tmp.t.z);
    let d = want - g.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    g.rotation.y += reduced ? d : d * Math.min(1, dt * 8);
  });

  return (
    <group ref={ref}>
      <Person look={UNIFORM} pose="walk" reduced={reduced} apron={APRON} />
      {/* serving tray in the right hand */}
      <mesh position={[-0.26, 1.02, 0.28]} castShadow>
        <cylinderGeometry args={[0.16, 0.16, 0.015, 24]} />
        <meshStandardMaterial color="#b9bec4" metalness={0.8} roughness={0.3} />
      </mesh>
    </group>
  );
}

export function StaffFigure({ reduced, preparing = false }: { reduced: boolean; preparing?: boolean }) {
  const juice = SHOP_LAYOUT.counters.find(c => c.id === 'juice')!;
  const billing = SHOP_LAYOUT.counters.find(c => c.id === 'billing')!;
  return (
    <>
      <Waiter reduced={reduced} />
      {/* juicer stands between the juice counter and the back wall, facing the room */}
      <group position={[juice.position[0] + 0.6, 0, juice.position[1] - juice.size[1] / 2 - 0.22]}>
        <Person look={{ ...UNIFORM, skin: '#8d5524' }} pose="work" active={preparing} reduced={reduced} seed={3} apron={APRON} />
      </group>
      {/* cashier behind the billing counter, facing the room (-z) */}
      <group position={[billing.position[0] - 0.5, 0, billing.position[1] + billing.size[1] / 2 + 0.3]} rotation={[0, Math.PI, 0]}>
        <Person look={{ ...UNIFORM, shirt: '#2f4f4a', skin: '#c68642' }} pose="stand" reduced={reduced} seed={5} />
      </group>
    </>
  );
}
