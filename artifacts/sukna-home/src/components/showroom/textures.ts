import * as THREE from 'three';

function canvas(size: number): [HTMLCanvasElement | null, CanvasRenderingContext2D | null] {
  if (typeof document === 'undefined') return [null, null];
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')] as const;
}

/** A neutral 1×1 texture keeps the room renderable when 2D canvas is unavailable. */
function fallbackTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    new Uint8Array([238, 230, 216, 255]),
    1,
    1,
    THREE.RGBAFormat,
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function toTex(c: HTMLCanvasElement, repeat = 1, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Greyscale grain map multiplied with material color -> keeps live swatch tint. */
export function grainTexture(kind: 'wood' | 'flat' | 'stripe', size = 512) {
  const [c, g] = canvas(size);
  if (!c || !g) return fallbackTexture();
  const r = seeded(kind === 'wood' ? 7 : kind === 'stripe' ? 13 : 3);
  g.fillStyle = '#f2f2f2';
  g.fillRect(0, 0, size, size);
  if (kind === 'wood') {
    // Fine, gently varied bands read as wood grain without adding a larger map.
    for (let i = 0; i < 190; i++) {
      const y = r() * size;
      const phase = r() * Math.PI * 2;
      const wave = 2 + r() * 5;
      g.strokeStyle = `rgba(${i % 4 === 0 ? '255,245,228' : '54,35,22'},${0.025 + r() * 0.075})`;
      g.lineWidth = 0.45 + r() * (i % 9 === 0 ? 2.2 : 1.2);
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= size; x += 16) {
        const drift = Math.sin(x / (48 + (i % 5) * 18) + phase) * wave;
        g.lineTo(x, y + drift + Math.sin(x / 15 + phase) * 0.7);
      }
      g.stroke();
    }
    // Sparse, subtle knots make large panels less mechanically uniform.
    for (let i = 0; i < 5; i++) {
      const x = 35 + r() * (size - 70), y = 35 + r() * (size - 70);
      g.save();
      g.translate(x, y);
      g.rotate((r() - 0.5) * 0.4);
      g.strokeStyle = 'rgba(58,38,24,0.11)';
      g.lineWidth = 1;
      for (let ring = 0; ring < 3; ring++) {
        g.beginPath();
        g.ellipse(0, 0, 3 + ring * 2.5, 7 + ring * 4, 0, 0, Math.PI * 2);
        g.stroke();
      }
      g.restore();
    }
  } else if (kind === 'stripe') {
    for (let x = 0; x < size; x += 6) {
      g.fillStyle = `rgba(30,30,30,${0.08 + r() * 0.22})`;
      g.fillRect(x, 0, 2 + r() * 2, size);
    }
  } else {
    const img = g.getImageData(0, 0, size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = 238 + r() * 14;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = n;
    }
    g.putImageData(img, 0, 0);
  }
  return toTex(c, 1);
}

export function parquetTexture(size = 1024) {
  const [c, g] = canvas(size);
  if (!c || !g) return fallbackTexture();
  const r = seeded(21);
  const plankW = size / 8, plankL = size / 2;
  for (let col = 0; col < 8; col++) {
    const offset = (col % 2) * plankL * 0.5;
    for (let row = -1; row < 3; row++) {
      const y = row * plankL + offset;
      const tone = 150 + r() * 40;
      g.fillStyle = `rgb(${tone + 30},${tone - 5},${tone - 50})`;
      g.fillRect(col * plankW, y, plankW, plankL);
      for (let k = 0; k < 14; k++) {
        g.strokeStyle = `rgba(90,55,25,${0.05 + r() * 0.1})`;
        g.lineWidth = 1 + r() * 2;
        const x = col * plankW + r() * plankW;
        g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + 4, y + plankL / 3, x - 4, y + (2 * plankL) / 3, x, y + plankL); g.stroke();
      }
      g.strokeStyle = 'rgba(60,35,15,.32)'; g.lineWidth = 1.5;
      g.strokeRect(col * plankW, y, plankW, plankL);
    }
  }
  return toTex(c, 3);
}

export function linenTexture(base = '#efe8dc', size = 256) {
  const [c, g] = canvas(size);
  if (!c || !g) return fallbackTexture();
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  const r = seeded(5);
  for (let i = 0; i < size; i += 2) {
    g.fillStyle = `rgba(120,100,80,${0.03 + r() * 0.05})`; g.fillRect(i, 0, 1, size);
    g.fillStyle = `rgba(255,255,255,${0.04 + r() * 0.05})`; g.fillRect(0, i, size, 1);
  }
  return toTex(c, 4);
}

export function plasterTexture(base = '#efe6d8', size = 512) {
  const [c, g] = canvas(size);
  if (!c || !g) return fallbackTexture();
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  const r = seeded(9);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '120,100,80'},${r() * 0.05})`;
    g.beginPath(); g.arc(r() * size, r() * size, 2 + r() * 14, 0, Math.PI * 2); g.fill();
  }
  return toTex(c, 2);
}

export function rugTexture(size = 512) {
  const [c, g] = canvas(size);
  if (!c || !g) return fallbackTexture();
  g.fillStyle = '#d9c9ae'; g.fillRect(0, 0, size, size);
  g.strokeStyle = '#203b5e'; g.lineWidth = 10; g.strokeRect(24, 24, size - 48, size - 48);
  g.strokeStyle = '#b5824a'; g.lineWidth = 4; g.strokeRect(48, 48, size - 96, size - 96);
  g.fillStyle = 'rgba(32,59,94,.75)';
  for (let x = 90; x < size - 80; x += 56) for (let y = 90; y < size - 80; y += 56) {
    g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillRect(-7, -7, 14, 14); g.restore();
  }
  return toTex(c, 1);
}

export function artTexture(size = 512) {
  const [c, g] = canvas(size);
  if (!c || !g) return fallbackTexture();
  g.fillStyle = '#efe4d0'; g.fillRect(0, 0, size, size);
  g.fillStyle = '#d6aa6c'; g.beginPath(); g.arc(size * 0.62, size * 0.36, size * 0.16, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#203b5e'; g.beginPath(); g.moveTo(0, size * 0.78); g.quadraticCurveTo(size * 0.4, size * 0.45, size, size * 0.7); g.lineTo(size, size); g.lineTo(0, size); g.fill();
  g.fillStyle = '#8e6a45'; g.beginPath(); g.moveTo(0, size * 0.9); g.quadraticCurveTo(size * 0.6, size * 0.68, size, size * 0.88); g.lineTo(size, size); g.lineTo(0, size); g.fill();
  return toTex(c, 1);
}

export function skyTexture(night: boolean, size = 256) {
  const [c, g] = canvas(size);
  if (!c || !g) return fallbackTexture();
  const grad = g.createLinearGradient(0, 0, 0, size);
  if (night) { grad.addColorStop(0, '#0f1a2e'); grad.addColorStop(1, '#3b3550'); }
  else { grad.addColorStop(0, '#bcd6ea'); grad.addColorStop(0.7, '#f4e6cc'); grad.addColorStop(1, '#e3cfa8'); }
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  return toTex(c, 1);
}
