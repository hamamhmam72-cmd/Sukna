import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox, Html } from '@react-three/drei';
import * as THREE from 'three';
import type { Finish } from './palette';
import { grainTexture, linenTexture } from './textures';

type Common = { finish: Finish; open: boolean; guides: boolean; reduced: boolean };

export function useFinishMaterial(finish: Finish) {
  const map = useMemo(() => grainTexture(finish.grain), [finish.grain]);
  useEffect(() => () => map.dispose(), [map]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({
    map,
    roughnessMap: map,
    bumpMap: finish.grain === 'wood' ? map : null,
    bumpScale: finish.grain === 'wood' ? 0.012 : 0,
    roughness: finish.roughness,
    metalness: 0.015,
  }), [map, finish.grain, finish.roughness]);
  const target = useMemo(() => new THREE.Color(finish.hex), [finish.hex]);
  // first paint immediately
  if (mat.userData.init !== true) { mat.color.copy(target); mat.userData.init = true; }
  useFrame((_, dt) => { mat.color.lerp(target, Math.min(1, dt * 6)); });
  return mat;
}

function Panel({ args, position, mat, radius = 0.012, rotation }: { args: [number, number, number]; position: [number, number, number]; mat: THREE.Material; radius?: number; rotation?: [number, number, number] }) {
  return <RoundedBox args={args} radius={radius} smoothness={3} position={position} rotation={rotation} castShadow receiveShadow material={mat} />;
}

const handleMat = new THREE.MeshStandardMaterial({ color: '#b8925c', metalness: 0.8, roughness: 0.3 });
function Handle({ position, vertical = false }: { position: [number, number, number]; vertical?: boolean }) {
  return <mesh position={position} rotation={vertical ? [0, 0, 0] : [0, 0, Math.PI / 2]} castShadow material={handleMat}><capsuleGeometry args={[0.008, vertical ? 0.16 : 0.12, 4, 8]} /></mesh>;
}

/** Animated hinge door. pivot on x edge. */
function Door({ w, h, pos, side, open, mat, reduced }: { w: number; h: number; pos: [number, number, number]; side: 1 | -1; open: boolean; mat: THREE.Material; reduced: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (!ref.current) return;
    const goal = open ? side * -1.25 : 0;
    ref.current.rotation.y = reduced ? goal : THREE.MathUtils.damp(ref.current.rotation.y, goal, 5, dt);
  });
  return <group ref={ref} position={[pos[0] - (side * w) / 2, pos[1], pos[2]]}>
    <Panel args={[w - 0.006, h, 0.02]} position={[(side * w) / 2, 0, 0]} mat={mat} />
    <Handle position={[side * (w - 0.05), 0, 0.02]} vertical />
  </group>;
}

function Drawer({ w, h, d, pos, open, mat, reduced }: { w: number; h: number; d: number; pos: [number, number, number]; open: boolean; mat: THREE.Material; reduced: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (!ref.current) return;
    const goal = pos[2] + (open ? d * 0.6 : 0);
    ref.current.position.z = reduced ? goal : THREE.MathUtils.damp(ref.current.position.z, goal, 5, dt);
  });
  return <group ref={ref} position={pos}>
    <Panel args={[w, h, 0.02]} position={[0, 0, 0]} mat={mat} />
    <Panel args={[w - 0.04, h * 0.7, d - 0.04]} position={[0, -h * 0.1, -d / 2]} mat={mat} radius={0.005} />
    <Handle position={[0, 0, 0.022]} />
  </group>;
}

function Guide({ size, label }: { size: [number, number, number]; label: string }) {
  const geo = useMemo(() => {
    const source = new THREE.BoxGeometry(size[0],size[1],size[2]);
    const edges = new THREE.EdgesGeometry(source); source.dispose(); return edges;
  }, [size[0],size[1],size[2]]);
  useEffect(() => () => geo.dispose(), [geo]);
  return <group>
    <lineSegments geometry={geo}><lineBasicMaterial color="#d6aa6c" /></lineSegments>
    <Html center position={[0, size[1] / 2 + 0.12, 0]} distanceFactor={4} zIndexRange={[10, 0]}>
      <span dir="rtl" style={{ background: '#203b5e', color: '#f8f4eb', padding: '3px 8px', borderRadius: 999, fontSize: 11, whiteSpace: 'nowrap', fontFamily: 'IBM Plex Sans Arabic, sans-serif' }}>{label}</span>
    </Html>
  </group>;
}

