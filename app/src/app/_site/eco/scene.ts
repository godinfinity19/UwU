import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Clock,
  Color,
  EdgesGeometry,
  Group,
  IcosahedronGeometry,
  Line,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Points,
  QuadraticBezierCurve3,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
  type Side,
} from 'three';

/**
 * ── The Eco scene ────────────────────────────────────────────────────────────
 *
 * The hero's picture of "Control the Eco" (ADR-084): a glass core — the control
 * plane — with the engines on orbits around it and runs travelling in and out as
 * points of light. Built engines are solid marks; engines that are not built are
 * drawn as ghosts with a dashed edge, so the picture says what the registry says.
 *
 * Plain three.js, no framework: this module is loaded with a dynamic `import()`
 * by `HeroVisual`, on a desktop, after the page has painted, and never under
 * `prefers-reduced-motion` — a phone, a slow GPU or the setting gets the still
 * this same scene renders (`npm run eco:still`). Colours are written in sRGB and
 * shown as written; they are the product's tokens (`globals.css`).
 *
 * It animates for as long as it is on screen — the one loop on the site, and the
 * reason it stops whenever the canvas leaves the viewport or the tab is hidden.
 */

export type EcoEngine = { readonly letter: string; readonly built: boolean };

export type EcoOptions = {
  readonly engines: readonly EcoEngine[];
  /** render one frame at this time (seconds) and stop: the still image */
  readonly still?: { readonly time: number };
  /** start the live loop at this time (seconds) — the still's, so the cross-fade from the still joins one picture */
  readonly from?: number;
};

/** The clock is run to a moment in steps of this rate, the same way every time, so a still and a live start agree on it. */
const STEPS_PER_SECOND = 30;

export type EcoScene = {
  /** where the pointer is over the page, each axis from -1 to 1 */
  setPointer(x: number, y: number): void;
  /** stop drawing while the canvas is off screen */
  setVisible(visible: boolean): void;
  /** frees the GPU: geometry, materials, textures and the context */
  stop(): void;
};

const PERSIMMON = '#e04f26';
const PERSIMMON_LIFT = '#ff8454';
const INK = '#121115';
const SKY = new Color('rgb(120, 168, 240)');
const MINT = new Color('rgb(140, 214, 206)');

/** The camera frames a scene this many units across, whatever the canvas's shape. */
const FRAME_RADIUS = 3.7;
const MAX_PIXEL_RATIO = 1.75;
/** rad/s — one turn every ~100 s: enough to read as alive, too slow to watch. */
const DRIFT = 0.062;
/** Where the pointer leads the scene, and how far: a gentle lean, never a spin. */
const LEAN = { x: 0.16, y: 0.26 } as const;
/** A run's light, in world units — about twenty pixels across on a desktop hero. */
const PACKET_SIZE = { in: 0.24, out: 0.18 } as const;

type Ring = { readonly group: Group; readonly radius: number };
type Node = { readonly sprite: Sprite; readonly ring: Ring; angle: number; readonly speed: number; readonly built: boolean };
type Packet = { readonly curve: number; readonly phase: number; readonly speed: number };
type Uniform<T> = { value: T };

/* ── textures drawn on a canvas ─────────────────────────────────────────── */

