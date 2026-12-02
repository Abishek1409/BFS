// Scene lighting: procedural room environment for reflections, warm key light with soft
// shadows, cool fill and a hemisphere ambient. RoomEnvironment needs no HDR download.
import { useThree } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import { PMREMGenerator } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** Hour of the day in India (0 to 24, fractional), refreshed every minute. */
function useShopHour(): number {
  const read = () => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date());
    const n = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0);
    return n('hour') + n('minute') / 60;
  };
  const [hour, setHour] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setHour(read()), 60_000);
    return () => clearInterval(id);
  }, []);
  return hour;
}

/** 1 at midday, 0 at night, with an hour of dawn (6 to 7) and dusk (18 to 19). */
export function daylight(hour: number): number {
  if (hour < 6 || hour >= 19) return 0;
  if (hour < 7) return hour - 6;
  if (hour >= 18) return 19 - hour;
  return 1;
}

export function Lighting() {
  const day = daylight(useShopHour());
  const night = 1 - day;
  const gl = useThree(s => s.gl);
  const scene = useThree(s => s.scene);

  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.45;
    room.dispose();
    pmrem.dispose();
    return () => { scene.environment = null; env.dispose(); };
  }, [gl, scene]);

  return (
    <>
      <hemisphereLight args={['#fff1dc', '#3a2618', 0.35 + 0.35 * day]} />
      {/* daytime: sun through the glass front; night: a dim cool spill from the street */}
      <directionalLight
        position={[7, 13, 9]}
        intensity={0.7 + 1.5 * day}
        color={day > 0.5 ? '#ffd7a8' : '#a9b8d8'}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-radius={4}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-camera-near={1}
        shadow-camera-far={40}
      />
      <directionalLight position={[-8, 6, -6]} intensity={0.5} color="#9fc4ff" />
      {/* the shop's white LED strips: always on, and the main light after dark */}
      <pointLight position={[-2.7, 2.8, 0.3]} intensity={6 + 4 * night} distance={9} decay={2} color="#eef3ff" />
      <pointLight position={[2.7, 2.8, 0.3]} intensity={6 + 4 * night} distance={9} decay={2} color="#eef3ff" />
      <pointLight position={[0, 2.8, -3.1]} intensity={5 + 3 * night} distance={8} decay={2} color="#f4f7ff" />
      <pointLight position={[0, 2.8, 3.8]} intensity={4 + 3 * night} distance={8} decay={2} color="#f4f7ff" />
      {/* warm wash on the gold walls from the LED strips along their tops */}
      <pointLight position={[-6.3, 2.1, 0]} intensity={2.5 + 2 * night} distance={6} decay={2} color="#ffd9a0" />
      <pointLight position={[6.3, 2.1, 0]} intensity={2.5 + 2 * night} distance={6} decay={2} color="#ffd9a0" />
    </>
  );
}