export function Bed({ finish, open, guides, reduced, dims }: Common & { dims: { l: number; w: number; h: number } }) {
  const mat = useFinishMaterial(finish);
  const linen = useMemo(() => new THREE.MeshStandardMaterial({ map: linenTexture('#f3eee6'), roughness: 0.95 }), []);
  const throwMat = useMemo(() => new THREE.MeshStandardMaterial({ map: linenTexture('#cdb89a'), roughness: 1 }), []);
  const pillowSand = useMemo(() => new THREE.MeshStandardMaterial({ map: linenTexture('#d8c5a6'), roughness: 1 }), []);
  const L = dims.l, W = dims.w, base = Math.max(0.3, dims.h);
  return <group>
    {/* storage base */}
    <Panel args={[W, base, L]} position={[0, base / 2, 0]} mat={mat} radius={0.02} />
    <Drawer w={W * 0.42} h={base * 0.6} d={L * 0.45} pos={[-W * 0.24, base * 0.5, L / 2 - L * 0.22]} open={open} mat={mat} reduced={reduced} />
    <Drawer w={W * 0.42} h={base * 0.6} d={L * 0.45} pos={[W * 0.24, base * 0.5, L / 2 - L * 0.22]} open={open} mat={mat} reduced={reduced} />
    {/* bookcase headboard with cubbies, matching reference */}
    <group position={[0, 0, -L / 2 - 0.13]}>
      <Panel args={[W + 0.1, 1.15, 0.26]} position={[0, 0.575, 0]} mat={mat} radius={0.015} />
      {[-0.36, -0.12, 0.05, 0.18, 0.36].map((x, i) => (
        <mesh key={i} position={[x * W, 0.97, 0.05]}><boxGeometry args={[W * (i === 0 || i === 4 ? 0.2 : 0.11), i === 2 || i === 3 ? 0.13 : 0.26, 0.18]} /><meshStandardMaterial color="#2b2520" transparent opacity={0.18} /></mesh>
      ))}
      <mesh position={[-0.36 * W, 0.92, 0.1]} castShadow><cylinderGeometry args={[0.04, 0.035, 0.08, 16]} /><meshStandardMaterial color="#e8e0d2" roughness={0.7} /></mesh>
      <mesh position={[-0.36 * W, 1.0, 0.1]}><sphereGeometry args={[0.05, 12, 12]} /><meshStandardMaterial color="#6f8a5a" roughness={0.9} /></mesh>
      <mesh position={[0.36 * W, 0.92, 0.1]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.045, 0.045, 0.03, 24]} /><meshStandardMaterial color="#d9c7a3" metalness={0.5} roughness={0.3} /></mesh>
      <mesh position={[0.05 * W, 0.93, 0.08]}><boxGeometry args={[0.18, 0.05, 0.12]} /><meshStandardMaterial color="#b9a483" /></mesh>
    </group>
    {/* mattress + bedding */}
    <RoundedBox args={[W - 0.06, 0.2, L - 0.06]} radius={0.06} smoothness={4} position={[0, base + 0.1, 0]} material={linen} castShadow receiveShadow />
    <RoundedBox args={[W * 0.86, 0.12, 0.4]} radius={0.06} smoothness={4} position={[-W * 0.04, base + 0.26, -L / 2 + 0.3]} rotation={[-0.25, 0, 0.03]} material={pillowSand} castShadow />
    <RoundedBox args={[W * 0.7, 0.1, 0.34]} radius={0.05} smoothness={4} position={[W * 0.04, base + 0.3, -L / 2 + 0.42]} rotation={[-0.2, 0, -0.02]} material={linen} castShadow />
    <RoundedBox args={[W + 0.02, 0.03, L * 0.32]} radius={0.012} smoothness={3} position={[0, base + 0.215, L * 0.12]} rotation={[0, 0.06, 0]} material={throwMat} castShadow />
    {guides && <group position={[0, base / 2 + 0.3, 0]}><Guide size={[W, base + 0.6, L]} label={`${Math.round(L * 100)} × ${Math.round(W * 100)} سم`} /></group>}
  </group>;
}

