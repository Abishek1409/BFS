// Low-poly articulated people: seated customers, a walking waiter and counter staff.
// Real-world scale (≈1.65 m standing, seat at 0.46 m). Faces +z in local space.
// Geometries are shared module-wide; each person owns 4 small materials.
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { CapsuleGeometry, MeshStandardMaterial, SphereGeometry, type Group } from 'three';

export type Pose = 'sit' | 'walk' | 'work' | 'stand';

export interface Look { skin: string; shirt: string; pants: string; hair: string; }

const SKINS = ['#8d5524', '#a8703f', '#c68642', '#b97a4f', '#7a4a26', '#d29b6c'];
const SHIRTS = ['#c0392b', '#2e86c1', '#f4d03f', '#27ae60', '#8e44ad', '#e67e22', '#ecf0f1', '#34495e', '#d35480', '#16a085'];
const PANTS = ['#2c3e50', '#1f2a36', '#4a3b2f', '#3d4f63', '#222222', '#5b4636'];
const HAIR = ['#141010', '#2b1d14', '#3b2a1e', '#1c1c1c', '#5a3d25'];

/** Deterministic look from a seed, so the same table always seats the same people. */
export function lookFor(seed: number): Look {
  const r = (k: number) => Math.abs(Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453) % 1;
  const pick = <T,>(a: T[], k: number) => a[Math.floor(r(k) * a.length)];
  return { skin: pick(SKINS, 1), shirt: pick(SHIRTS, 2), pants: pick(PANTS, 3), hair: pick(HAIR, 4) };
}

