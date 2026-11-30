import { useEffect, useRef, useState, type ReactNode } from "react";
import type * as T from "three";

/**
 * The landing page's weir as a 3D cutaway, seen from the side like a glass
 * tank: the vault's water held at your line, the crest, and only what clears
 * it spilling down to the lower basin. Shader waves on both surfaces, a
 * falling sheet with spray, bills riding the water as page elements.
 * Move across the water to ripple it; click or tap for a bigger wave.
 * three.js loads only here; without WebGL the flat picture (`fallback`) shows.
 * Reduced motion: one still frame.
 */

// Layout in world units. x runs left (vault) to right (downstream); the tank's front glass is at z = +D.
const W = 8; // half width
const D = 1.6; // half depth
const BOTTOM = -2.6;
const CREST_X = 0; // centre of the weir wall
const WALL = 0.28; // half thickness
const CREST_Y = 0.35;
const UP_Y = 0.62; // the vault's water: held at your line
const DOWN_Y = -1.55;
const RIPPLES = 8;

const WAVES = `
uniform float uTime;
uniform vec4 uRipples[${RIPPLES}];
float waveHeight(vec2 p, float turb) {
  float t = uTime;
  float h = 0.035 * sin(1.1 * p.x + 1.4 * t) + 0.025 * sin(2.1 * p.y - 0.9 * t + 0.7 * p.x) + 0.015 * sin(3.1 * (p.x + p.y) + 2.3 * t);
  if (turb > 0.0) {
    float k = exp(-max(p.x - ${(CREST_X + 1.1).toFixed(2)}, 0.0) * 0.9) * step(${(CREST_X + WALL).toFixed(2)}, p.x);
    h += turb * k * (0.5 * sin(9.0 * p.x - 7.0 * t + 3.0 * p.y) + 0.5 * sin(6.0 * p.y + 5.0 * t));
  }
  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 r = uRipples[i];
    float age = t - r.z;
    if (r.w > 0.0 && age > 0.0 && age < 4.0) {
      float d = distance(p, r.xy);
      float front = smoothstep(age * 2.4 + 0.35, age * 2.4 - 0.2, d);
      h += r.w * front * sin(8.0 * d - 10.0 * age) * exp(-1.1 * d) * exp(-1.4 * age);
    }
  }
  return h;
}`;

// The water's top surface.
const SURF_VERT = `${WAVES}
uniform float uTurb;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vH;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec2 p = w.xz;
  float h = waveHeight(p, uTurb);
  float e = 0.05;
  vNormal = normalize(vec3(h - waveHeight(p + vec2(e, 0.0), uTurb), e, h - waveHeight(p + vec2(0.0, e), uTurb)));
  w.y += h;
  vWorld = w.xyz;
  vH = h;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const SURF_FRAG = `
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uSky;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vH;
void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 2.5);
  vec3 col = mix(uShallow, uDeep, 0.35 - vH * 3.0);
  col = mix(col, uSky, fres * 0.5);
  vec3 l = normalize(vec3(-0.5, 1.0, 0.7));
  col += uFoam * pow(max(dot(n, normalize(l + v)), 0.0), 70.0) * 0.8;
  col = mix(col, uFoam, smoothstep(0.05, 0.11, vH) * 0.4);
  gl_FragColor = vec4(col, 0.96);
}`;

// The front glass: the body of water seen from the side, its top edge riding the waves.
const BODY_VERT = `${WAVES}
uniform float uTurb;
uniform float uLevel;
varying float vDepth;
varying vec2 vXY;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  if (uv.y > 0.5) w.y = uLevel + waveHeight(vec2(w.x, w.z), uTurb);
  vDepth = uLevel - w.y;
  vXY = w.xy;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const BODY_FRAG = `
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
varying float vDepth;
varying vec2 vXY;
void main() {
  float d = clamp(vDepth / 3.2, 0.0, 1.0);
  vec3 col = mix(uShallow, uDeep, pow(d, 0.7));
  // light shafts drifting through the water
  float shaft = 0.5 + 0.5 * sin(vXY.x * 2.2 + vXY.y * 0.9 + uTime * 0.6) * sin(vXY.x * 1.3 - uTime * 0.4);
  col = mix(col, uFoam, shaft * 0.08 * (1.0 - d));
  // the bright meniscus just under the surface
  col = mix(col, uFoam, smoothstep(0.08, 0.0, vDepth) * 0.55);
  gl_FragColor = vec4(col, 0.9);
}`;