export function Nightstand({ finish, open, reduced }: Omit<Common, 'guides'>) {
  const mat = useFinishMaterial(finish);
  return <group>
    <Panel args={[0.46, 0.5, 0.4]} position={[0, 0.25, 0]} mat={mat} />
    <Drawer w={0.42} h={0.18} d={0.34} pos={[0, 0.36, 0.2]} open={open} mat={mat} reduced={reduced} />
  </group>;
}

export function Desk({ finish, open, guides, reduced }: Common) {
  const mat = useFinishMaterial(finish);
  const chair = useMemo(() => new THREE.MeshStandardMaterial({ map: linenTexture('#203b5e'), roughness: 0.95 }), []);
  return <group>
    <Panel args={[1.4, 0.04, 0.65]} position={[0, 0.75, 0]} mat={mat} />
    <Panel args={[0.04, 0.73, 0.6]} position={[0.68, 0.365, 0]} mat={mat} />
    <Panel args={[0.42, 0.73, 0.6]} position={[-0.47, 0.365, 0]} mat={mat} />
    <Drawer w={0.38} h={0.16} d={0.5} pos={[-0.47, 0.6, 0.31]} open={open} mat={mat} reduced={reduced} />
    <Drawer w={0.38} h={0.3} d={0.5} pos={[-0.47, 0.25, 0.31]} open={open} mat={mat} reduced={reduced} />
    <Panel args={[1.32, 0.3, 0.02]} position={[0, 0.5, -0.29]} mat={mat} />
    {/* lamp */}
    <mesh position={[0.5, 0.78, -0.15]}><cylinderGeometry args={[0.06, 0.07, 0.02, 24]} /><meshStandardMaterial color="#b8925c" metalness={0.7} roughness={0.3} /></mesh>
    <mesh position={[0.5, 0.95, -0.15]}><cylinderGeometry args={[0.008, 0.008, 0.34, 8]} /><meshStandardMaterial color="#b8925c" metalness={0.7} roughness={0.3} /></mesh>
    <mesh position={[0.5, 1.12, -0.15]}><coneGeometry args={[0.1, 0.12, 24, 1, true]} /><meshStandardMaterial color="#f1e3c8" emissive="#ffcf8a" emissiveIntensity={0.4} side={THREE.DoubleSide} /></mesh>
    {/* books + laptop */}
    <mesh position={[-0.1, 0.785, -0.1]} castShadow><boxGeometry args={[0.34, 0.02, 0.24]} /><meshStandardMaterial color="#3a3f47" metalness={0.4} roughness={0.4} /></mesh>
    {/* chair */}
    <group position={[0.1, 0, 0.6]}>
      <RoundedBox args={[0.48, 0.08, 0.46]} radius={0.03} position={[0, 0.46, 0]} material={chair} castShadow />
      <RoundedBox args={[0.46, 0.42, 0.06]} radius={0.03} position={[0, 0.72, 0.21]} material={chair} castShadow />
      {[[-0.2, -0.18], [0.2, -0.18], [-0.2, 0.18], [0.2, 0.18]].map(([x, z], i) => <mesh key={i} position={[x, 0.21, z]} castShadow><cylinderGeometry args={[0.015, 0.012, 0.42, 8]} /><meshStandardMaterial color="#b8925c" metalness={0.6} roughness={0.35} /></mesh>)}
    </group>
    {guides && <group position={[0, 0.38, 0]}><Guide size={[1.4, 0.77, 0.65]} label="140 × 65 × 75 سم" /></group>}
  </group>;
}

