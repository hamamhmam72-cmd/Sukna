import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { AdaptiveDpr, ContactShadows, OrbitControls, PerformanceMonitor } from '@react-three/drei';
import * as THREE from 'three';
import type { ComponentRef } from 'react';
type OrbitControlsImpl = ComponentRef<typeof OrbitControls>;
import type { ProductCategory } from '@workspace/api-client-react';
import { Moon, Ruler, Sun, DoorOpen, Play, Pause } from 'lucide-react';
import { FINISHES, ZONES, findFinish, readShowroomPreferences, saveShowroomFinish, type Finish, type Zone } from './palette';
import { CAMERA_BOUNDS, TARGET_BOUNDS, clampVectorToBounds, getZoneCamera } from './camera';
import { Room } from './Room';
import { Bed, Desk, DisplayShelf, Nightstand, ShoeCabinet, Wardrobe } from './Furniture';

export type Showroom3DProps = {
  category?: ProductCategory;
  color?: string;
  dimensions?: { lengthCm: number; widthCm: number; heightCm: number };
  className?: string;
  /** Called when the user picks a swatch inside the viewer. */
  onColorChange?: (finish: { nameAr: string; hex: string }) => void;
};

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => {
    try { return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true; }
    catch { return false; }
  });
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', on);
      return () => mq.removeEventListener('change', on);
    }
    mq.addListener?.(on);
    return () => mq.removeListener?.(on);
  }, []);
  return reduced;
}

function webglAvailable() {
  // Avoid acquiring an unreleased probe context. Repeatedly opening the
  // customizer can otherwise exhaust the browser's WebGL-context limit.
  return typeof window !== 'undefined' &&
    (typeof window.WebGLRenderingContext !== 'undefined' ||
      typeof window.WebGL2RenderingContext !== 'undefined');
}

class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode; onError?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) {
    console.error('3D showroom scene failed; keeping the rest of the page available.', error);
    this.props.onError?.();
  }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

const DAY_SUN = new THREE.Color('#fff0d8');
const NIGHT_SUN = new THREE.Color('#8b9fc8');
const DAY_AMBIENT = new THREE.Color('#f5eee2');
const NIGHT_AMBIENT = new THREE.Color('#f0bf8e');

function CameraRig({ zone, reduced, onUserAction }: { zone: Zone; reduced: boolean; onUserAction: () => void }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();
  const goal = useMemo(() => getZoneCamera(zone), [zone]);
  const moving = useRef(true);
  const camGoal = useMemo(() => new THREE.Vector3(...goal.cam), [goal]);
  const tgtGoal = useMemo(() => new THREE.Vector3(...goal.target), [goal]);
  useEffect(() => { moving.current = true; }, [goal]);
  useEffect(() => {
    const element = controls.current?.domElement;
    if (!element) return;
    const stop = () => {
      moving.current = false;
      onUserAction();
    };
    element.addEventListener('pointerdown', stop);
    element.addEventListener('touchstart', stop, { passive: true });
    element.addEventListener('wheel', stop, { passive: true });
    return () => {
      element.removeEventListener('pointerdown', stop);
      element.removeEventListener('touchstart', stop);
      element.removeEventListener('wheel', stop);
    };
  }, [onUserAction]);
  useFrame((_, dt) => {
    const c = controls.current;
    if (!c?.target || !camera?.position) return;
    if (moving.current) {
      if (reduced) { camera.position.copy(camGoal); c.target.copy(tgtGoal); moving.current = false; }
      else {
        // Exponential damping gives each zone change a slow, eased settle.
        const k = 1 - Math.exp(-1.9 * dt);
        camera.position.lerp(camGoal, k);
        c.target.lerp(tgtGoal, k);
        if (camera.position.distanceTo(camGoal) < 0.008 && c.target.distanceTo(tgtGoal) < 0.008) moving.current = false;
      }
    }
    clampVectorToBounds(c.target, TARGET_BOUNDS);
    clampVectorToBounds(camera.position, CAMERA_BOUNDS);
    c.update();
    // Clamp again after OrbitControls applies damping, so user input cannot
    // carry the camera outside the room-safe volume.
    clampVectorToBounds(camera.position, CAMERA_BOUNDS);
  });
  return <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.08} enablePan={false}
    minDistance={0.8} maxDistance={4.2} minPolarAngle={Math.PI * 0.22} maxPolarAngle={Math.PI * 0.52}
    minAzimuthAngle={-Math.PI} maxAzimuthAngle={Math.PI}
    onStart={() => { moving.current = false; onUserAction(); }} />;
}

