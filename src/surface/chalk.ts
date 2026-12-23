// The blackboard look: palette, chalk grain, and the two shaders everything on
// the stage is drawn with. Nothing is physically lit. Sheets are painted slate,
// pieces are chalk drawings: white ones filled in, black ones left as slate with
// a chalk outline. Copies appear and vanish by dissolving through the grain
// (alpha test), so the tiling never needs transparency sorting.

import * as THREE from 'three';
import { CHALK } from './polygon';

export { CHALK };

const G = 256;

// Tileable grain: x = fine speckle, y = side-of-the-stick strokes.
function grainValues(): [Float32Array, Float32Array] {
  let s = 1234567;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const white = Float32Array.from({ length: G * G }, rnd);
  const at = (a: Float32Array, x: number, y: number) => a[((y + G) % G) * G + ((x + G) % G)];
  const speck = new Float32Array(G * G);
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const near = (at(white, x, y) * 2 + at(white, x + 1, y) + at(white, x, y + 1) + at(white, x - 1, y) + at(white, x, y - 1)) / 6;
    speck[y * G + x] = Math.min(1, Math.max(0, (near - 0.5) * 1.9 + 0.5));
  }
  const line = Float32Array.from({ length: G }, rnd);
  const strokes = new Float32Array(G * G);
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const d = (x + y) % G;
    const l = (line[d] + line[(d + 1) % G] + line[(d + 2) % G]) / 3;
    strokes[y * G + x] = Math.min(1, Math.max(0, 0.62 + (l - 0.5) * 1.1 + (speck[y * G + x] - 0.5) * 0.85));
  }
  return [speck, strokes];
}

let values: [Float32Array, Float32Array] | null = null;
let strokeCanvas: HTMLCanvasElement | null = null;

export function grainTexture(): THREE.DataTexture {
  values ??= grainValues();
  const data = new Uint8Array(G * G * 4);
  for (let i = 0; i < G * G; i++) {
    data[i * 4] = values[0][i] * 255; data[i * 4 + 1] = values[1][i] * 255; data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, G, G);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// Alpha-only chalk strokes as a canvas, for 2D painting with ctx patterns.
function strokes(): HTMLCanvasElement {
  if (strokeCanvas) return strokeCanvas;
  values ??= grainValues();
  const c = document.createElement('canvas');
  c.width = c.height = G;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(G, G);
  for (let i = 0; i < G * G; i++) {
    img.data[i * 4] = 241; img.data[i * 4 + 1] = 236; img.data[i * 4 + 2] = 221;
    img.data[i * 4 + 3] = values[1][i] * 255;
  }
  ctx.putImageData(img, 0, 0);
  strokeCanvas = c;
  return c;
}

export function chalkFill(ctx: CanvasRenderingContext2D, alpha: number, path: () => void): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = ctx.createPattern(strokes(), 'repeat')!;
  path();
  ctx.restore();
}

// ---- shaders ----
const FADE = /* glsl */`
  uniform vec3 uFadeC; uniform vec2 uFade;
  float fadeAt(vec3 p) { return 1.0 - smoothstep(uFade.x, uFade.y, distance(p, uFadeC)); }
`;