// The sheet spilling over the crest.
const FALL_VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FALL_FRAG = `
uniform float uTime;
uniform vec3 uShallow;
uniform vec3 uFoam;
varying vec2 vUv;
void main() {
  float streak = 0.5 + 0.5 * sin(vUv.x * 70.0 + sin(vUv.x * 17.0) * 2.0);
  float flow = 0.5 + 0.5 * sin(vUv.y * 20.0 + uTime * 10.0 + vUv.x * 9.0);
  vec3 col = mix(uShallow, uFoam, clamp(streak * flow * 0.75 + (1.0 - vUv.y) * 0.3, 0.0, 1.0));
  gl_FragColor = vec4(col, 0.85);
}`;

function waveHeight(x: number, z: number, t: number, ripples: Float32Array, turb: number): number {
  let h = 0.035 * Math.sin(1.1 * x + 1.4 * t) + 0.025 * Math.sin(2.1 * z - 0.9 * t + 0.7 * x) + 0.015 * Math.sin(3.1 * (x + z) + 2.3 * t);
  if (turb > 0 && x >= CREST_X + WALL) {
    const k = Math.exp(-Math.max(x - CREST_X - 1.1, 0) * 0.9);
    h += turb * k * (0.5 * Math.sin(9 * x - 7 * t + 3 * z) + 0.5 * Math.sin(6 * z + 5 * t));
  }
  for (let i = 0; i < RIPPLES; i++) {
    const rx = ripples[i * 4], rz = ripples[i * 4 + 1], age = t - ripples[i * 4 + 2], s = ripples[i * 4 + 3];
    if (s > 0 && age > 0 && age < 4) {
      const d = Math.hypot(x - rx, z - rz);
      const e0 = age * 2.4 + 0.35, e1 = age * 2.4 - 0.2;
      const u = Math.min(1, Math.max(0, (d - e0) / (e1 - e0)));
      h += s * u * u * (3 - 2 * u) * Math.sin(8 * d - 10 * age) * Math.exp(-1.1 * d) * Math.exp(-1.4 * age);
    }
  }
  return h;
}

