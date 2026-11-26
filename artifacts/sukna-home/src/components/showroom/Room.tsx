import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBox } from '@react-three/drei';
import { ROOM } from './palette';
import { artTexture, linenTexture, parquetTexture, plasterTexture, rugTexture, skyTexture } from './textures';

function Window({ x, z, rotY, night }: { x: number; z: number; rotY: number; night: boolean }) {
  const sky = useMemo(() => skyTexture(night), [night]);
  useEffect(() => () => sky.dispose(), [sky]);
  const frame = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.5 }), []);
  const curtain = useMemo(() => new THREE.MeshStandardMaterial({ map: linenTexture('#efe6d4'), roughness: 1, side: THREE.DoubleSide, transparent: true, opacity: 0.93 }), []);
  const folds = useMemo(() => {
    const g = new THREE.PlaneGeometry(0.55, 2.35, 24, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 34) * 0.03);
    g.computeVertexNormals();
    return g;
  }, []);
  return <group position={[x, 0, z]} rotation={[0, rotY, 0]}>
    <mesh position={[0, 1.5, 0.005]}><planeGeometry args={[1.3, 1.5]} /><meshBasicMaterial map={sky} toneMapped={false} /></mesh>
    {[[0, 2.27, 1.42, 0.06], [0, 0.73, 1.42, 0.08], [-0.68, 1.5, 0.06, 1.6], [0.68, 1.5, 0.06, 1.6], [0, 1.5, 0.035, 1.5], [0, 1.6, 1.3, 0.03]].map(([px, py, w, h], i) => (
      <mesh key={i} position={[px, py, 0.03]} material={frame} castShadow><boxGeometry args={[w, h, 0.06]} /></mesh>
    ))}
    <mesh position={[0, 0.7, 0.1]} material={frame} receiveShadow><boxGeometry args={[1.5, 0.04, 0.16]} /></mesh>
    <mesh position={[0, 2.55, 0.16]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.012, 0.012, 2.2, 8]} /><meshStandardMaterial color="#b8925c" metalness={0.7} roughness={0.3} /></mesh>
    <mesh geometry={folds} material={curtain} position={[-0.92, 1.38, 0.16]} castShadow />
    <mesh geometry={folds} material={curtain} position={[0.92, 1.38, 0.16]} castShadow />
  </group>;
}

function Plant({ position }: { position: [number, number, number] }) {
  const leaf = useMemo(() => new THREE.MeshStandardMaterial({ color: '#5d7a4c', roughness: 0.8, side: THREE.DoubleSide }), []);
  const leaves = useMemo(() => Array.from({ length: 16 }, (_, i) => ({ a: (i / 16) * Math.PI * 2, t: 0.5 + (i % 4) * 0.18, h: 0.55 + (i % 5) * 0.13 })), []);
  return <group position={position}>
    <mesh position={[0, 0.2, 0]} castShadow><cylinderGeometry args={[0.18, 0.14, 0.4, 24]} /><meshStandardMaterial color="#e5d7c0" roughness={0.75} /></mesh>
    {leaves.map((l, i) => <mesh key={i} material={leaf} position={[Math.cos(l.a) * 0.1, 0.4 + l.h * 0.6, Math.sin(l.a) * 0.1]} rotation={[l.t * Math.sin(l.a), l.a, l.t * Math.cos(l.a)]} castShadow>
      <sphereGeometry args={[0.13, 10, 6, 0, Math.PI, 0, Math.PI]} />
    </mesh>)}
  </group>;
}

function FloorLamp({ position, night }: { position: [number, number, number]; night: boolean }) {
  return <group position={position}>
    <mesh position={[0, 0.02, 0]}><cylinderGeometry args={[0.16, 0.18, 0.03, 24]} /><meshStandardMaterial color="#2a2a2a" metalness={0.5} roughness={0.4} /></mesh>
    <mesh position={[0, 0.8, 0]}><cylinderGeometry args={[0.012, 0.012, 1.6, 8]} /><meshStandardMaterial color="#b8925c" metalness={0.7} roughness={0.3} /></mesh>
    <mesh position={[0, 1.62, 0]}><cylinderGeometry args={[0.16, 0.22, 0.28, 32, 1, true]} /><meshStandardMaterial color="#efe3cc" emissive="#ffc778" emissiveIntensity={night ? 1.4 : 0.15} side={THREE.DoubleSide} roughness={0.9} /></mesh>
    {night && <pointLight position={[0, 1.55, 0]} intensity={2.2} distance={4.5} decay={2} color="#ffb867" castShadow shadow-mapSize={[512, 512]} />}
  </group>;
}

