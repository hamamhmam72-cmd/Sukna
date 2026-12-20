import { useEffect, useRef, useState } from "react";

type SnowLayer = "background" | "middle" | "foreground";
type Snowflake = {
  x: number;
  y: number;
  radius: number;
  speed: number;
  opacity: number;
  phase: number;
  sway: number;
  frequency: number;
  blur: number;
  layer: SnowLayer;
};

const LAYERS: Array<{
  name: SnowLayer;
  desktopCount: number;
  mobileCount: number;
  minRadius: number;
  maxRadius: number;
  minSpeed: number;
  maxSpeed: number;
  minOpacity: number;
  maxOpacity: number;
  sway: number;
  minBlur: number;
  maxBlur: number;
}> = [
  {
    name: "background",
    desktopCount: 48,
    mobileCount: 18,
    minRadius: 0.7,
    maxRadius: 1.5,
    minSpeed: 0.16,
    maxSpeed: 0.42,
    minOpacity: 0.2,
    maxOpacity: 0.4,
    sway: 3,
    minBlur: 0,
    maxBlur: 0,
  },
  {
    name: "middle",
    desktopCount: 28,
    mobileCount: 10,
    minRadius: 1.4,
    maxRadius: 2.8,
    minSpeed: 0.48,
    maxSpeed: 1.05,
    minOpacity: 0.35,
    maxOpacity: 0.62,
    sway: 18,
    minBlur: 0,
    maxBlur: 0.35,
  },
  {
    name: "foreground",
    desktopCount: 11,
    mobileCount: 4,
    minRadius: 2.5,
    maxRadius: 4.6,
    minSpeed: 1.2,
    maxSpeed: 2.15,
    minOpacity: 0.36,
    maxOpacity: 0.68,
    sway: 11,
    minBlur: 3,
    maxBlur: 6,
  },
];

const randomBetween = (min: number, max: number) => min + Math.random() * (max - min);

function makeSnowflakes(width: number, height: number, mobile: boolean): Snowflake[] {
  return LAYERS.flatMap((layer) => {
    const count = mobile ? layer.mobileCount : layer.desktopCount;
    return Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      radius: randomBetween(layer.minRadius, layer.maxRadius),
      speed: randomBetween(layer.minSpeed, layer.maxSpeed),
      opacity: randomBetween(layer.minOpacity, layer.maxOpacity),
      phase: randomBetween(0, Math.PI * 2),
      sway: randomBetween(layer.sway * 0.45, layer.sway),
      frequency: randomBetween(0.0008, 0.0022),
      blur: randomBetween(layer.minBlur, layer.maxBlur),
      layer: layer.name,
    }));
  });
}

export function WinterSnowfall({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [motionEnabled, setMotionEnabled] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", { alpha: true });
    if (!active || !canvas || !context) {
      setMotionEnabled(false);
      return;
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mobileViewport = window.matchMedia("(max-width: 640px)");
    let flakes: Snowflake[] = [];
    let frameId = 0;
    let lastDraw = 0;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      flakes = makeSnowflakes(width, height, mobileViewport.matches);
      canvas.dataset.particleCount = String(flakes.length);
    };

    const clear = () => {
      context.clearRect(0, 0, width, height);
      canvas.dataset.particleCount = "0";
    };

    const draw = (time: number) => {
      frameId = window.requestAnimationFrame(draw);
      if (time - lastDraw < 32) return;
      const delta = lastDraw ? Math.min(2.5, (time - lastDraw) / 16.67) : 1;
      lastDraw = time;
      context.clearRect(0, 0, width, height);

      const seconds = time * 0.001;
      for (const flake of flakes) {
        const drift = Math.sin(seconds * (flake.frequency * 1000) + flake.phase) * flake.sway;
        flake.y += flake.speed * delta;
        flake.x += Math.cos(seconds * 0.35 + flake.phase) * 0.12 * delta;
        if (flake.y - flake.radius > height) {
          flake.y = -flake.radius;
          flake.x = Math.random() * width;
        }
        if (flake.x < -32) flake.x = width + 20;
        if (flake.x > width + 32) flake.x = -20;

        context.beginPath();
        context.globalAlpha = flake.opacity;
        context.fillStyle = "#ffffff";
        context.shadowColor = "rgba(255,255,255,.95)";
        context.shadowBlur = flake.blur;
        context.arc(flake.x + drift, flake.y, flake.radius, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
      context.shadowBlur = 0;
    };

    const syncMotion = () => {
      const shouldAnimate = !reducedMotion.matches && !document.hidden;
      setMotionEnabled(shouldAnimate);
      if (!shouldAnimate) {
        window.cancelAnimationFrame(frameId);
        frameId = 0;
        lastDraw = 0;
        clear();
        return;
      }
      if (!frameId) frameId = window.requestAnimationFrame(draw);
    };

    resize();
    syncMotion();
    window.addEventListener("resize", resize, { passive: true });
    document.addEventListener("visibilitychange", syncMotion);
    reducedMotion.addEventListener("change", syncMotion);
    mobileViewport.addEventListener("change", resize);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", syncMotion);
      reducedMotion.removeEventListener("change", syncMotion);
      mobileViewport.removeEventListener("change", resize);
      context.clearRect(0, 0, width, height);
      setMotionEnabled(false);
    };
  }, [active]);

  if (!active) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="winter-snowfall"
      data-motion-enabled={motionEnabled ? "true" : "false"}
      data-particle-count="0"
      className="winter-snowfall-canvas"
    />
  );
}