function radialTexture(stops: readonly (readonly [number, string])[], size = 256): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (context) {
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [at, color] of stops) gradient.addColorStop(at, color);
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** An engine's mark as the site draws it (`EngineMark`): ink with a white letter when built, a dashed ghost when not. */
function markTexture(engine: EcoEngine): CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (context) {
    const r = size * 0.36;
    const c = size / 2;
    // a soft halo, so the mark sits in light rather than on it
    const halo = context.createRadialGradient(c, c, r * 0.8, c, c, size / 2);
    halo.addColorStop(0, engine.built ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.45)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = halo;
    context.fillRect(0, 0, size, size);

    context.beginPath();
    context.arc(c, c, r, 0, Math.PI * 2);
    if (engine.built) {
      const body = context.createLinearGradient(0, c - r, 0, c + r);
      body.addColorStop(0, '#2a2830');
      body.addColorStop(1, INK);
      context.fillStyle = body;
      context.fill();
      context.lineWidth = 3;
      context.strokeStyle = 'rgba(255,255,255,0.35)';
      context.stroke();
    } else {
      context.fillStyle = 'rgba(255,255,255,0.72)';
      context.fill();
      context.setLineDash([10, 9]);
      context.lineWidth = 4;
      context.strokeStyle = '#b5b3bc';
      context.stroke();
      context.setLineDash([]);
    }
    context.fillStyle = engine.built ? '#ffffff' : '#8d8b95';
    context.font = `600 ${Math.round(r * 0.95)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(engine.letter, c, c + r * 0.04);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/* ── shaders ────────────────────────────────────────────────────────────── */

const SURFACE_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vView = normalize(cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/** A clear shell: almost nothing at the centre, a bright iridescent rim, one sharp highlight. */
const GLASS_FRAGMENT = /* glsl */ `
  uniform vec3 uTint;
  uniform vec3 uRim;
  uniform vec3 uLight;
  uniform float uTime;
  uniform float uStrength;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vView);
    float fresnel = pow(1.0 - abs(dot(n, v)), 2.3);
    vec3 iridescence = 0.5 + 0.5 * cos(6.2831 * (fresnel * 0.85 + vec3(0.0, 0.33, 0.67)) + uTime * 0.12);
    vec3 color = mix(uTint, uRim, fresnel) + iridescence * fresnel * 0.22;
    vec3 h = normalize(normalize(uLight) + v);
    float specular = pow(max(dot(n, h), 0.0), 90.0);
    color += specular;
    float alpha = clamp((0.06 + fresnel * 0.8 + specular * 0.7) * uStrength, 0.0, 1.0);
    gl_FragColor = vec4(color, alpha);
  }
`;

/** The heart: persimmon at the edge, the lighter brand tone at the centre. */
const HEART_FRAGMENT = /* glsl */ `
  uniform vec3 uEdge;
  uniform vec3 uCentre;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float facing = max(dot(normalize(vNormal), normalize(vView)), 0.0);
    gl_FragColor = vec4(mix(uEdge, uCentre, pow(facing, 1.6)), 1.0);
  }
`;

/** A point of light whose size is in world units, so it shrinks with distance like everything else. */
const POINT_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aAlpha;
  uniform float uPixelsPerUnit;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelsPerUnit / -view.z;
    vColor = aColor;
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * view;
  }
`;

const POINT_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float glow = exp(-d * d * 3.2) * (1.0 - smoothstep(0.85, 1.0, d));
    vec3 color = mix(vColor, vec3(1.0), smoothstep(0.35, 0.0, d) * 0.7);
    gl_FragColor = vec4(color, glow * vAlpha);
  }