const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export default function Water({ fallback }: { fallback: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const tags = useRef<{ waiting: HTMLDivElement | null; paid: HTMLDivElement | null; line: HTMLDivElement | null }>({ waiting: null, paid: null, line: null });
  const [failed, setFailed] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    const host = box.current;
    if (!host) return;
    let disposed = false;
    let cleanup = () => {};
    (async () => {
      let THREE: typeof T;
      try { THREE = await import("three"); } catch { setFailed(true); return; }
      if (disposed) return;
      let renderer: T.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      } catch { setFailed(true); return; }
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.domElement.setAttribute("aria-hidden", "true");
      host.prepend(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(30, 2, 0.1, 100);
      const look = new THREE.Vector3(0, -0.9, 0);

      const ripples = new Float32Array(RIPPLES * 4);
      const rippleVecs = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, -99, 0));
      let next = 0;
      const uTime = { value: 0 };
      const col = { uDeep: { value: new THREE.Color() }, uShallow: { value: new THREE.Color() }, uFoam: { value: new THREE.Color() }, uSky: { value: new THREE.Color() } };
      const shared = { uTime, uRipples: { value: rippleVecs }, ...col };

      const materials: T.Material[] = [];
      const surf = (x0: number, x1: number, y: number, turb: number) => {
        const g = new THREE.PlaneGeometry(x1 - x0, 2 * D, Math.round((x1 - x0) * 14), 40);
        g.rotateX(-Math.PI / 2);
        const m = new THREE.ShaderMaterial({ vertexShader: SURF_VERT, fragmentShader: SURF_FRAG, transparent: true, uniforms: { ...shared, uTurb: { value: turb } } });
        materials.push(m);
        const mesh = new THREE.Mesh(g, m);
        mesh.position.set((x0 + x1) / 2, y, 0);
        scene.add(mesh);
      };
      const body = (x0: number, x1: number, y: number, turb: number) => {
        const g = new THREE.PlaneGeometry(x1 - x0, y - BOTTOM, Math.round((x1 - x0) * 14), 1);
        const m = new THREE.ShaderMaterial({ vertexShader: BODY_VERT, fragmentShader: BODY_FRAG, transparent: true, depthWrite: false, uniforms: { ...shared, uTurb: { value: turb }, uLevel: { value: y } } });
        materials.push(m);
        const mesh = new THREE.Mesh(g, m);
        mesh.position.set((x0 + x1) / 2, (y + BOTTOM) / 2, D);
        mesh.renderOrder = 2;
        scene.add(mesh);
      };
      surf(-W, CREST_X - WALL, UP_Y, 0);
      surf(CREST_X + WALL, W, DOWN_Y, 0.07);
      body(-W, CREST_X - WALL, UP_Y, 0);
      body(CREST_X + WALL, W, DOWN_Y, 0.07);

      // Solid parts: the bed, the back wall, the weir with a rounded crest.
      const stone = new THREE.MeshStandardMaterial({ roughness: 0.9 });
      const back = new THREE.MeshStandardMaterial({ roughness: 1 });
      materials.push(stone, back);
      const add = (geo: T.BufferGeometry, mat: T.Material, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); scene.add(m); return m; };
      add(new THREE.BoxGeometry(2 * W + 0.4, 0.35, 2 * D + 0.4), stone, 0, BOTTOM - 0.175, 0);
      add(new THREE.BoxGeometry(2 * WALL, CREST_Y - BOTTOM, 2 * D + 0.02), stone, CREST_X, (CREST_Y + BOTTOM) / 2, 0);
      const crest = add(new THREE.CylinderGeometry(WALL, WALL, 2 * D + 0.02, 24), stone, CREST_X, CREST_Y, 0);
      crest.rotation.x = Math.PI / 2;

      // The spilling sheet: a curve from over the crest down into the lower basin.
      const fall = new THREE.PlaneGeometry(2 * D, 1, 1, 30);
      const fp = fall.attributes.position as T.BufferAttribute;
      for (let i = 0; i < fp.count; i++) {
        const s = 0.5 - fp.getY(i); // 0 at the crest, 1 at the bottom
        fp.setXYZ(i, CREST_X + 0.05 + 0.95 * Math.sqrt(s), UP_Y - 0.02 - (UP_Y - DOWN_Y + 0.05) * s * s, fp.getX(i));
      }
      fall.computeVertexNormals();
      const fallMat = new THREE.ShaderMaterial({ vertexShader: FALL_VERT, fragmentShader: FALL_FRAG, transparent: true, side: THREE.DoubleSide, uniforms: { uTime, uShallow: col.uShallow, uFoam: col.uFoam } });
      materials.push(fallMat);
      scene.add(new THREE.Mesh(fall, fallMat));

      // Spray where the sheet lands.
      const N = still ? 0 : 260;
      const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3);
      const spawn = (i: number) => {
        pos[i * 3] = CREST_X + 0.9 + Math.random() * 0.25; pos[i * 3 + 1] = DOWN_Y; pos[i * 3 + 2] = (Math.random() * 2 - 1) * (D - 0.1);
        vel[i * 3] = 0.3 + Math.random() * 1.2; vel[i * 3 + 1] = 0.6 + Math.random() * 1.4; vel[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
      };
      for (let i = 0; i < N; i++) { spawn(i); pos[i * 3 + 1] -= Math.random(); }
      const sprayGeo = new THREE.BufferGeometry();
      sprayGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      const sprayMat = new THREE.PointsMaterial({ size: 0.05, transparent: true, opacity: 0.8, depthWrite: false });
      materials.push(sprayMat);
      scene.add(new THREE.Points(sprayGeo, sprayMat));

      // Your line: marked on the glass at the level the vault holds, with the gauge post.
      const lineMat = new THREE.MeshBasicMaterial();
      const postMat = new THREE.MeshStandardMaterial({ roughness: 0.5 });
      const brass = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.7 });
      materials.push(lineMat, postMat, brass);
      add(new THREE.BoxGeometry(W - WALL + 0.2, 0.035, 0.02), lineMat, (-W + CREST_X - WALL) / 2, UP_Y, D + 0.02);
      add(new THREE.CylinderGeometry(0.06, 0.06, UP_Y - BOTTOM + 1.1, 16), postMat, -W + 1.1, (UP_Y + BOTTOM + 1.1) / 2, D - 0.3);
      add(new THREE.SphereGeometry(0.14, 24, 16), brass, -W + 1.1, UP_Y + 1.15, D - 0.3);
      for (let k = 0; k < 8; k++) add(new THREE.BoxGeometry(k % 2 ? 0.14 : 0.26, 0.022, 0.03), postMat, -W + 1.1 + (k % 2 ? 0.1 : 0.16), UP_Y + 0.8 - k * 0.45, D - 0.3);

      scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.2));
      const sun = new THREE.DirectionalLight(0xffffff, 1.5);
      sun.position.set(-5, 9, 7);
      scene.add(sun);

      const applyTheme = () => {
        const dark = getComputedStyle(document.documentElement).colorScheme.includes("dark");
        col.uShallow.value.set(dark ? "#2f8c88" : "#8fc3cc");
        col.uDeep.value.set(dark ? "#06262c" : "#2f6573");
        col.uFoam.value.set(dark ? "#c9ece6" : "#ffffff");
        col.uSky.value.set(css("--page", "#f6f8f7"));
        stone.color.set(dark ? "#1d3036" : css("--deep", "#0f2f3a"));
        back.color.set(dark ? "#0f1c1f" : "#dde7e7");
        postMat.color.set(dark ? "#a9bcc0" : css("--deep", "#0f2f3a"));
        brass.color.set(css("--brass", "#b07d24"));
        lineMat.color.set(css("--teal", "#0b5c55"));
        sprayMat.color.copy(col.uFoam.value);
      };
      applyTheme();
      const themeWatch = new MutationObserver(() => { applyTheme(); if (still) draw(); });
      themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const onScheme = () => { applyTheme(); if (still) draw(); };
      mq.addEventListener("change", onScheme);

      // Fit the whole tank to the width on any screen.
      const home = new THREE.Vector3();
      const resize = () => {
        const w = host.clientWidth;
        const narrow = w < 700;
        const h = narrow ? Math.round(w * 0.62) : Math.max(330, Math.min(540, Math.round(w * 0.36)));
        renderer.setSize(w, h);
        camera.aspect = w / h;
        const hfov = 2 * Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
        const dist = (W + 0.6) / Math.tan(hfov / 2) + D;
        home.set(0, narrow ? 2.2 : 1.7, dist);
        look.set(0, narrow ? -1.35 : -1.05, 0);
        camera.updateProjectionMatrix();
        if (still) draw();
      };

      // Interaction: lean with the pointer; ripples where it crosses the water.
      const pointer = new THREE.Vector2(), lean = new THREE.Vector2();
      const ray = new THREE.Raycaster();
      const upPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -UP_Y), downPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -DOWN_Y);
      const hit = new THREE.Vector3();
      let last = 0, lastX = 99, lastZ = 99, bump = 0;
      const addRipple = (x: number, z: number, s: number) => {
        rippleVecs[next].set(x, z, uTime.value, s);
        ripples.set([x, z, uTime.value, s], next * 4);
        next = (next + 1) % RIPPLES;
      };
      const waterAt = (e: PointerEvent) => {
        const r = renderer.domElement.getBoundingClientRect();
        pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(pointer, camera);
        const inZ = () => Math.abs(hit.z) < D + 0.6;
        if (ray.ray.intersectPlane(upPlane, hit) && hit.x > -W && hit.x < CREST_X - WALL && inZ()) return { x: hit.x, z: Math.min(hit.z, D) };
        if (ray.ray.intersectPlane(downPlane, hit) && hit.x > CREST_X + WALL && hit.x < W && inZ()) return { x: hit.x, z: Math.min(hit.z, D) };
        return null;
      };
      const onMove = (e: PointerEvent) => {
        const p = waterAt(e);
        renderer.domElement.style.cursor = p ? "pointer" : "default";
        if (!p || still) return;
        const now = performance.now();
        if (now - last > 100 && Math.hypot(p.x - lastX, p.z - lastZ) > 0.35) { addRipple(p.x, p.z, 0.045); last = now; lastX = p.x; lastZ = p.z; }
      };
      const onDown = (e: PointerEvent) => {
        setTouched(true);
        const p = waterAt(e);
        if (!p || still) return;
        addRipple(p.x, p.z, 0.16);
        if (Math.abs(p.x - waitX) < 2.2) bump = 1;
      };
      const onLeave = () => pointer.set(0, 0);
      renderer.domElement.addEventListener("pointermove", onMove);
      renderer.domElement.addEventListener("pointerdown", onDown);
      renderer.domElement.addEventListener("pointerleave", onLeave);

      // Page elements that ride the water: projected from the scene each frame.
      const v = new THREE.Vector3();
      const place = (el: HTMLDivElement | null, x: number, y: number, z: number, rot = 0, opacity = 1, below = false) => {
        if (!el) return;
        v.set(x, y, z).project(camera);
        const r = renderer.domElement;
        el.style.transform = `translate(-50%, ${below ? "0%" : "-100%"}) translate(${((v.x + 1) / 2) * r.clientWidth}px, ${((1 - v.y) / 2) * r.clientHeight}px) rotate(${rot}rad)`;
        el.style.opacity = String(opacity);
      };

      let visible = true;
      const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; });
      io.observe(host);
      const clock = new THREE.Clock();
      let raf = 0;
      let waitX = -4;
      const draw = () => {
        const t = uTime.value;
        lean.lerp(pointer, still ? 1 : 0.05);
        camera.position.set(home.x + lean.x * 1.4, home.y + lean.y * 0.5, home.z);
        camera.lookAt(look);
        bump *= 0.96;
        // The story, on a loop: Northwind's bill is checked at the weir and goes over;
        // an unknown payee's bill is stopped there and waits for you.
        const CYCLE = 13;
        const c = still ? 6.5 : t % CYCLE;
        const ease = (a: number) => a * a * (3 - 2 * a);
        const span = (a: number, b: number) => Math.min(1, Math.max(0, (c - a) / (b - a)));
        const z = D - 0.45;
        const nar = renderer.domElement.clientWidth < 700;
        // Bill A: Northwind Hosting, 4 USD.
        const a = tags.current.paid;
        let ax: number, ay: number, aop = 1;
        if (c < 3.2) { ax = -6.2 + 5.4 * ease(span(0, 3.2)); ay = UP_Y + 0.12 + waveHeight(ax, z, t, ripples, 0) * 2; aop = span(0, 0.6); }
        else if (c < 4.8) { ax = -0.8; ay = UP_Y + 0.12 + waveHeight(ax, z, t, ripples, 0) * 2; }
        else if (c < 5.8) { const s2 = ease(span(4.8, 5.8)); ax = -0.8 + (CREST_X + 1.6 + 0.8) * s2; ay = UP_Y + 0.12 - (UP_Y - DOWN_Y) * s2 * s2; }
        else { ax = CREST_X + 1.6 + 4.2 * span(5.8, 11.5); ay = DOWN_Y + 0.12 + waveHeight(ax, z, t, ripples, 0.07) * 2; aop = 1 - span(11, 12); }
        if (a) a.dataset.stage = c < 3.4 ? "0" : c < 4.0 ? "1" : c < 5.8 ? "2" : "3";
        place(a, ax, ay, z, Math.sin(t * 1.3) * 0.03, aop);
        // Bill B: an unknown payee, stopped at the weir.
        waitX = -7 + (nar ? 1.6 : 5.2) * ease(span(3, 7));
        const b = tags.current.waiting;
        if (b) b.dataset.stage = c < 7.2 ? "0" : "1";
        place(b, waitX, UP_Y + 0.12 + waveHeight(waitX, z - 0.6, t, ripples, 0) * 2.2, z - 0.6,
          Math.sin(t * 1.1) * 0.03 + Math.sin(t * 8) * 0.12 * bump, still ? 1 : Math.min(span(3, 3.6), 1 - span(12.2, 12.9)));
        place(tags.current.line, -W + (nar ? 3.6 : 2.4), UP_Y - 0.08, D + 0.02, 0, 1, true);
        renderer.render(scene, camera);
      };
      const frame = () => {
        raf = requestAnimationFrame(frame);
        const dt = Math.min(clock.getDelta(), 0.05);
        if (!visible || document.hidden) return;
        uTime.value += dt;
        for (let i = 0; i < N; i++) {
          vel[i * 3 + 1] -= 4 * dt;
          pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
          if (pos[i * 3 + 1] < DOWN_Y - 0.05) spawn(i);
        }
        if (N) sprayGeo.attributes.position.needsUpdate = true;
        draw();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(host);
      resize();
      uTime.value = 2.3;
      if (still) draw(); else frame();

      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect(); io.disconnect(); themeWatch.disconnect();
        mq.removeEventListener("change", onScheme);
        renderer.domElement.removeEventListener("pointermove", onMove);
        renderer.domElement.removeEventListener("pointerdown", onDown);
        renderer.domElement.removeEventListener("pointerleave", onLeave);
        scene.traverse((o) => { (o as T.Mesh).geometry?.dispose(); });
        for (const m of materials) m.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })().catch(() => setFailed(true));
    return () => { disposed = true; cleanup(); };
  }, []);

  if (failed) return <>{fallback}</>;
  return (
    <div className="water3d" ref={box}>
      <div className="w-bill" ref={(el) => { tags.current.paid = el; }}>
        <b>Northwind Hosting · 4 USDC</b>
        <span className="ck c1">✓ Approved payee</span>
        <span className="ck c2">✓ Under your line</span>
        <span className="done">Paid alone</span>
      </div>
      <div className="w-bill hold" ref={(el) => { tags.current.waiting = el; }}>
        <b>Unknown payee · 9 USDC</b>
        <span className="ck no">✕ Not an approved payee</span>
        <span className="done">Refused at the weir</span>
      </div>
      <div className="w-tag line" ref={(el) => { tags.current.line = el; }}>Your line · 10 USDC a payment</div>
      <p className={`water-hint${touched ? " gone" : ""}`} aria-hidden="true">Touch the water</p>
    </div>
  );
}