function Lights({ night }: { night: boolean }) {
  const sun = useRef<THREE.DirectionalLight>(null);
  const amb = useRef<THREE.HemisphereLight>(null);
  const { gl } = useThree();
  useFrame((_, dt) => {
    const s = sun.current, a = amb.current;
    if (!s || !a) return;
    s.intensity = THREE.MathUtils.damp(s.intensity, night ? 0.18 : 2.35, 3, dt);
    s.color.lerp(night ? NIGHT_SUN : DAY_SUN, 1 - Math.exp(-2.5 * dt));
    a.intensity = THREE.MathUtils.damp(a.intensity, night ? 0.38 : 0.82, 3, dt);
    a.color.lerp(night ? NIGHT_AMBIENT : DAY_AMBIENT, 1 - Math.exp(-2.5 * dt));
    gl.toneMappingExposure = THREE.MathUtils.damp(gl.toneMappingExposure, night ? 0.82 : 1.05, 2.5, dt);
  });
  return <>
    <hemisphereLight ref={amb} args={['#f5eee2', '#8a6a4a', 0.82]} />
    <directionalLight ref={sun} position={[6, 3.6, 0.8]} intensity={2.35} color="#fff0d8" castShadow
      shadow-mapSize={[1536, 1536]} shadow-bias={-0.0004} shadow-normalBias={0.03}
      shadow-camera-left={-5} shadow-camera-right={5} shadow-camera-top={4} shadow-camera-bottom={-4} />
    {night && <>
      <pointLight position={[-1.2, 2.6, 0.4]} intensity={1.15} distance={6} color="#ffbf80" />
      <pointLight position={[2.3, 1.2, -1.3]} intensity={0.9} distance={3} color="#ffc98a" />
    </>}
  </>;
}

function Scene({ zone, finish, night, guides, open, reduced, dims, onUserAction }: { zone: Zone; finish: Finish; night: boolean; guides: boolean; open: boolean; reduced: boolean; dims: { l: number; w: number; h: number }; onUserAction: () => void }) {
  const common = { finish, open, guides, reduced };
  const g = (z: Zone) => guides && (zone === z || zone === 'home' || (zone === 'bedroom-sets' && z === 'beds'));
  return <>
    <Lights night={night} />
    <Room night={night} />
    <group position={[-1.2, 0, -2.2 + dims.l / 2 + 0.26]}><Bed {...common} guides={g('beds')} dims={dims} /></group>
    <group position={[-1.2 - dims.w / 2 - 0.4, 0, -2.0]}><Nightstand {...common} /></group>
    <group position={[-1.2 + dims.w / 2 + 0.4, 0, -2.0]}><Nightstand {...common} /></group>
    <group position={[2.4, 0, -1.9]}><Desk {...common} guides={g('desks')} /></group>
    <group position={[-3.45, 0, 1.0]} rotation={[0, Math.PI / 2, 0]}><Wardrobe {...common} guides={g('wardrobes')} /></group>
    <group position={[3.5, 0, 1.4]} rotation={[0, -Math.PI / 2, 0]}><ShoeCabinet {...common} guides={g('shoe-cabinets')} /></group>
    <group position={[-2.55, 0, -0.7]}><DisplayShelf {...common} guides={g('shelves')} /></group>
    <ContactShadows position={[0, 0.01, 0.5]} scale={8} blur={2.8} opacity={night ? 0.48 : 0.38} far={2.4} resolution={512} frames={1} />
    <CameraRig zone={zone} reduced={reduced} onUserAction={onUserAction} />
  </>;
}

function Fallback({ message }: { message: string }) {
  return <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#eee6d8] p-6 text-center" dir="rtl">
    <img src={`${import.meta.env.BASE_URL}assets/bed-white.webp`} alt="معاينة سرير بتخزين مدمج" onError={(event) => { event.currentTarget.hidden = true; }} className="max-h-[60%] rounded-xl object-contain" />
    <p className="text-sm text-[#5e594f]">{message}</p>
  </div>;
}

function SceneFallback({ onRetry }: { onRetry: () => void }) {
  return <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#eee6d8] p-6 text-center" dir="rtl" role="alert">
    <img src={`${import.meta.env.BASE_URL}assets/bed-white.webp`} alt="مرجع سرير أبيض بتخزين مدمج" onError={(event) => { event.currentTarget.hidden = true; }} className="max-h-[60%] rounded-xl object-contain" />
    <p className="text-sm text-[#5e594f]">تعذر تشغيل معاينة الغرفة ثلاثية الأبعاد. يمكنك متابعة استخدام المتجر أو المحاولة مجدداً.</p>
    <button type="button" onClick={onRetry} className="rounded-full bg-[#203b5e] px-5 py-2.5 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7864a]">إعادة تحميل المعاينة</button>
  </div>;
}

