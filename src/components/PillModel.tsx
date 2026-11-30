import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { DoseForm } from '../lib/lab';

export interface PillProps {
  form: DoseForm;
  /** Colour of the product itself (mix of its compounds and excipients). */
  color: string;
  /** Tablet coating, capsule cap or vial cap colour. */
  coat?: string;
  /** Text printed on the vial label. */
  label?: string;
  height?: number;
}

type Model = { group: THREE.Group; floor: number; apply: (p: PillProps) => void; dispose: () => void };

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d') };
};

/** Pressed-powder look: base colour with fine light and dark specks. */
function paintSpeckle(g: CanvasRenderingContext2D, size: number, base: string, seed = 1) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < size * 9; i++) {
    const shade = rnd() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${shade},${shade},${shade},${rnd() * 0.08})`;
    const r = 0.6 + rnd() * 1.6;
    g.fillRect(rnd() * size, rnd() * size, r, r);
  }
}

/** Height map for the tablet face: an embossed "BP" mark (the score line is carved in the geometry). */
function tabletBump(): THREE.CanvasTexture | null {
  const { c, g } = canvas(512, 512);
  if (!g) return null;
  g.fillStyle = '#808080';
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#d0d0d0';
  g.font = 'bold 72px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('BP', 150, 256);
  const t = new THREE.CanvasTexture(c);
  return t;
}

/** Planar UVs from above, so face textures (score line, mark, specks) lie flat across the tablet. */
function planarUV(geo: THREE.BufferGeometry, r: number) {
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / (2 * r) + 0.5;
    uv[i * 2 + 1] = pos.getZ(i) / (2 * r) + 0.5;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function tablet(): Model {
  const R = 1.5;
  const band = 0.42;
  const cup = 0.34;
  const edge = 0.09;
  const prof: THREE.Vector2[] = [];
  const faceR = R - edge;
  for (let k = 0; k <= 48; k++) {
    const r = (k / 48) * faceR;
    prof.push(new THREE.Vector2(r, band / 2 + cup * (1 - (r / faceR) ** 2)));
  }
  for (let k = 1; k <= 10; k++) {
    const a = (k / 10) * (Math.PI / 2);
    prof.push(new THREE.Vector2(faceR + edge * Math.sin(a), band / 2 - edge * (1 - Math.cos(a))));
  }
  const top = prof.slice();
  const full = [...top, ...top.reverse().map((v) => new THREE.Vector2(v.x, -v.y))];
  const geo = new THREE.LatheGeometry(full, 512);
  // Carve the score line: a V-shaped groove across both faces.
  const pos = geo.attributes.position;
  const half = 0.075;
  const depth = 0.07;
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(pos.getX(i));
    const y = pos.getY(i);
    if (x < half && Math.abs(y) > band / 2 - 0.01) {
      const d = depth * (1 - x / half);
      pos.setY(i, y > 0 ? y - d : y + d);
    }
  }
  geo.computeVertexNormals();
  planarUV(geo, R);
  const { c, g } = canvas(512, 512);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = tabletBump();
  const mat = new THREE.MeshPhysicalMaterial({ map, bumpMap: bump, bumpScale: 3, roughness: 0.8, sheen: 0.3, sheenRoughness: 0.9, sheenColor: new THREE.Color('#ffffff') });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.rotation.set(0.12, 0.5, 0);
  const group = new THREE.Group();
  group.add(mesh);
  group.position.y = band / 2 + cup + 0.12;
  return {
    group,
    floor: 0,
    apply: (q) => {
      const coated = Boolean(q.coat);
      if (g) paintSpeckle(g, 512, coated ? q.coat! : q.color);
      map.needsUpdate = true;
      mat.roughness = coated ? 0.3 : 0.8;
      mat.clearcoat = coated ? 0.6 : 0;
      mat.sheen = coated ? 0 : 0.3;
      mat.bumpScale = coated ? 1.5 : 3;
    },
    dispose: () => {
      geo.dispose();
      map.dispose();
      bump?.dispose();
      mat.dispose();
    },
  };
}

function capsule(): Model {
  const group = new THREE.Group();
  const r = 0.56;
  const bodyMat = new THREE.MeshPhysicalMaterial({ roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.12 });
  const capMat = new THREE.MeshPhysicalMaterial({ roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.1 });
  const bodyGeo = new THREE.CapsuleGeometry(r, 1.1, 16, 64);
  const capGeo = new THREE.CapsuleGeometry(r + 0.025, 0.95, 16, 64);
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  const cap = new THREE.Mesh(capGeo, capMat);
  body.position.y = -0.42;
  cap.position.y = 0.5;
  const seamGeo = new THREE.TorusGeometry(r + 0.024, 0.012, 8, 96);
  const seam = new THREE.Mesh(seamGeo, new THREE.MeshStandardMaterial({ color: 0x000000, transparent: true, opacity: 0.25 }));
  seam.rotation.x = Math.PI / 2;
  seam.position.y = 0.5 - 0.95 / 2 + 0.02;
  const inner = new THREE.Group();
  inner.add(body, cap, seam);
  [body, cap].forEach((m) => (m.castShadow = true));
  inner.rotation.z = Math.PI / 2;
  inner.rotation.y = 0.5;
  group.add(inner);
  group.position.y = r + 0.03;
  return {
    group,
    floor: 0,
    apply: (q) => {
      bodyMat.color.set(q.color);
      capMat.color.set(q.coat ?? new THREE.Color(q.color).multiplyScalar(0.82).getStyle());
    },
    dispose: () => {
      [bodyGeo, capGeo, seamGeo].forEach((x) => x.dispose());
      [bodyMat, capMat, seam.material as THREE.Material].forEach((x) => x.dispose());
    },
  };
}

function powder(): Model {
  const group = new THREE.Group();
  // Shallow glass watch dish.
  const dishProf = Array.from({ length: 20 }, (_, k) => {
    const r = (k / 19) * 2;
    return new THREE.Vector2(r, 0.06 + 0.08 * (r / 2) ** 2);
  });
  const dishGeo = new THREE.LatheGeometry(dishProf, 96);
  const dishMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 0.9, roughness: 0.08, thickness: 0.1, side: THREE.DoubleSide, transparent: true, opacity: 0.6 });
  const dish = new THREE.Mesh(dishGeo, dishMat);
  dish.receiveShadow = true;
  // Heap: smooth bell profile with a little noise so it reads as loose powder.
  const heapProf = Array.from({ length: 40 }, (_, k) => {
    const r = (k / 39) * 1.45;
    return new THREE.Vector2(r, 0.08 + 0.8 * Math.exp(-((r / 0.75) ** 2)));
  }).reverse();
  const heapGeo = new THREE.LatheGeometry(heapProf, 128);
  const pos = heapGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + (Math.sin(pos.getX(i) * 23) * Math.cos(pos.getZ(i) * 19)) * 0.015);
  heapGeo.computeVertexNormals();
  planarUV(heapGeo, 1.45);
  const { c, g } = canvas(512, 512);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const heapMat = new THREE.MeshStandardMaterial({ map, roughness: 1 });
  const heap = new THREE.Mesh(heapGeo, heapMat);
  heap.castShadow = true;
  const grainGeo = new THREE.IcosahedronGeometry(0.03, 0);
  const grainMat = new THREE.MeshStandardMaterial({ roughness: 1 });
  const grains = new THREE.InstancedMesh(grainGeo, grainMat, 500);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 500; i++) {
    const r = 1.2 + Math.random() ** 2 * 0.7;
    const a = Math.random() * Math.PI * 2;
    const s = 0.6 + Math.random() * 0.9;
    m.compose(new THREE.Vector3(Math.cos(a) * r, 0.1 + 0.08 * (r / 2) ** 2, Math.sin(a) * r), new THREE.Quaternion().random(), new THREE.Vector3(s, s, s));
    grains.setMatrixAt(i, m);
  }
  group.add(dish, heap, grains);
  return {
    group,
    floor: 0,
    apply: (q) => {
      if (g) paintSpeckle(g, 512, q.color, 7);
      map.needsUpdate = true;
      grainMat.color.set(q.color);
    },
    dispose: () => {
      [dishGeo, heapGeo, grainGeo].forEach((x) => x.dispose());
      [dishMat, heapMat, grainMat].forEach((x) => x.dispose());
      map.dispose();
    },
  };
}

function vial(): Model {
  const group = new THREE.Group();
  const prof = [
    [0, -1.1], [0.62, -1.1], [0.7, -1.06], [0.72, -0.98], [0.72, 0.72], [0.7, 0.86], [0.6, 0.98], [0.42, 1.06], [0.36, 1.12], [0.36, 1.22], [0.44, 1.26], [0.44, 1.34],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const glassGeo = new THREE.LatheGeometry(prof, 96);
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, thickness: 0.08, ior: 1.5, roughness: 0.03, transparent: true, side: THREE.DoubleSide });
  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.castShadow = true;
  const liquidGeo = new THREE.CylinderGeometry(0.67, 0.67, 1.3, 96);
  const liquidMat = new THREE.MeshPhysicalMaterial({ transmission: 0.15, thickness: 0.6, roughness: 0.1, ior: 1.33, transparent: true, opacity: 0.95 });
  const liquid = new THREE.Mesh(liquidGeo, liquidMat);
  liquid.position.y = -1.06 + 0.65;
  const crimpGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.22, 64);
  const crimp = new THREE.Mesh(crimpGeo, new THREE.MeshStandardMaterial({ color: 0xc9cdd4, metalness: 1, roughness: 0.28 }));
  crimp.position.y = 1.4;
  const flipGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.12, 64);
  const flipMat = new THREE.MeshStandardMaterial({ roughness: 0.45 });
  const flip = new THREE.Mesh(flipGeo, flipMat);
  flip.position.y = 1.57;
  const { c, g } = canvas(1024, 320);
  const labelTex = new THREE.CanvasTexture(c);
  labelTex.colorSpace = THREE.SRGBColorSpace;
  const labelGeo = new THREE.CylinderGeometry(0.735, 0.735, 0.85, 96, 1, true, -Math.PI * 0.55, Math.PI * 1.1);
  const labelMat = new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.65, side: THREE.DoubleSide });
  const label = new THREE.Mesh(labelGeo, labelMat);
  label.position.y = 0.08;
  group.add(liquid, glass, label, crimp, flip);
  group.position.y = 1.1;
  return {
    group,
    floor: 0,
    apply: (q) => {
      const col = new THREE.Color(q.color);
      liquidMat.color.copy(col);
      liquidMat.attenuationColor = col;
      liquidMat.attenuationDistance = 2.5;
      liquidMat.emissive.copy(col).multiplyScalar(0.18);
      flipMat.color.set(q.coat ?? '#d9453c');
      if (g) {
        g.fillStyle = '#fbfbf9';
        g.fillRect(0, 0, 1024, 320);
        g.fillStyle = '#0fa596';
        g.fillRect(0, 0, 1024, 30);
        g.fillStyle = '#10202a';
        g.font = '600 60px system-ui, sans-serif';
        g.textAlign = 'center';
        g.fillText((q.label ?? 'BioPulse Lab').slice(0, 28), 512, 150);
        g.font = '38px system-ui, sans-serif';
        g.fillStyle = '#5b6670';
        g.fillText('For education only · not for use', 512, 230);
        labelTex.needsUpdate = true;
      }
    },
    dispose: () => {
      [glassGeo, liquidGeo, crimpGeo, flipGeo, labelGeo].forEach((x) => x.dispose());
      [glassMat, liquidMat, flipMat, labelMat, crimp.material as THREE.Material].forEach((x) => x.dispose());
      labelTex.dispose();
    },
  };
}

const BUILD: Record<DoseForm, () => Model> = { tablet, capsule, powder, injection: vial };

/** Interactive studio render: drag to turn. Only loaded on Drug Lab pages. */
export default function PillModel(p: PillProps) {
  const host = useRef<HTMLDivElement>(null);
  const model = useRef<Model | null>(null);
  const pop = useRef(0);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.7;

    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(4.5, 5, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.radius = 6;
    key.shadow.camera.left = key.shadow.camera.bottom = -4;
    key.shadow.camera.right = key.shadow.camera.top = 4;
    const rim = new THREE.DirectionalLight(0x9fd8ff, 1.1);
    rim.position.set(-4, 3, -5);
    scene.add(key, rim, new THREE.HemisphereLight(0xffffff, 0x1b2a3a, 0.45));

    const floorGeo = new THREE.PlaneGeometry(14, 14);
    const floor = new THREE.Mesh(floorGeo, new THREE.ShadowMaterial({ opacity: 0.32 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const m = BUILD[p.form]();
    m.apply(p);
    scene.add(m.group);
    model.current = m;

    const tall = p.form === 'injection';
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
    camera.position.set(0, tall ? 3.2 : 4.4, tall ? 7.4 : 5.6);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, tall ? 1.1 : 0.35, 0);
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    // Always look from above, so a tablet never turns edge-on into a thin sliver.
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = tall ? 1.45 : 1.15;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    controls.autoRotate = !still;
    controls.autoRotateSpeed = 1.1;
    controls.addEventListener('start', () => (controls.autoRotate = false));

    const size = () => {
      const w = el.clientWidth || 300;
      const h = p.height ?? 300;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);

    // Entrance: rise and scale in over 300 ms (ease-out).
    const born = performance.now();
    const baseY = m.group.position.y;
    let raf = 0;
    const loop = (now: number) => {
      const k = Math.min(1, (now - born) / 300);
      const e = still ? 1 : 1 - (1 - k) ** 3;
      const popK = pop.current ? Math.min(1, (now - pop.current) / 200) : 1;
      const s = (0.88 + 0.12 * e) * (popK < 1 ? 0.97 + 0.03 * (1 - (1 - popK) ** 3) : 1);
      m.group.scale.setScalar(s);
      m.group.position.y = baseY + (1 - e) * 0.25;
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      m.dispose();
      model.current = null;
      floorGeo.dispose();
      (floor.material as THREE.Material).dispose();
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.form, p.height]);

  // Colour, coat or label changes update the materials in place (no flash), with a small pop.
  useEffect(() => {
    if (!model.current) return;
    model.current.apply(p);
    pop.current = performance.now();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.color, p.coat, p.label]);

  return <div ref={host} className="w-full cursor-grab active:cursor-grabbing" style={{ height: p.height ?? 300 }} role="img" aria-label={`3D model of the ${p.form}. Drag to turn it.`} />;
}