// Shared geometry (metres).
const G = {
  torso: new CapsuleGeometry(0.16, 0.3, 6, 16),
  head: new SphereGeometry(0.105, 20, 16),
  hair: new SphereGeometry(0.11, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
  upperArm: new CapsuleGeometry(0.042, 0.24, 4, 10).translate(0, -0.16, 0),
  foreArm: new CapsuleGeometry(0.036, 0.22, 4, 10).translate(0, -0.14, 0),
  thigh: new CapsuleGeometry(0.06, 0.32, 4, 10).translate(0, -0.21, 0),
  shin: new CapsuleGeometry(0.05, 0.34, 4, 10).translate(0, -0.22, 0),
};

const HIP_STAND = 0.9;
const HIP_SIT = 0.5;

interface PersonProps {
  look: Look;
  pose: Pose;
  /** Work/walk animation on (e.g. staff juicing while an order is preparing). */
  active?: boolean;
  reduced: boolean;
  seed?: number;
  apron?: string;
}

export function Person({ look, pose, active = true, reduced, seed = 0, apron }: PersonProps) {
  const mats = useMemo(() => ({
    skin: new MeshStandardMaterial({ color: look.skin, roughness: 0.65 }),
    shirt: new MeshStandardMaterial({ color: look.shirt, roughness: 0.85 }),
    pants: new MeshStandardMaterial({ color: look.pants, roughness: 0.9 }),
    hair: new MeshStandardMaterial({ color: look.hair, roughness: 0.7 }),
    apron: apron ? new MeshStandardMaterial({ color: apron, roughness: 0.8 }) : null,
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the colours, not the object
  }), [look.skin, look.shirt, look.pants, look.hair, apron]);
  useEffect(() => () => { for (const m of Object.values(mats)) m?.dispose(); }, [mats]);

  const legL = useRef<Group>(null), legR = useRef<Group>(null);
  const kneeL = useRef<Group>(null), kneeR = useRef<Group>(null);
  const armL = useRef<Group>(null), armR = useRef<Group>(null);
  const elbowL = useRef<Group>(null), elbowR = useRef<Group>(null);
  const head = useRef<Group>(null), body = useRef<Group>(null);

  const sit = pose === 'sit';
  const hip = sit ? HIP_SIT : HIP_STAND;

  useFrame(({ clock }) => {
    const t = clock.elapsedTime + seed * 1.7;
    const set = (g: Group | null, x: number, z = 0) => { if (g) { g.rotation.x = x; g.rotation.z = z; } };
    if (sit) {
      set(legL.current, -Math.PI / 2, 0.06); set(legR.current, -Math.PI / 2, -0.06);
      set(kneeL.current, Math.PI / 2); set(kneeR.current, Math.PI / 2);
      // Elbows on the table, one hand occasionally lifting a glass.
      const sip = reduced ? 0 : Math.max(0, Math.sin(t * 0.6)) ** 6;
      set(armL.current, -0.75 - sip * 0.6, 0.12); set(armR.current, -0.75, -0.12);
      set(elbowL.current, -0.9 - sip * 0.9); set(elbowR.current, -0.9);
      if (head.current) head.current.rotation.y = reduced ? 0 : Math.sin(t * 0.35) * 0.35;
      return;
    }
    if (pose === 'walk' && !reduced && active) {
      const s = Math.sin(t * 7);
      set(legL.current, s * 0.5); set(legR.current, -s * 0.5);
      set(kneeL.current, Math.max(0, -s) * 0.7); set(kneeR.current, Math.max(0, s) * 0.7);
      set(armL.current, -s * 0.45, 0.06); set(armR.current, s * 0.45, -0.06);
      set(elbowL.current, -0.35); set(elbowR.current, -0.35);
      if (body.current) body.current.position.y = Math.abs(Math.cos(t * 7)) * 0.03;
      return;
    }
    set(legL.current, 0); set(legR.current, 0); set(kneeL.current, 0); set(kneeR.current, 0);
    if (body.current) body.current.position.y = 0;
    if (pose === 'work') {
      const w = reduced || !active ? 0 : Math.sin(t * 5);
      set(armL.current, -0.9 + w * 0.15, 0.1); set(armR.current, -0.9 - w * 0.15, -0.1);
      set(elbowL.current, -0.7 + w * 0.2); set(elbowR.current, -0.7 - w * 0.2);
      if (head.current) head.current.rotation.x = 0.25;
    } else {
      const b = reduced ? 0 : Math.sin(t * 1.2) * 0.03;
      set(armL.current, b, 0.08); set(armR.current, -b, -0.08);
      set(elbowL.current, -0.15); set(elbowR.current, -0.15);
    }
  });

  const leg = (side: 1 | -1, ref: typeof legL, knee: typeof kneeL) => (
    <group ref={ref} position={[side * 0.085, hip, 0]}>
      <mesh geometry={G.thigh} material={mats.pants} castShadow />
      <group ref={knee} position={[0, -0.42, 0]}>
        <mesh geometry={G.shin} material={mats.pants} castShadow />
        <mesh position={[0, -0.45, 0.04]} material={mats.hair} castShadow>
          <boxGeometry args={[0.09, 0.06, 0.2]} />
        </mesh>
      </group>
    </group>
  );
  const arm = (side: 1 | -1, ref: typeof armL, elbow: typeof elbowL) => (
    <group ref={ref} position={[side * 0.22, hip + 0.5, 0]}>
      <mesh geometry={G.upperArm} material={mats.shirt} castShadow />
      <group ref={elbow} position={[0, -0.3, 0]}>
        <mesh geometry={G.foreArm} material={mats.skin} castShadow />
      </group>
    </group>
  );

  return (
    <group ref={body}>
      {leg(1, legL, kneeL)}
      {leg(-1, legR, kneeR)}
      <mesh geometry={G.torso} material={mats.shirt} position={[0, hip + 0.3, 0]} castShadow />
      {mats.apron && (
        <mesh position={[0, hip + 0.18, 0.15]} material={mats.apron}>
          <boxGeometry args={[0.28, 0.5, 0.02]} />
        </mesh>
      )}
      {arm(1, armL, elbowL)}
      {arm(-1, armR, elbowR)}
      <group ref={head} position={[0, hip + 0.68, 0]}>
        <mesh geometry={G.head} material={mats.skin} castShadow />
        <mesh geometry={G.hair} material={mats.hair} position={[0, 0.02, -0.01]} rotation={[-0.25, 0, 0]} />
      </group>
    </group>
  );
}
