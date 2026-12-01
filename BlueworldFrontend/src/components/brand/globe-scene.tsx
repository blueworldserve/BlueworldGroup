/**
 * WebGL brand globe (react-three-fiber). Client-only — loaded lazily by
 * <BrandGlobe /> so it never runs during SSR.
 *
 * Same props as before, so <BrandGlobe /> keeps working:
 *   markers / focus / selected / onSelect / interactive
 * plus two optional ones:
 *   active   – set false to pause rendering while the globe is off-screen
 *   terrain  – true (default) = a selected country lifts off the globe with
 *              real terrain relief; false = flat highlight only
 *
 * Look and weight:
 *  - By default the globe is the light classic one: a small lit sphere with
 *    one texture (about 170 KB) and nothing else to download.
 *  - Country outlines, terrain lift and the heat map data (~0.5 MB) are only
 *    fetched when someone clicks a country or turns a heat button on.
 *  - Heat map on the classic globe is a thin glow shell drawn from a small
 *    1024x512 canvas, so it costs almost nothing.
 *
 * Explore behaviour:
 *  - Click any country: the camera glides in, the country lifts off the
 *    surface, everything else dims, and (for countries that have a states
 *    file) its states/provinces are outlined and named. Click a state to
 *    highlight it; click the same country again, or the sea, to put it back.
 *  - Marker countries (your CMS "countryShowcases") still go through
 *    `onSelect`, so the photo panel keeps working exactly as before.
 *
 * Data is fetched on demand from /public/globe (see
 * scripts/build-globe-assets.mjs): ~0.4 MB for the globe itself, and only a
 * few KB per country's states, fetched when that country is first opened.
 */
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { Billboard, Html, Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { createGlobeUniforms, earthFragment, earthVertex, lineFragment, lineVertex } from "./globe-shaders";
import {
  GLOBE_BASE,
  buildSelection,
  framingDistance,
  loadStates,
  loadWorld,
  paintOverlay,
  pickCountry,
  pickState,
  resolveCountryName,
} from "./globe-geo";
import type { Selection, StateData, StateShape, WorldData } from "./globe-geo";
import { paintHeat, summarizeCountry } from "./globe-reach";
import type { CountrySummary, HeatMetric, ReachLocation } from "./globe-reach";

export interface GlobeMarker {
  name: string;
  lat: number;
  lng: number;
  note?: string;
}

export interface GlobeFocus {
  lat: number;
  lng: number;
}

const GLOBE_RADIUS = 1.35;
const ACCENT = "#f5a623";
const D2R = Math.PI / 180;
const CLASSIC_URL = `${GLOBE_BASE}/classic.webp`;
const AUX_URL = `${GLOBE_BASE}/aux-1k.webp`;
const REST_Z = 4.6;
/** Sphere mesh density. The terrain lift is computed per vertex, so this
 *  trades smoothness of the lifted edge against GPU work. */
const SEGMENTS: [number, number] = [320, 160];
/** Width of the heat canvas (height is half). Smaller = lighter. */
const HEAT_W = 1024;

/** Resting spin speed once the entrance settles — rad/s. */
const REST_SPIN_SPEED = 0.5;
/** Angular velocity the globe starts at on mount, decaying to REST_SPIN_SPEED. */
const INTRO_SPIN_SPEED = 5.5;
const SPIN_DECAY = 1.8;
const FOCUS_DAMPING = 4;

function latLngToVec3(lat: number, lng: number, radius: number) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lng + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

/** The light classic Earth: one texture, normal lighting. This is what people see by default. */
function ClassicEarth({
  radius,
  meshRef,
  onClick,
}: {
  radius: number;
  meshRef: React.RefObject<THREE.Mesh | null>;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
}) {
  const texture = useLoader(THREE.TextureLoader, CLASSIC_URL);
  const gl = useThree((s) => s.gl);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
  return (
    <mesh ref={meshRef} onClick={onClick}>
      <sphereGeometry args={[radius, 64, 64]} />
      <meshStandardMaterial map={texture} roughness={0.9} metalness={0} />
    </mesh>
  );
}

/** The explore Earth (terrain lift, state outlines). Only mounted once a country is opened. */
function DeepEarth({
  u,
  material,
  radius,
  meshRef,
  onClick,
}: {
  u: ReturnType<typeof createGlobeUniforms>;
  material: THREE.ShaderMaterial;
  radius: number;
  meshRef: React.RefObject<THREE.Mesh | null>;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
}) {
  const loaded = useLoader(THREE.TextureLoader, [CLASSIC_URL, AUX_URL]);
  const base = loaded[0]!;
  const aux = loaded[1]!;
  const gl = useThree((s) => s.gl);
  // The shader reads raw colours, so it gets its own copy of the classic texture without colour conversion.
  const earth = useMemo(() => {
    const t = base.clone();
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    t.needsUpdate = true;
    return t;
  }, [base, gl]);
  useEffect(() => () => earth.dispose(), [earth]);
  u.tEarth.value = earth;
  u.tAux.value = aux;
  return (
    <mesh ref={meshRef} onClick={onClick}>
      <sphereGeometry args={[radius, SEGMENTS[0], SEGMENTS[1]]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
}

/** Faint lat/lng grid on the classic globe. */
function LatLngGrid({ radius }: { radius: number }) {
  const geometry = useMemo(() => new THREE.EdgesGeometry(new THREE.SphereGeometry(radius * 1.001, 20, 14)), [radius]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color="#8fb8ff" transparent opacity={0.12} />
    </lineSegments>
  );
}

function BorderLines({ positions, material }: { positions: Float32Array; material: THREE.Material }) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return g;
  }, [positions]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <lineSegments geometry={geometry} material={material} frustumCulled={false} />;
}

/** Soft blue-white rim glow — a slightly larger backside-only sphere. */
function AtmosphereGlow({ radius }: { radius: number }) {
  return (
    <mesh>
      <sphereGeometry args={[radius * 1.045, 48, 48]} />
      <meshBasicMaterial color="#7ec8ff" transparent opacity={0.14} side={THREE.BackSide} />
    </mesh>
  );
}

function Marker({
  marker,
  radius,
  index,
  selected,
  crowded,
  quiet,
  onSelect,
}: {
  marker: GlobeMarker;
  radius: number;
  index: number;
  selected: boolean;
  crowded: boolean;
  /** Hide the name pill (used while this country's states are being shown). */
  quiet: boolean;
  onSelect?: ((name: string) => void) | undefined;
}) {
  const dotRef = useRef<THREE.Group>(null);
  const canvasEl = useThree((s) => s.gl.domElement);
  const [hovered, setHovered] = useState(false);
  const pulseRef = useRef<THREE.Mesh>(null);
  const lineRef = useRef<{ material: THREE.Material & { opacity: number } } | null>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const revealStart = useRef<number | null>(null);

  // Surface dot + a short radial "spoke" out to a floating tip, where the label lives.
  const { dotPos, tipPos } = useMemo(() => {
    const surface = latLngToVec3(marker.lat, marker.lng, radius * 1.01);
    const dir = surface.clone().normalize();
    const tip = surface.clone().add(dir.multiplyScalar(radius * 0.3));
    return { dotPos: surface, tipPos: tip };
  }, [marker.lat, marker.lng, radius]);

  useFrame(({ clock, camera }) => {
    // Keep the pin the same on-screen size when the camera dollies in close.
    if (dotRef.current) {
      const k = THREE.MathUtils.clamp((camera.position.length() - radius) / (REST_Z - radius), 0.16, 1);
      dotRef.current.scale.setScalar(k);
    }
    if (pulseRef.current) {
      const t = (clock.getElapsedTime() * 0.9) % 1;
      pulseRef.current.scale.setScalar(1 + t * (selected ? 2.4 : 1.8));
      (pulseRef.current.material as THREE.MeshBasicMaterial).opacity = (1 - t) * (selected ? 0.55 : 0.35);
    }
    if (revealStart.current === null) {
      revealStart.current = clock.getElapsedTime() + index * 0.25;
    }
    const elapsed = clock.getElapsedTime() - revealStart.current;
    const t = THREE.MathUtils.clamp(elapsed / 0.7, 0, 1);
    const eased = 1 - Math.pow(1 - t, 3);

    if (lineRef.current) lineRef.current.material.opacity = eased * 0.65;
    if (labelRef.current) {
      const showLabel = !quiet && (!crowded || selected || hovered);
      labelRef.current.style.opacity = String(showLabel ? eased : 0);
      labelRef.current.style.pointerEvents = showLabel ? "auto" : "none";
    }
  });

  return (
    <group>
      <Line ref={lineRef as never} points={[dotPos, tipPos]} color={ACCENT} transparent opacity={0} lineWidth={1} />

      <Billboard ref={dotRef} position={dotPos}>
        <mesh
          onPointerOver={(e) => {
            e.stopPropagation();
            setHovered(true);
          }}
          onPointerOut={() => setHovered(false)}
          onClick={(e) => {
            if (e.nativeEvent.target !== canvasEl) return; // came from an HTML label
            e.stopPropagation();
            onSelect?.(marker.name);
          }}
        >
          <circleGeometry args={[radius * (selected ? 0.05 : 0.035), 24]} />
          <meshBasicMaterial color={selected || hovered ? "#ffffff" : ACCENT} />
        </mesh>
        <mesh ref={pulseRef}>
          <circleGeometry args={[radius * 0.035, 24]} />
          <meshBasicMaterial color={ACCENT} transparent opacity={0.35} />
        </mesh>
      </Billboard>

      <Html position={tipPos} center occlude zIndexRange={[10, 0]}>
        <div
          ref={labelRef}
          title={marker.note}
          onClick={() => onSelect?.(marker.name)}
          style={{ opacity: 0, cursor: onSelect ? "pointer" : "default" }}
          className={`pointer-events-auto whitespace-nowrap rounded-md px-2 py-0.5 shadow-lift transition-colors ${
            selected ? "bg-accent" : "bg-primary-deep/90"
          }`}
        >
          <span className="text-[9px] font-bold uppercase tracking-wide text-primary-foreground">{marker.name}</span>
        </div>
      </Html>
    </group>
  );
}

/** One state's name tag. Fades out when its state turns to the far side. */
function StateTag({
  state,
  radius,
  active,
  groupRef,
  onPick,
}: {
  state: StateShape;
  radius: number;
  active: boolean;
  groupRef: React.RefObject<THREE.Group | null>;
  onPick: (name: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const pos = useMemo(() => latLngToVec3(state.c[1], state.c[0], radius * 1.05), [state, radius]);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const cam = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    if (!ref.current || !groupRef.current) return;
    tmp.copy(pos);
    groupRef.current.localToWorld(tmp).normalize();
    cam.copy(camera.position).normalize();
    const visible = tmp.dot(cam) > radius / camera.position.length() + 0.04;
    ref.current.style.opacity = visible ? "1" : "0";
    ref.current.style.pointerEvents = visible ? "auto" : "none";
  });
  return (
    <Html position={pos} center zIndexRange={[8, 0]}>
      <div
        ref={ref}
        onClick={() => onPick(state.name)}
        style={{ opacity: 0, cursor: "pointer" }}
        className={`pointer-events-auto whitespace-nowrap rounded-md px-1.5 py-0.5 shadow-lift transition-colors ${
          active ? "bg-accent" : "bg-primary-deep/85"
        }`}
      >
        <span className="text-[8px] font-bold uppercase tracking-wide text-primary-foreground">{state.name}</span>
      </div>
    </Html>
  );
}

/** Moves the camera to `distance`, then lets OrbitControls own it again. */
function CameraRig({ distance }: { distance: number }) {
  const { camera } = useThree();
  const settled = useRef(false);
  const goal = useRef(distance);
  useEffect(() => {
    goal.current = distance;
    settled.current = false;
  }, [distance]);
  useFrame((_, delta) => {
    if (settled.current) return;
    const len = THREE.MathUtils.damp(camera.position.length(), goal.current, 3.2, delta);
    camera.position.setLength(len);
    if (Math.abs(len - goal.current) < 0.01) {
      camera.position.setLength(goal.current);
      settled.current = true;
    }
  });
  return null;
}

function GlobeBody({
  markers,
  focus,
  selected,
  onSelect,
  terrain,
  onZoomable,
  reach,
  heatMetric,
  onExplore,
}: {
  markers: GlobeMarker[];
  focus?: GlobeFocus | null;
  selected?: string | null;
  onSelect?: ((name: string) => void) | undefined;
  terrain: boolean;
  onZoomable: (z: boolean) => void;
  reach?: ReachLocation[] | undefined;
  heatMetric?: HeatMetric | null;
  onExplore?: ((country: string | null, summary: CountrySummary | null) => void) | undefined;
}) {
  const radius = GLOBE_RADIUS;
  const group = useRef<THREE.Group>(null);
  const earthMesh = useRef<THREE.Mesh>(null);
  const spinVelocity = useRef(INTRO_SPIN_SPEED);
  const gl = useThree((s) => s.gl);

  const u = useMemo(() => createGlobeUniforms(radius), [radius]);
  const earthMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: u,
        vertexShader: earthVertex,
        fragmentShader: earthFragment,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    [u],
  );
  const lineMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: u,
        vertexShader: lineVertex,
        fragmentShader: lineFragment,
        transparent: true,
        depthWrite: false,
      }),
    [u],
  );
  useEffect(() => {
    u.uRelief.value = terrain ? 1 : 0;
  }, [u, terrain]);
  useEffect(
    () => () => {
      earthMat.dispose();
      lineMat.dispose();
    },
    [earthMat, lineMat],
  );

  /* ---------- data ---------- */
  const [world, setWorld] = useState<WorldData | null>(null);
  // Country outlines (~0.5 MB) are fetched only when needed: a click, a selected
  // country, or the heat map being on. A plain spinning globe never downloads them.
  const [wantWorld, setWantWorld] = useState(false);
  const needWorld = wantWorld || !!selected || (!!heatMetric && !!reach?.length);
  useEffect(() => {
    if (!needWorld) return;
    let alive = true;
    loadWorld().then((w) => alive && setWorld(w)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [needWorld]);

  // Stable text key so a re-created `reach` array with the same content doesn't repaint the heat map.
  const reachKey = reach ? JSON.stringify(reach) : "";
  const [explored, setExplored] = useState<string | null>(null);
  useEffect(() => setExplored(null), [selected]);
  const selectedCountry = useMemo(
    () => (world && selected ? resolveCountryName(selected, world) : null),
    [world, selected],
  );
  const current = explored ?? selectedCountry;
  // The heavy explore globe is mounted only while a country is open (and while it settles back).
  const [deep, setDeep] = useState(false);
  const deepRef = useRef(false);
  const currentRef = useRef<string | null>(null);
  currentRef.current = current;
  useEffect(() => {
    if (current && !deepRef.current) {
      deepRef.current = true;
      setDeep(true);
    }
  }, [current]);

  const [stateData, setStateData] = useState<StateData | null>(null);
  const [selState, setSelState] = useState<string | null>(null);
  useEffect(() => {
    setStateData(null);
    setSelState(null);
    if (!current) return;
    let alive = true;
    loadStates(current).then((d) => alive && setStateData(d));
    return () => {
      alive = false;
    };
  }, [current]);

  /* ---------- the pull-out ---------- */
  const selection = useRef<Selection | null>(null);
  const textures = useRef<{ mask: THREE.CanvasTexture; ov: THREE.CanvasTexture } | null>(null);
  const riseTarget = useRef(0);
  const [selVersion, setSelVersion] = useState(0);
  const [tagsOn, setTagsOn] = useState(false);

  const disposeTextures = () => {
    textures.current?.mask.dispose();
    textures.current?.ov.dispose();
    textures.current = null;
  };
  useEffect(() => disposeTextures, []);

  useEffect(() => {
    if (!current || !world || !stateData) {
      if (!current) riseTarget.current = 0;
      return;
    }
    const country = world.byName.get(current);
    if (!country) return;
    const sel = buildSelection(country, stateData);
    const mk = (c: HTMLCanvasElement) => {
      const t = new THREE.CanvasTexture(c);
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      t.needsUpdate = true;
      return t;
    };
    disposeTextures();
    textures.current = { mask: mk(sel.mask), ov: mk(sel.overlay) };
    selection.current = sel;
    u.tMask.value = textures.current.mask;
    u.tOv.value = textures.current.ov;
    u.uBox.value.set(...sel.box);
    u.uHas.value = 1;
    u.uRise.value = 0;
    riseTarget.current = 1;
    setSelVersion((v) => v + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, world, stateData]);

  useEffect(() => {
    if (!selection.current || !textures.current) return;
    paintOverlay(selection.current, selState);
    textures.current.ov.needsUpdate = true;
  }, [selState, selVersion]);

  useEffect(() => {
    setTagsOn(false);
    if (!selVersion || !current) return;
    const t = setTimeout(() => setTagsOn(true), 800);
    return () => clearTimeout(t);
  }, [selVersion, current]);

  useEffect(() => {
    onZoomable(!!current);
    onExplore?.(current, current && world && reach ? summarizeCountry(reach, current, world) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, onZoomable, world, reachKey]);

  /* ---------- heat map ---------- */
  const heatCanvas = useRef<HTMLCanvasElement | null>(null);
  const heatTex = useRef<THREE.CanvasTexture | null>(null);
  const heatTarget = useRef(0);
  useEffect(() => {
    if (!world || !reach?.length || !heatMetric) {
      heatTarget.current = 0;
      return;
    }
    let alive = true;
    if (!heatCanvas.current) {
      heatCanvas.current = document.createElement("canvas");
      heatCanvas.current.width = HEAT_W;
      heatCanvas.current.height = HEAT_W / 2;
    }
    paintHeat(heatCanvas.current, world, reach, heatMetric)
      .then(() => {
        if (!alive || !heatCanvas.current) return;
        if (!heatTex.current) {
          const t = new THREE.CanvasTexture(heatCanvas.current);
          t.generateMipmaps = true;
          t.minFilter = THREE.LinearMipmapLinearFilter;
          t.magFilter = THREE.LinearFilter;
          t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
          heatTex.current = t;
          u.tHeat.value = t;
        }
        heatTex.current.needsUpdate = true;
        heatTarget.current = 1;
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, reachKey, heatMetric, u, gl]);
  useEffect(() => () => heatTex.current?.dispose(), []);

  // Classic globe heat: a glow shell just above the surface, fed by the same canvas.
  const heatShell = useRef<THREE.Mesh>(null);
  const heatShellMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { tHeat: u.tHeat, uOp: { value: 0 } },
        vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader:
          "uniform sampler2D tHeat; uniform float uOp; varying vec2 vUv; void main(){ vec4 h = texture2D(tHeat, vUv); gl_FragColor = vec4(h.rgb * 1.12, h.a * uOp * 0.9); }",
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    [u],
  );
  useEffect(() => () => heatShellMat.dispose(), [heatShellMat]);

  /* ---------- where the camera/globe should face ---------- */
  const exploredCountry = current && world ? world.byName.get(current) ?? null : null;
  const target: GlobeFocus | null =
    focus ?? (explored && exploredCountry ? { lat: exploredCountry.c[1], lng: exploredCountry.c[0] } : null);
  const distance = exploredCountry
    ? framingDistance(exploredCountry.bb, radius, radius + 0.42, REST_Z)
    : REST_Z;

  useFrame((_, delta) => {
    const g = group.current;
    if (!g) return;

    u.uHeat.value = THREE.MathUtils.damp(u.uHeat.value, heatTarget.current, 3, delta);
    u.uRise.value = THREE.MathUtils.damp(u.uRise.value, riseTarget.current, 4, delta);
    if (riseTarget.current === 0 && u.uRise.value < 0.002) {
      u.uRise.value = 0;
      u.uHas.value = 0;
      // Country closed and settled back: return to the light classic globe.
      if (deepRef.current && !currentRef.current) {
        deepRef.current = false;
        setDeep(false);
      }
    }
    if (heatShell.current) {
      heatShellMat.uniforms["uOp"]!.value = u.uHeat.value;
      heatShell.current.visible = !deepRef.current && u.uHeat.value > 0.002;
    }

    if (target) {
      // A point at longitude `lng` faces the camera (+z) when rotation.y = PI/2 - (lng + 180) in radians.
      const goalY = Math.PI / 2 - (target.lng + 180) * D2R;
      const diff = Math.atan2(Math.sin(goalY - g.rotation.y), Math.cos(goalY - g.rotation.y));
      g.rotation.y += THREE.MathUtils.damp(0, diff, FOCUS_DAMPING, delta);
      g.rotation.x = THREE.MathUtils.damp(g.rotation.x, THREE.MathUtils.clamp(target.lat * D2R, -1, 1), FOCUS_DAMPING, delta);
      spinVelocity.current = REST_SPIN_SPEED;
      return;
    }
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, 0, FOCUS_DAMPING, delta);
    spinVelocity.current = THREE.MathUtils.damp(spinVelocity.current, REST_SPIN_SPEED, SPIN_DECAY, delta);
    g.rotation.y += spinVelocity.current * delta;
  });

  /* ---------- clicks ---------- */
  const pendingClick = useRef<[number, number] | null>(null);
  const handleClick = (w: WorldData, ll: [number, number]) => {
    if (current && stateData?.states.length) {
      const st = pickState(stateData.states, ll);
      if (st) {
        setSelState((s) => (s === st.name ? null : st.name));
        return;
      }
    }
    const hit = pickCountry(w, ll);
    if (!hit) {
      setExplored(null);
      setSelState(null);
      return;
    }
    if (hit.name === current) {
      // Clicked the open country again (outside any state): put it back.
      if (explored) setExplored(null);
      else onSelect?.("");
      return;
    }
    const marker = markers.find((m) => resolveCountryName(m.name, w) === hit.name);
    if (marker && onSelect) onSelect(marker.name);
    else setExplored(hit.name);
  };
  // A click that arrived before the country outlines were loaded is replayed once they are.
  useEffect(() => {
    if (world && pendingClick.current) {
      const ll = pendingClick.current;
      pendingClick.current = null;
      handleClick(world, ll);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world]);

  const onEarthClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4 || !earthMesh.current) return; // a drag, not a click
    // Clicks on the HTML name tags also bubble up to react-three-fiber, which
    // then measures the pointer from the tag instead of the canvas. Ignore them.
    if (e.nativeEvent.target !== gl.domElement) return;
    e.stopPropagation();
    const p = earthMesh.current.worldToLocal(e.point.clone());
    const ll: [number, number] = [
      Math.atan2(-p.z, p.x) / D2R,
      Math.asin(THREE.MathUtils.clamp(p.y / p.length(), -1, 1)) / D2R,
    ];
    if (!world) {
      pendingClick.current = ll;
      setWantWorld(true);
      return;
    }
    handleClick(world, ll);
  };

  // Name tags for the biggest states, skipping any that would sit on top of one
  // already chosen (the gap scales with how big the country is on screen).
  const tagStates = useMemo(() => {
    if (!stateData || !exploredCountry) return [];
    const [[w0, s0], [e0, n0]] = exploredCountry.bb;
    const spanDeg = Math.max(e0 >= w0 ? e0 - w0 : e0 - w0 + 360, n0 - s0);
    const gapX = spanDeg * 0.24, gapY = spanDeg * 0.085;
    const out: StateShape[] = [];
    for (const st of [...stateData.states].sort((a, b) => b.area - a.area)) {
      if (out.length >= 16) break;
      const far = out.every(
        (o) => Math.abs(o.c[0] - st.c[0]) * Math.cos(st.c[1] * D2R) > gapX || Math.abs(o.c[1] - st.c[1]) > gapY,
      );
      if (far) out.push(st);
    }
    return out;
  }, [stateData, exploredCountry]);

  return (
    <>
      <CameraRig distance={distance} />
      <group ref={group}>
        {deep ? (
          <Suspense fallback={<ClassicEarth radius={radius} meshRef={earthMesh} onClick={onEarthClick} />}>
            <DeepEarth u={u} material={earthMat} radius={radius} meshRef={earthMesh} onClick={onEarthClick} />
          </Suspense>
        ) : (
          <Suspense fallback={null}>
            <ClassicEarth radius={radius} meshRef={earthMesh} onClick={onEarthClick} />
          </Suspense>
        )}
        <AtmosphereGlow radius={radius} />
        {!deep && <LatLngGrid radius={radius} />}
        <mesh ref={heatShell} visible={false} raycast={() => null}>
          <sphereGeometry args={[radius * 1.003, 96, 48]} />
          <primitive object={heatShellMat} attach="material" />
        </mesh>
        {world && deep && <BorderLines positions={world.borders} material={lineMat} />}
        {markers.map((m, i) => (
          <Marker
            key={m.name}
            marker={m}
            radius={radius}
            index={i}
            selected={selected === m.name}
            crowded={markers.length > 6}
            quiet={tagsOn && selected === m.name}
            onSelect={onSelect}
          />
        ))}
        {tagsOn &&
          tagStates.map((s) => (
            <StateTag
              key={s.name}
              state={s}
              radius={radius}
              active={selState === s.name}
              groupRef={group}
              onPick={(n) => setSelState((cur) => (cur === n ? null : n))}
            />
          ))}
      </group>
    </>
  );
}

export default function GlobeScene({
  markers = [],
  interactive = true,
  focus = null,
  selected = null,
  onSelect,
  active = true,
  terrain = true,
  reach,
  heatMetric = null,
  onExplore,
}: {
  markers?: GlobeMarker[];
  interactive?: boolean;
  focus?: GlobeFocus | null;
  selected?: string | null;
  onSelect?: ((name: string) => void) | undefined;
  active?: boolean;
  terrain?: boolean;
  /** Places Blue World has reached — drives the heat map. */
  reach?: ReachLocation[] | undefined;
  /** Which number to show as heat; null/undefined = heat map off. */
  heatMetric?: HeatMetric | null;
  /** Called with the country open on the globe (or null) and its reach summary. */
  onExplore?: ((country: string | null, summary: CountrySummary | null) => void) | undefined;
}) {
  const [zoomable, setZoomable] = useState(false);
  return (
    <Canvas
      style={{ width: "100%", height: "100%" }}
      camera={{ position: [0, 0, 11], fov: 45 }}
      dpr={[1, 1.5]}
      frameloop={active ? "always" : "never"}
      gl={{ alpha: true, antialias: true }}
    >
      <ambientLight intensity={1.1} />
      <directionalLight position={[3, 2, 4]} intensity={1.3} />
      <directionalLight position={[-4, -1, -2]} intensity={0.3} color={ACCENT} />
      <GlobeBody
        markers={markers}
        focus={focus}
        selected={selected}
        onSelect={onSelect}
        terrain={terrain}
        onZoomable={setZoomable}
        reach={reach}
        heatMetric={heatMetric}
        onExplore={onExplore}
      />
      {interactive && (
        <OrbitControls
          enablePan={false}
          // Zoom only while a country is open, so the page can still scroll
          // normally when the pointer is over the globe.
          enableZoom={zoomable}
          minDistance={GLOBE_RADIUS + 0.4}
          maxDistance={12}
          rotateSpeed={0.6}
          minPolarAngle={Math.PI / 3.2}
          maxPolarAngle={Math.PI / 1.6}
        />
      )}
    </Canvas>
  );
}
