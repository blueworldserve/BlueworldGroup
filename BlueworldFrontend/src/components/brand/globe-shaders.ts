import * as THREE from "three";

/**
 * Shared uniforms for the Earth and the border lines. One country at a time
 * can be "pulled out": `tMask` (where it is), `tOv` (state outlines + tint)
 * and `uBox` (the lon/lat box those two canvases cover) describe it, and
 * `uRise` (0..1) animates it lifting off the sphere.
 */
export interface GlobeUniforms {
  [uniform: string]: THREE.IUniform;
  tEarth: THREE.IUniform<THREE.Texture | null>;
  tAux: THREE.IUniform<THREE.Texture | null>;
  tMask: THREE.IUniform<THREE.Texture>;
  tOv: THREE.IUniform<THREE.Texture>;
  tHeat: THREE.IUniform<THREE.Texture>;
  uHeat: THREE.IUniform<number>;
  uBox: THREE.IUniform<THREE.Vector4>;
  uRise: THREE.IUniform<number>;
  uHas: THREE.IUniform<number>;
  uRelief: THREE.IUniform<number>;
  uR: THREE.IUniform<number>;
}

function blank() {
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}

export function createGlobeUniforms(radius: number): GlobeUniforms {
  return {
    tEarth: { value: null },
    tAux: { value: null },
    tMask: { value: blank() },
    tOv: { value: blank() },
    tHeat: { value: blank() },
    uHeat: { value: 0 },
    uBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    uRise: { value: 0 },
    uHas: { value: 0 },
    uRelief: { value: 1 },
    uR: { value: radius },
  };
}

const COMMON = /* glsl */ `
uniform sampler2D tAux, tMask, tOv;
uniform vec4 uBox;
uniform float uRise, uHas, uRelief, uR;
vec2 boxUV(float lon, float lat){
  float dl = mod(lon - uBox.x + 540.0, 360.0) - 180.0;
  return vec2(dl / uBox.z + 0.5, (lat - uBox.y) / uBox.w);
}
float maskAt(float lon, float lat){
  vec2 b = boxUV(lon, lat);
  if (b.x < 0.0 || b.x > 1.0 || b.y < 0.0 || b.y > 1.0) return 0.0;
  return texture2D(tMask, b).r;
}
float heightAt(float lon, float lat){
  if (uRise < 0.001) return 0.0;
  float d = 0.35;
  float m = (maskAt(lon, lat) * 2.0 + maskAt(lon + d, lat) + maskAt(lon - d, lat) + maskAt(lon, lat + d) + maskAt(lon, lat - d)) / 6.0;
  if (m <= 0.0) return 0.0;
  float el = texture2D(tAux, vec2((lon + 180.0) / 360.0, (lat + 90.0) / 180.0)).r;
  return uRise * m * (0.008 + el * 0.022 * uRelief);
}`;

const VPOS = /* glsl */ `
  vec3 p = normalize(position);
  float lat = degrees(asin(clamp(p.y, -1.0, 1.0)));
  float lon = degrees(atan(-p.z, p.x));
  float h = heightAt(lon, lat);
`;

export const earthVertex =
  COMMON +
  /* glsl */ `
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  vUv = uv;
  ${VPOS}
  vec3 pos = p * uR * (1.0 + h);
  vN = normalize(normalMatrix * p);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

export const earthFragment =
  COMMON +
  /* glsl */ `
uniform sampler2D tEarth, tHeat;
uniform float uHeat;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  vec3 c = texture2D(tEarth, vUv).rgb;
  float lon = vUv.x * 360.0 - 180.0;
  float lat = vUv.y * 180.0 - 90.0;
  if (uHeat > 0.001) {
    vec4 hm = texture2D(tHeat, vUv);
    c = mix(c, hm.rgb, hm.a * uHeat * 0.9);
    c += hm.rgb * hm.a * uHeat * 0.22;
  }
  if (uRise > 0.001) {
    float m = maskAt(lon, lat) * uHas;
    float e = 1.0 / 1024.0;
    float hL = texture2D(tAux, vUv - vec2(e, 0.0)).r;
    float hR = texture2D(tAux, vUv + vec2(e, 0.0)).r;
    float hD = texture2D(tAux, vUv - vec2(0.0, e)).r;
    float hU = texture2D(tAux, vUv + vec2(0.0, e)).r;
    float sh = 1.0 + clamp(((hL - hR) + (hU - hD)) * 8.0 * uRelief, -0.6, 0.6);
    c = mix(c, c * sh * 1.1, m * uRise);
    c *= mix(1.0, 0.6, uRise * (1.0 - m) * uHas);
    vec2 b = boxUV(lon, lat);
    if (b.x >= 0.0 && b.x <= 1.0 && b.y >= 0.0 && b.y <= 1.0) {
      vec4 o = texture2D(tOv, b);
      c = mix(c, o.rgb, o.a * uRise);
    }
  }
  vec3 N = normalize(vN);
  vec3 L = normalize((viewMatrix * vec4(3.0, 2.0, 4.0, 0.0)).xyz);
  c *= 0.42 + 0.62 * max(dot(N, L), 0.0);
  gl_FragColor = vec4(c, 1.0);
}`;

export const lineVertex =
  COMMON +
  /* glsl */ `
void main(){
  ${VPOS}
  vec3 pos = p * uR * (1.0024 + h);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}`;

export const lineFragment = /* glsl */ `
void main(){ gl_FragColor = vec4(0.86, 0.92, 1.0, 0.42); }`;