export function sheetMaterial(map: THREE.Texture, over: THREE.Texture, grain: THREE.Texture, copies: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: copies,
    defines: copies ? { COPIES: 1 } : {},
    uniforms: {
      map: { value: map }, over: { value: over }, grain: { value: grain },
      uFront: { value: 0 }, uDim: { value: 0 }, uFadeC: { value: new THREE.Vector3() }, uFade: { value: new THREE.Vector2(90, 100) },
      uChalk: { value: new THREE.Color().setStyle(CHALK.white, THREE.LinearSRGBColorSpace) },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vN; varying vec3 vP; varying vec3 vV;
      #ifdef COPIES
        attribute vec2 aTile; varying vec2 vTile;
      #endif
      void main() {
        vUv = uv; vP = position;
        #ifdef COPIES
          vTile = aTile;
        #endif
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D map, over, grain; uniform float uFront, uDim; uniform vec3 uChalk;
      varying vec2 vUv; varying vec3 vN; varying vec3 vP; varying vec3 vV;
      #ifdef COPIES
        varying vec2 vTile;
      #endif
      ${FADE}
      void main() {
        vec2 g = texture2D(grain, vUv * 5.0).rg;
        float a = fadeAt(vP);
        #ifdef COPIES
          float solid = vTile.x * (1.0 - smoothstep(uFront - 0.8, uFront, vTile.y));
          if (solid < 0.995 && solid <= g.r * 0.98 + 0.01) discard;
        #endif
        if (a < 0.004) discard;
        vec3 n = normalize(vN);
        vec3 v = normalize(-vV);
        bool back = !gl_FrontFacing;
        if (dot(n, v) < 0.0) n = -n;
        vec3 c = texture2D(map, vUv).rgb;
        vec4 o = texture2D(over, vUv);
        c = mix(c, o.rgb / max(o.a, 0.001), o.a * (0.75 + 0.25 * g.r));
        if (back) c = c * vec3(0.60, 0.80, 0.98) + vec3(0.0, 0.015, 0.035);
        float key = dot(n, normalize(vec3(-0.35, 0.75, 0.6)));
        c *= mix(0.42, 1.12, smoothstep(-0.35, 0.95, key));
        float rim = pow(1.0 - abs(dot(n, v)), 4.0);
        c = mix(c, uChalk, clamp(rim * 1.1, 0.0, 0.75) * (0.55 + 0.45 * g.g));
        c = mix(c, vec3(0.110, 0.145, 0.137), uDim);
        gl_FragColor = vec4(c, a);
      }`,
  });
}

export type Ink = 'white' | 'black' | 'green' | 'red';
const INK: Record<Ink, { fill: string; shade: string; line: string }> = {
  white: { fill: '#f6f1e4', shade: '#8c968e', line: '#161d1b' },
  black: { fill: '#3a4844', shade: '#161d1b', line: '#e9e4d5' },
  green: { fill: '#b9e2ab', shade: '#5d8a62', line: '#141c17' },
  red: { fill: '#ff9b7c', shade: '#b04f3c', line: '#141c17' },
};

export function pieceMaterial(ink: Ink, grain: THREE.Texture): THREE.ShaderMaterial {
  const col = (s: string) => ({ value: new THREE.Color().setStyle(s, THREE.LinearSRGBColorSpace) });
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      grain: { value: grain }, uFill: col(INK[ink].fill), uShade: col(INK[ink].shade), uLine: col(INK[ink].line),
      uFadeC: { value: new THREE.Vector3() }, uFade: { value: new THREE.Vector2(90, 100) },
    },
    vertexShader: /* glsl */`
      varying vec3 vN; varying vec3 vP; varying vec3 vO; varying vec3 vV;
      void main() {
        vO = position;
        vec4 p = instanceMatrix * vec4(position, 1.0);
        vP = p.xyz;
        vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        vec4 mv = modelViewMatrix * p;
        vV = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D grain; uniform vec3 uFill, uShade, uLine;
      varying vec3 vN; varying vec3 vP; varying vec3 vO; varying vec3 vV;
      ${FADE}
      void main() {
        float a = fadeAt(vP);
        if (a < 0.004) discard;
        vec3 n = normalize(vN), v = normalize(-vV);
        float key = dot(n, normalize(vec3(-0.45, 0.65, 0.62)));
        vec2 g = texture2D(grain, vec2(atan(vO.z, vO.x) * 0.32, vO.y) * 1.3).rg;
        // two tones with a hatched band between them
        float lit = smoothstep(0.05, 0.55, key + (g.g - 0.6) * 0.75);
        vec3 c = mix(uShade, uFill, lit) * (0.88 + 0.18 * g.r);
        c = mix(c, uLine, ${ink === 'black' ? '0.8 * pow(1.0 - abs(dot(n, v)), 3.0)' : '0.0'});
        gl_FragColor = vec4(c, a);
      }`,
  });
}

// Inverted hull: the same instances pushed out along the normal, back faces only.
export function outlineMaterial(ink: Ink): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true,
    uniforms: {
      uLine: { value: new THREE.Color().setStyle(INK[ink].line, THREE.LinearSRGBColorSpace) },
      uWidth: { value: ink === 'black' ? 0.03 : 0.022 },
      uFadeC: { value: new THREE.Vector3() }, uFade: { value: new THREE.Vector2(90, 100) },
    },
    vertexShader: /* glsl */`
      uniform float uWidth; attribute vec3 aSmooth; varying vec3 vP;
      void main() {
        // near the eye the line stays a line instead of swelling with the piece
        float scale = length(instanceMatrix[1].xyz) * length(modelViewMatrix[1].xyz);
        float depth = -(modelViewMatrix * instanceMatrix * vec4(position, 1.0)).z;
        float w = min(uWidth, 0.0048 * max(depth, 0.0) / max(scale, 1e-5));
        vec4 p = instanceMatrix * vec4(position + aSmooth * w, 1.0);
        vP = p.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uLine; varying vec3 vP;
      ${FADE}
      void main() {
        float a = fadeAt(vP);
        if (a < 0.004) discard;
        gl_FragColor = vec4(uLine, a);
      }`,
  });
}

export function lineMaterial(color: string): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ transparent: true });
  m.color.setStyle(color, THREE.LinearSRGBColorSpace);
  return m;
}