export function Room({ night }: { night: boolean }) {
  const floor = useMemo(() => {
    const t = parquetTexture(); t.repeat.set(3, 3);
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 });
  }, []);
  const wall = useMemo(() => new THREE.MeshStandardMaterial({ map: plasterTexture('#eee3d2'), roughness: 0.95 }), []);
  const accent = useMemo(() => new THREE.MeshStandardMaterial({ map: plasterTexture('#d9cbb4'), roughness: 0.95 }), []);
  const base = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f6f1e8', roughness: 0.5 }), []);
  const rug = useMemo(() => new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 1 }), []);
  const art = useMemo(() => artTexture(), []);
  useEffect(() => () => {
    for (const material of [floor,wall,accent,rug]) material.map?.dispose();
    art.dispose();
  }, [floor,wall,accent,rug,art]);
  const { w, d, h, cz } = ROOM;
  const back = cz - d / 2, front = cz + d / 2;
  return <group>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, cz]} material={floor} receiveShadow><planeGeometry args={[w, d]} /></mesh>
    <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, h, cz]}><planeGeometry args={[w, d]} /><meshStandardMaterial color={night ? '#a79a87' : '#f7f1e7'} emissive={night ? '#6d5139' : '#d6c6ac'} emissiveIntensity={night ? 0.06 : 0.2} roughness={1} /></mesh>
    <mesh position={[0, h / 2, back]} material={accent} receiveShadow><planeGeometry args={[w, h]} /></mesh>
    <mesh position={[-w / 2, h / 2, cz]} rotation={[0, Math.PI / 2, 0]} material={wall} receiveShadow><planeGeometry args={[d, h]} /></mesh>
    <mesh position={[w / 2, h / 2, cz]} rotation={[0, -Math.PI / 2, 0]} material={wall} receiveShadow><planeGeometry args={[d, h]} /></mesh>
    <mesh position={[0, h / 2, front]} rotation={[0, Math.PI, 0]} material={wall}><planeGeometry args={[w, h]} /></mesh>
    {/* baseboards + crown */}
    {[[0, back + 0.01, 0, w], [-w / 2 + 0.01, cz, Math.PI / 2, d], [w / 2 - 0.01, cz, -Math.PI / 2, d], [0, front - 0.01, Math.PI, w]].map(([x, z, r, len], i) => (
      <group key={i} position={[x, 0, z]} rotation={[0, r, 0]}>
        <mesh position={[0, 0.06, 0]} material={base} receiveShadow><boxGeometry args={[len, 0.12, 0.02]} /></mesh>
        <mesh position={[0, h - 0.04, 0]} material={base}><boxGeometry args={[len, 0.08, 0.03]} /></mesh>
      </group>
    ))}
    {/* windows on right wall, sun direction */}
    <Window x={w / 2 - 0.01} z={-0.6} rotY={-Math.PI / 2} night={night} />
    <Window x={w / 2 - 0.01} z={2.3} rotY={-Math.PI / 2} night={night} />
    {/* wall art over bed */}
    <group position={[-0.2, 2.05, back + 0.02]}>
      <RoundedBox args={[1.0, 0.62, 0.04]} radius={0.01} position={[0, 0, 0.02]}><meshStandardMaterial color="#8e6a45" roughness={0.5} /></RoundedBox>
      <mesh position={[0, 0, 0.045]}><planeGeometry args={[0.9, 0.52]} /><meshStandardMaterial map={art} roughness={0.9} /></mesh>
    </group>
    <group position={[2.3, 1.75, back + 0.02]}>
      <RoundedBox args={[0.5, 0.65, 0.03]} radius={0.01} position={[0, 0, 0.015]}><meshStandardMaterial color="#203b5e" roughness={0.6} /></RoundedBox>
      <mesh position={[0, 0, 0.035]}><planeGeometry args={[0.42, 0.57]} /><meshStandardMaterial map={art} roughness={0.9} /></mesh>
    </group>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-0.4, 0.006, 0.6]} material={rug} receiveShadow><planeGeometry args={[2.6, 1.8]} /></mesh>
    <Plant position={[3.4, 0, -2.4]} />
    <Plant position={[-3.3, 0, 3.0]} />
    <FloorLamp position={[0.9, 0, -2.2]} night={night} />
  </group>;
}