export function Wardrobe({ finish, open, guides, reduced }: Common) {
  const mat = useFinishMaterial(finish);
  const inner = useMemo(() => new THREE.MeshStandardMaterial({ color: '#efe6d6', roughness: 0.7 }), []);
  const W = 1.8, H = 2.3, D = 0.6, doors = 3;
  const dw = W / doors;
  return <group>
    <Panel args={[W, H, 0.02]} position={[0, H / 2, -D / 2]} mat={inner} />
    <Panel args={[0.02, H, D]} position={[-W / 2, H / 2, 0]} mat={mat} />
    <Panel args={[0.02, H, D]} position={[W / 2, H / 2, 0]} mat={mat} />
    <Panel args={[W, 0.03, D]} position={[0, H, 0]} mat={mat} />
    <Panel args={[W, 0.08, D]} position={[0, 0.04, 0]} mat={mat} />
    <Panel args={[W - 0.04, 0.02, D - 0.04]} position={[0, 1.9, 0]} mat={inner} />
    <mesh position={[0, 1.78, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.012, 0.012, W - 0.06, 8]} /><meshStandardMaterial color="#b8925c" metalness={0.8} roughness={0.3} /></mesh>
    {[-0.5, -0.2, 0.15, 0.45].map((x, i) => <mesh key={i} position={[x, 1.35, 0]} castShadow><boxGeometry args={[0.04, 0.8, 0.4]} /><meshStandardMaterial color={['#c7b299', '#203b5e', '#e6dccb', '#8e6a45'][i]} roughness={1} /></mesh>)}
    {Array.from({ length: doors }).map((_, i) => (
      <Door key={i} w={dw} h={H - 0.12} pos={[-W / 2 + dw * i + dw / 2, H / 2 + 0.02, D / 2 + 0.012]} side={i % 2 === 0 ? 1 : -1} open={open} mat={mat} reduced={reduced} />
    ))}
    {guides && <group position={[0, H / 2, 0]}><Guide size={[W, H, D]} label="180 × 60 × 230 سم" /></group>}
  </group>;
}

export function ShoeCabinet({ finish, open, guides, reduced }: Common) {
  const mat = useFinishMaterial(finish);
  return <group>
    <Panel args={[1.0, 0.95, 0.35]} position={[0, 0.5, 0]} mat={mat} />
    <Door w={0.5} h={0.85} pos={[-0.25, 0.52, 0.185]} side={1} open={open} mat={mat} reduced={reduced} />
    <Door w={0.5} h={0.85} pos={[0.25, 0.52, 0.185]} side={-1} open={open} mat={mat} reduced={reduced} />
    {[[-0.2, '#203b5e'], [0.2, '#c49a6c']].map(([x, c], i) => <mesh key={i} position={[x as number, 0.3, 0.02]}><boxGeometry args={[0.22, 0.08, 0.28]} /><meshStandardMaterial color={c as string} roughness={0.8} /></mesh>)}
    {/* tray + vase on top */}
    <mesh position={[0.25, 1.05, 0]} castShadow><cylinderGeometry args={[0.05, 0.07, 0.16, 20]} /><meshStandardMaterial color="#d8c5a6" roughness={0.6} /></mesh>
    {guides && <group position={[0, 0.5, 0]}><Guide size={[1.0, 1.0, 0.35]} label="100 × 35 × 95 سم" /></group>}
  </group>;
}

export function DisplayShelf({ finish, guides }: Common) {
  const mat = useFinishMaterial(finish);
  const width = 0.78;
  const height = 1.72;
  const depth = 0.28;
  return <group>
    <Panel args={[width, height, 0.025]} position={[0, height / 2, -depth / 2]} mat={mat} />
    <Panel args={[0.035, height, depth]} position={[-width / 2 + 0.0175, height / 2, 0]} mat={mat} />
    <Panel args={[0.035, height, depth]} position={[width / 2 - 0.0175, height / 2, 0]} mat={mat} />
    <Panel args={[width, 0.035, depth]} position={[0, height - 0.0175, 0]} mat={mat} />
    <Panel args={[width, 0.045, depth]} position={[0, 0.0225, 0]} mat={mat} />
    {Array.from({ length: 5 }, (_, index) => (
      <Panel
        key={index}
        args={[width - 0.045, 0.025, depth - 0.025]}
        position={[0, ((index + 1) * height) / 6, 0.005]}
        mat={mat}
        radius={0.004}
      />
    ))}
    {guides && <group position={[0, height / 2, 0]}><Guide size={[width, height, depth]} label="حسب القياس" /></group>}
  </group>;
}