function LoadingVeil() {
  return <div className="absolute inset-0 flex items-center justify-center bg-[#efe7da]" role="status">
    <div className="flex flex-col items-center gap-3"><div className="h-1 w-40 overflow-hidden rounded-full bg-[#ddd0bb]"><div className="h-full w-1/3 animate-pulse rounded-full bg-[#203b5e]" /></div><span className="text-xs text-[#766b5c]">نجهّز الغرفة…</span></div>
  </div>;
}

export default function Showroom3D({ category, color, dimensions, className = '', onColorChange }: Showroom3DProps) {
  const reduced = usePrefersReducedMotion();
  const [zone, setZone] = useState<Zone>(category ?? 'home');
  const [finish, setFinish] = useState<Finish>(() => findFinish(color ?? readShowroomPreferences().finishHex));
  const [night, setNight] = useState(false);
  const [guides, setGuides] = useState(false);
  const [open, setOpen] = useState(false);
  const [tour, setTour] = useState(false);
  const tourActive = useRef(false);
  const [ready, setReady] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [sceneAttempt, setSceneAttempt] = useState(0);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const [dpr, setDpr] = useState<[number, number]>([1, 1.6]);
  const [gl] = useState(() => (typeof window === 'undefined' ? false : webglAvailable()));

  useEffect(() => { if (color) setFinish(findFinish(color)); }, [color]);
  useEffect(() => {
    const canvas = rendererRef.current?.domElement;
    if (!canvas) return;
    const handleContextLost = (event: Event) => {
      event.preventDefault();
      setSceneFailed(true);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);
    return () => canvas.removeEventListener('webglcontextlost', handleContextLost);
  }, [ready, sceneAttempt]);

  const dims = useMemo(() => {
    const clamp = (v: number | undefined, d: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, (v ?? d) / 100));
    return { l: clamp(dimensions?.lengthCm, 200, 1.6, 2.3), w: clamp(dimensions?.widthCm, 160, 0.9, 2.0), h: clamp(dimensions?.heightCm, 40, 0.3, 0.55) };
  }, [dimensions?.lengthCm, dimensions?.widthCm, dimensions?.heightCm]);

  const pick = (f: Finish) => {
    setFinish(f);
    saveShowroomFinish(f.hex);
    onColorChange?.({ nameAr: f.nameAr, hex: f.hex });
  };
  const stopTour = useCallback(() => {
    tourActive.current = false;
    setTour(false);
  }, []);
  useEffect(() => {
    if (!category) return;
    stopTour();
    setZone(category);
  }, [category, stopTour]);
  const handleCameraInput = useCallback(() => {
    if (tourActive.current) stopTour();
  }, [stopTour]);
  const toggleTour = () => {
    const next = !tourActive.current;
    tourActive.current = next;
    setTour(next);
  };
  useEffect(() => {
    if (!tour || reduced) return;
    const interval = window.setInterval(() => {
      setZone((current) => {
        const index = ZONES.findIndex((item) => item.id === current);
        return ZONES[(index + 1) % ZONES.length].id;
      });
    }, 8000);
    return () => window.clearInterval(interval);
  }, [tour, reduced]);
  const retryScene = () => {
    rendererRef.current = null;
    setSceneFailed(false);
    setReady(false);
    setSceneAttempt((attempt) => attempt + 1);
  };
  const btn = (active: boolean) => `inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d6aa6c] ${active ? 'bg-[#203b5e] text-[#f8f4eb]' : 'bg-[#f8f4eb]/90 text-[#203b5e] hover:bg-white'}`;

  return <section dir="rtl" aria-label="معرض ثلاثي الأبعاد لغرفة سكنى" data-testid="showroom" data-zone={zone} data-tour-active={tour && !reduced} className={`relative isolate overflow-hidden rounded-[1.6rem] border border-[#ded4c3] bg-[#efe7da] ${className}`} style={{ minHeight: 420 }}>
    <div className="absolute inset-0">
       {!gl ? <Fallback message="متصفحك لا يدعم العرض ثلاثي الأبعاد. هذه صورة مرجعية للقطعة." /> :
        sceneFailed ? <SceneFallback onRetry={retryScene} /> :
        <SceneBoundary key={sceneAttempt} onError={() => setSceneFailed(true)} fallback={null}>
          <Canvas fallback={<span>معاينة سرير سكنى</span>} shadows dpr={dpr} camera={{ position: [2.55, 1.68, 3.15], fov: 52, near: 0.05, far: 30 }}
            gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05, outputColorSpace: THREE.SRGBColorSpace, powerPreference: 'high-performance' }}
            onCreated={({ gl: r }) => { rendererRef.current = r; r.shadowMap.type = THREE.PCFShadowMap; setReady(true); }}
            frameloop={reduced ? 'demand' : 'always'}>
              <color attach="background" args={[night ? '#27242a' : '#efe7da']} />
            <PerformanceMonitor onDecline={() => setDpr([0.75, 1])} onIncline={() => setDpr([1, 1.6])} />
            <AdaptiveDpr pixelated={false} />
            <Suspense fallback={null}>
              <Scene zone={zone} finish={finish} night={night} guides={guides} open={open} reduced={reduced} dims={dims} onUserAction={handleCameraInput} />
            </Suspense>
          </Canvas>
        </SceneBoundary>}
      {gl && !ready && !sceneFailed && <LoadingVeil />}
    </div>

    {/* Zones */}
    <nav aria-label="مناطق المعرض" className="pointer-events-auto absolute inset-x-3 top-3 flex gap-1.5 overflow-x-auto pb-1">
      {ZONES.map((z) => <button key={z.id} type="button" onClick={() => { stopTour(); setZone(z.id); }} aria-pressed={zone === z.id} className={btn(zone === z.id)} data-testid={`button-zone-${z.id}`}>{z.label}</button>)}
    </nav>

    {/* Toggles */}
    <div className="absolute left-3 top-14 flex flex-col gap-1.5">
      <button type="button" onClick={() => setNight((n) => !n)} aria-pressed={night} className={btn(night)} data-testid="button-toggle-night">{night ? <Moon size={14} /> : <Sun size={14} />}{night ? 'مساء دافئ' : 'نهار'}</button>
      <button type="button" onClick={() => setGuides((v) => !v)} aria-pressed={guides} className={btn(guides)} data-testid="button-toggle-guides"><Ruler size={14} />القياسات</button>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-pressed={open} className={btn(open)} data-testid="button-toggle-doors"><DoorOpen size={14} />{open ? 'إغلاق الأبواب' : 'فتح الأبواب والأدراج'}</button>
      <button type="button" onClick={toggleTour} aria-pressed={tour} aria-label={tour ? 'إيقاف الجولة التلقائية' : 'بدء الجولة التلقائية'} disabled={reduced} className={`${btn(tour)} disabled:cursor-not-allowed disabled:opacity-60`} data-testid="button-toggle-tour">
        {tour ? <Pause size={14} /> : <Play size={14} />}{tour ? 'إيقاف الجولة' : 'جولة تلقائية'}
      </button>
    </div>

    {/* Swatches */}
    <fieldset className="absolute inset-x-3 bottom-3 rounded-2xl bg-[#f8f4eb]/92 p-2.5 shadow-sm backdrop-blur">
      <legend className="sr-only">لون التشطيب</legend>
      <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-[#5e594f]"><span>التشطيب</span><b className="text-[#203b5e]" aria-live="polite" data-testid="text-finish-name">{finish.nameAr}</b></div>
      <div className="flex gap-1.5 overflow-x-auto pb-0.5">
        {FINISHES.map((f) => <button key={f.id} type="button" onClick={() => pick(f)} aria-pressed={finish.hex === f.hex} aria-label={f.nameAr} title={f.nameAr} data-testid={`button-swatch-${f.id}`}
          className={`h-8 w-8 shrink-0 rounded-full border-2 transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d6aa6c] ${finish.hex === f.hex ? 'scale-110 border-[#203b5e]' : 'border-white/80'}`}
          style={{ background: f.grain === 'stripe' ? `repeating-linear-gradient(90deg, ${f.hex} 0 3px, #4a4846 3px 5px)` : f.grain === 'wood' ? `repeating-linear-gradient(8deg, ${f.hex} 0 4px, color-mix(in srgb, ${f.hex} 82%, #000) 4px 5px)` : f.hex }} />)}
      </div>
    </fieldset>
    <p className="sr-only">العرض تقريبي، والقياسات النهائية تؤكدها الورشة.</p>
  </section>;
}
