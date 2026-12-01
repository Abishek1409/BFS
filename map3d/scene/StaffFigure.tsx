// Staff: a waiter walking SHOP_LAYOUT.staffPath (or to a table whose order is ready), a juicer
// behind the juice station who works while any order is preparing, and a cashier at billing.
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CatmullRomCurve3, Vector3, type Group } from 'three';
import { SHOP_LAYOUT } from '../lib/layout.ts';
import { Person, type Look } from './People.tsx';

const SPEED = 0.9;   // metres per second, a relaxed walk
const UNIFORM: Look = { skin: '#a8703f', shirt: '#f4f1ea', pants: '#1f2a36', hair: '#141010' };
const APRON = '#2f4f4a';

const AISLE_Z = 0.3;   // walkway between the two table rows

/** Where the waiter stands to serve a table: the corner facing the aisle, clear of the chairs. */
function servePoint(table: string): Vector3 | null {
  const slot = SHOP_LAYOUT.tables.find(t => t.number === table);
  if (!slot) return null;
  const [x, z] = slot.position;
  return new Vector3(x + 0.7, 0, z + (z < AISLE_Z ? 0.7 : -0.7));
}

/**
 * The waiter walks the loop, but when a table's order is ready he goes along the aisle to that
 * table and waits there, then returns to the loop once it is served.
 */
function Waiter({ reduced, serveTable }: { reduced: boolean; serveTable: string | null }) {
  const ref = useRef<Group>(null);
  const curve = useMemo(
    () => new CatmullRomCurve3(SHOP_LAYOUT.staffPath.map(([x, y, z]) => new Vector3(x, y, z)), true, 'centripetal'),
    [],
  );
  const length = useMemo(() => curve.getLength(), [curve]);
  const tmp = useMemo(() => ({ p: new Vector3(), t: new Vector3(), d: new Vector3() }), []);
  const dist = useRef(0);
  const route = useRef<{ points: Vector3[]; i: number; rejoinAt: number | null } | null>(null);
  const [standing, setStanding] = useState(false);

  // Plan a route whenever the table to serve changes.
  useEffect(() => {
    const g = ref.current;
    if (!g) return;
    const here = new Vector3(g.position.x, 0, g.position.z);
    const aisle = (x: number) => new Vector3(x, 0, AISLE_Z);
    const target = serveTable ? servePoint(serveTable) : null;
    if (target) {
      route.current = { points: [aisle(here.x), aisle(target.x), target], i: 0, rejoinAt: null };
    } else if (route.current || standing) {
      // Back to the nearest point of the loop.
      let best = 0, bestD = Infinity;
      for (let k = 0; k < 120; k++) {
        const d = curve.getPointAt(k / 120, tmp.p).distanceTo(here);
        if (d < bestD) { bestD = d; best = k / 120; }
      }
      const join = curve.getPointAt(best).clone();
      route.current = { points: [aisle(here.x), aisle(join.x), join], i: 0, rejoinAt: best * length };
    }
    setStanding(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-plan only when the table changes
  }, [serveTable]);

  const face = (g: Group, dx: number, dz: number, dt: number) => {
    const want = Math.atan2(dx, dz);
    let d = want - g.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    g.rotation.y += reduced ? d : d * Math.min(1, dt * 8);
  };

  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    const step = SPEED * Math.min(dt, 0.1);
    const r = route.current;
    if (r) {
      const goal = r.points[r.i];
      tmp.d.set(goal.x - g.position.x, 0, goal.z - g.position.z);
      const left = tmp.d.length();
      if (reduced || left <= step) {
        g.position.set(goal.x, 0, goal.z);
        if (r.i < r.points.length - 1) { r.i++; return; }
        route.current = null;
        if (r.rejoinAt !== null) dist.current = r.rejoinAt;
        else setStanding(true);                   // arrived at the table: wait there
        return;
      }
      tmp.d.multiplyScalar(step / left);
      g.position.x += tmp.d.x;
      g.position.z += tmp.d.z;
      face(g, tmp.d.x, tmp.d.z, dt);
      return;
    }
    if (standing) {
      // Face the table while waiting.
      const slot = serveTable ? SHOP_LAYOUT.tables.find(t => t.number === serveTable) : null;
      if (slot) face(g, slot.position[0] - g.position.x, slot.position[1] - g.position.z, dt);
      return;
    }
    if (!reduced) dist.current = (dist.current + step) % length;
    const u = dist.current / length;
    curve.getPointAt(u, tmp.p);
    curve.getTangentAt(u, tmp.t);
    g.position.set(tmp.p.x, 0, tmp.p.z);
    face(g, tmp.t.x, tmp.t.z, dt);
  });

  return (
    <group ref={ref}>
      <Person look={UNIFORM} pose={standing ? 'stand' : 'walk'} reduced={reduced} apron={APRON} />
      {/* serving tray in the right hand */}
      <mesh position={[-0.26, 1.02, 0.28]} castShadow>
        <cylinderGeometry args={[0.16, 0.16, 0.015, 24]} />
        <meshStandardMaterial color="#b9bec4" metalness={0.8} roughness={0.3} />
      </mesh>
    </group>
  );
}

export function StaffFigure({ reduced, preparing = false, serveTable = null }: { reduced: boolean; preparing?: boolean; serveTable?: string | null }) {
  const juice = SHOP_LAYOUT.counters.find(c => c.id === 'juice')!;
  const billing = SHOP_LAYOUT.counters.find(c => c.id === 'billing')!;
  return (
    <>
      <Waiter reduced={reduced} serveTable={serveTable} />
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