`;

function glassMaterial(time: Uniform<number>, strength: number, side?: Side): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: SURFACE_VERTEX,
    fragmentShader: GLASS_FRAGMENT,
    uniforms: {
      uTint: { value: new Color('#ffffff') },
      uRim: { value: new Color('#f3eeff') },
      uLight: { value: new Vector3(-0.6, 0.9, 0.8) },
      uTime: time,
      uStrength: { value: strength },
    },
    transparent: true,
    depthWrite: false,
    ...(side === undefined ? {} : { side }),
  });
}

/* ── the scene ──────────────────────────────────────────────────────────── */

export function startEcoScene(canvas: HTMLCanvasElement, options: EcoOptions): EcoScene {
  const still = options.still !== undefined;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: still });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.1, 80);

  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(thing: T): T => {
    disposables.push(thing);
    return thing;
  };

  // the pointer leans this group; the drift turns the one inside it
  const lean = new Group();
  const world = new Group();
  lean.add(world);
  scene.add(lean);

  // a lilac and sky haze behind everything, so the scene sits in the page's sky
  const haze = new Sprite(
    keep(new SpriteMaterial({ map: keep(radialTexture([[0, 'rgba(182,150,240,0.5)'], [0.45, 'rgba(120,168,240,0.2)'], [1, 'rgba(120,168,240,0)']])), depthWrite: false, transparent: true })),
  );
  haze.scale.setScalar(7.2);
  haze.renderOrder = -2;
  scene.add(haze);

  // the core: a clear shell, a faint inner face, a lattice, and the heart
  const time: Uniform<number> = { value: 0 };
  const shellGeometry = keep(new SphereGeometry(1.3, 96, 96));
  const shell = new Mesh(shellGeometry, keep(glassMaterial(time, 1)));
  const inside = new Mesh(shellGeometry, keep(glassMaterial(time, 0.45, BackSide)));
  inside.scale.setScalar(0.985);
  shell.renderOrder = 3;
  inside.renderOrder = 1;

  const lattice = new LineSegments(
    keep(new EdgesGeometry(keep(new IcosahedronGeometry(0.88, 1)))),
    keep(new LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.42, depthWrite: false })),
  );
  lattice.renderOrder = 2;

  const heart = new Mesh(
    keep(new SphereGeometry(0.36, 48, 48)),
    keep(
      new ShaderMaterial({
        vertexShader: SURFACE_VERTEX,
        fragmentShader: HEART_FRAGMENT,
        uniforms: { uEdge: { value: new Color(PERSIMMON) }, uCentre: { value: new Color(PERSIMMON_LIFT) } },
      }),
    ),
  );
  const glow = new Sprite(
    keep(
      new SpriteMaterial({
        map: keep(radialTexture([[0, 'rgba(255,132,84,0.75)'], [0.35, 'rgba(224,79,38,0.28)'], [1, 'rgba(224,79,38,0)']])),
        depthWrite: false,
        transparent: true,
      }),
    ),
  );
  glow.renderOrder = 2;

  const core = new Group();
  core.add(inside, lattice, heart, glow, shell);
  world.add(core);

  // three orbits, each on its own tilt
  const ringMaterial = keep(new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.62, depthWrite: false }));
  const rings: Ring[] = (
    [
      [2.15, 1.2, 0.0, 0.32],
      [2.75, 1.46, 0.52, -0.1],
      [3.35, 1.02, -0.58, 0.18],
    ] as const
  ).map(([radius, x, y, z]) => {
    const group = new Group();
    group.rotation.set(x, y, z);
    group.add(new Mesh(keep(new TorusGeometry(radius, 0.0068, 8, 260)), ringMaterial));
    world.add(group);
    return { group, radius };
  });
  const [innerRing, middleRing, outerRing] = rings as [Ring, Ring, Ring];

  // the engines ride the orbits: the built ones on the inner two, the rest on the outer one
  const nodes: Node[] = options.engines.map((engine, index) => {
    const ring = engine.built ? (index % 2 === 0 ? innerRing : middleRing) : outerRing;
    const sprite = new Sprite(keep(new SpriteMaterial({ map: keep(markTexture(engine)), depthWrite: false, transparent: true })));
    sprite.scale.setScalar(engine.built ? 0.66 : 0.56);
    sprite.renderOrder = 4;
    world.add(sprite);
    return { sprite, ring, angle: (index / Math.max(1, options.engines.length)) * Math.PI * 2 + 0.6, speed: engine.built ? 0.18 : 0.11, built: engine.built };
  });

  // small apps on the outer orbit: where runs go out to
  const apps = [0.4, 1.5, 2.6, 3.7, 4.8, 5.8].map((angle) => new Vector3(Math.cos(angle) * outerRing.radius, Math.sin(angle) * outerRing.radius, 0));
  const appGeometry = keep(new SphereGeometry(0.055, 16, 16));
  const appMaterial = keep(new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 }));
  for (const at of apps) {
    const dot = new Mesh(appGeometry, appMaterial);
    dot.position.copy(at);
    outerRing.group.add(dot);
  }

  // runs as points of light: in from each built engine to the core, out from the core to an app
  const builtNodes = nodes.filter((node) => node.built);
  const PACKETS_IN = 7;
  const PACKETS_OUT = 10;
  const packets: Packet[] = [
    ...builtNodes.flatMap((_, curve) => Array.from({ length: PACKETS_IN }, (__, i) => ({ curve, phase: i / PACKETS_IN, speed: 0.22 }))),
    ...Array.from({ length: PACKETS_OUT }, (_, i) => ({ curve: builtNodes.length + (i % apps.length), phase: i / PACKETS_OUT, speed: 0.17 })),
  ];
  const positions = new Float32Array(packets.length * 3);
  const colors = new Float32Array(packets.length * 3);
  const sizes = new Float32Array(packets.length);
  const alphas = new Float32Array(packets.length);
  const warm = new Color(PERSIMMON_LIFT);
  const cool = MINT.clone().lerp(SKY, 0.3).lerp(new Color('#ffffff'), 0.25);
  packets.forEach((packet, i) => {
    const color = packet.curve < builtNodes.length ? warm : cool;
    colors.set([color.r, color.g, color.b], i * 3);
  });
  const pointGeometry = keep(new BufferGeometry());
  const positionAttribute = new BufferAttribute(positions, 3);
  const sizeAttribute = new BufferAttribute(sizes, 1);
  const alphaAttribute = new BufferAttribute(alphas, 1);
  pointGeometry.setAttribute('position', positionAttribute);
  pointGeometry.setAttribute('aColor', new BufferAttribute(colors, 3));
  pointGeometry.setAttribute('aSize', sizeAttribute);
  pointGeometry.setAttribute('aAlpha', alphaAttribute);
  const pixelsPerUnit: Uniform<number> = { value: 1000 };
  const points = new Points(
    pointGeometry,
    keep(
      new ShaderMaterial({
        vertexShader: POINT_VERTEX,
        fragmentShader: POINT_FRAGMENT,
        uniforms: { uPixelsPerUnit: pixelsPerUnit },
        transparent: true,
        depthWrite: false,
      }),
    ),
  );
  points.frustumCulled = false;
  points.renderOrder = 5;
  world.add(points);

  // the path each built engine's runs travel, drawn faintly so the light has somewhere to go
  const LINK_POINTS = 40;
  const linkMaterial = keep(new LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false }));
  const links = builtNodes.map(() => {
    const geometry = keep(new BufferGeometry());
    const attribute = new BufferAttribute(new Float32Array(LINK_POINTS * 3), 3);
    geometry.setAttribute('position', attribute);
    const line = new Line(geometry, linkMaterial);
    line.frustumCulled = false;
    line.renderOrder = 2;
    world.add(line);
    return attribute;
  });

  /* ── per frame ─────────────────────────────────────────────────────── */

  const from = new Vector3();
  const to = new Vector3();
  const control = new Vector3();
  const curve = new QuadraticBezierCurve3(from, control, to);
  const at = new Vector3();

  /** Shapes `curve` into a run's path: from an engine into the core, or from the core out to an app, bowed upward. */
  function shapePath(path: number): void {
    if (path < builtNodes.length) {
      from.copy(builtNodes[path]?.sprite.position ?? at.set(0, 0, 0));
      to.set(0, 0, 0);
    } else {
      from.set(0, 0, 0);
      to.copy(apps[path - builtNodes.length] ?? from).applyMatrix4(outerRing.group.matrix);
    }
    control.copy(from).add(to).multiplyScalar(0.5);
    control.y += 0.9;
    control.multiplyScalar(1.12);
  }

  function placePacket(packet: Packet, now: number, index: number): void {
    const t = (packet.phase + now * packet.speed) % 1;
    const incoming = packet.curve < builtNodes.length;
    shapePath(packet.curve);
    curve.getPoint(t, at);
    positions.set([at.x, at.y, at.z], index * 3);
    // born faint, brightest mid-way, swallowed at the end
    const life = Math.sin(t * Math.PI);
    sizes[index] = (incoming ? PACKET_SIZE.in : PACKET_SIZE.out) * (0.45 + 0.55 * life);
    alphas[index] = 0.25 + 0.75 * life;
  }

  const pointer = { x: 0, y: 0 };

  /** What accumulates from frame to frame: the drift, the lean toward the pointer, the rings and the engines on them. */
  function advance(delta: number): void {
    world.rotation.y += DRIFT * delta;
    const follow = Math.min(1, delta * 2.4);
    lean.rotation.x += (pointer.y * LEAN.x - lean.rotation.x) * follow;
    lean.rotation.y += (pointer.x * LEAN.y - lean.rotation.y) * follow;
    rings.forEach((ring, i) => {
      ring.group.rotation.z += delta * (0.05 + i * 0.018) * (i % 2 === 0 ? 1 : -1);
      ring.group.updateMatrix();
    });

    // a node's ring point, carried into the world group's frame by the ring's own transform
    for (const node of nodes) {
      node.angle += node.speed * delta;
      node.sprite.position.set(Math.cos(node.angle) * node.ring.radius, Math.sin(node.angle) * node.ring.radius, 0).applyMatrix4(node.ring.group.matrix);
    }
  }

  /** What is a function of the moment alone — the heart's breath, the lattice, the links and the packets — then one draw. */
  function draw(now: number): void {
    const breath = 1 + Math.sin(now * 1.3) * 0.028;
    heart.scale.setScalar(breath);
    glow.scale.setScalar(2.5 * breath);
    lattice.rotation.set(now * 0.07, now * 0.18, 0);
    time.value = now;
    links.forEach((attribute, path) => {
      shapePath(path);
      for (let i = 0; i < LINK_POINTS; i += 1) {
        curve.getPoint(i / (LINK_POINTS - 1), at);
        attribute.setXYZ(i, at.x, at.y, at.z);
      }
      attribute.needsUpdate = true;
    });
    packets.forEach((packet, i) => placePacket(packet, now, i));
    positionAttribute.needsUpdate = true;
    sizeAttribute.needsUpdate = true;
    alphaAttribute.needsUpdate = true;
    renderer.render(scene, camera);
  }

  /** Run the clock from zero to a moment in fixed steps and draw it once: the still and a live start land on the same picture. */
  function runTo(moment: number): void {
    const steps = Math.max(1, Math.round(moment * STEPS_PER_SECOND));
    for (let i = 0; i < steps; i += 1) advance(moment / steps);
    draw(moment);
  }

  /* ── size ─────────────────────────────────────────────────────────── */

  function fit(): void {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (width === 0 || height === 0) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // keep the whole system in frame on a tall canvas or a wide one
    const half = Math.tan((camera.fov * Math.PI) / 360);
    camera.position.set(0, 0.35, FRAME_RADIUS / half / Math.min(1, camera.aspect));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    pixelsPerUnit.value = (height * renderer.getPixelRatio()) / (2 * half);
  }

  let raf = 0;
  let resize: ResizeObserver | null = null;
  let onPage: (() => void) | null = null;

  function dispose(): void {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (onPage) document.removeEventListener('visibilitychange', onPage);
    resize?.disconnect();
    for (const thing of disposables) thing.dispose();
    renderer.dispose();
  }

  fit();

  if (options.still !== undefined) {
    runTo(options.still.time);
    return { setPointer: () => undefined, setVisible: () => undefined, stop: dispose };
  }

  const clock = new Clock();
  let visible = true;
  let pageShown = document.visibilityState === 'visible';
  let elapsed = options.from ?? 0;
  if (elapsed > 0) runTo(elapsed);

  const loop = (): void => {
    raf = 0;
    if (!visible || !pageShown) return;
    const delta = Math.min(clock.getDelta(), 1 / 20);
    elapsed += delta;
    advance(delta);
    draw(elapsed);
    raf = requestAnimationFrame(loop);
  };
  const resume = (): void => {
    if (raf || !visible || !pageShown) return;
    clock.getDelta(); // drop the time spent hidden
    raf = requestAnimationFrame(loop);
  };
  onPage = () => {
    pageShown = document.visibilityState === 'visible';
    resume();
  };
  document.addEventListener('visibilitychange', onPage);
  resize = new ResizeObserver(() => fit());
  resize.observe(canvas);
  resume();

  return {
    setPointer(x, y) {
      pointer.x = Math.max(-1, Math.min(1, x));
      pointer.y = Math.max(-1, Math.min(1, y));
    },
    setVisible(next) {
      visible = next;
      resume();
    },
    stop: dispose,
  };
}
