import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { DoseForm } from '../lib/lab';

export interface PillProps {
  form: DoseForm;
  /** Colour of the product itself (mix of its compounds and excipients). */
  color: string;
  /** Tablet coating or capsule cap colour. */
  coat?: string;
  /** Text printed on the vial label. */
  label?: string;
  height?: number;
}

/** Fine speckles like real pressed powder, so an uncoated tablet does not look like plastic. */
function speckle(base: string): THREE.CanvasTexture | null {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2200; i++) {
    const shade = Math.random() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${shade},${shade},${shade},${Math.random() * 0.09})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function labelTexture(text: string): THREE.CanvasTexture | null {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#0fa596';
  g.fillRect(0, 0, 1024, 26);
  g.fillStyle = '#10202a';
  g.font = '600 54px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText(text.slice(0, 30), 512, 130);
  g.font = '36px system-ui, sans-serif';
  g.fillStyle = '#56616b';
  g.fillText('For education only · not for use', 512, 200);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function build(p: PillProps): THREE.Group {
  const g = new THREE.Group();
  const col = new THREE.Color(p.color);
  if (p.form === 'tablet') {
    const pts = [
      [0, 0.34], [0.7, 0.32], [1.15, 0.28], [1.38, 0.21], [1.5, 0.11], [1.52, 0], [1.5, -0.11], [1.38, -0.21], [1.15, -0.28], [0.7, -0.32], [0, -0.34],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const coated = Boolean(p.coat);
    const mat = new THREE.MeshStandardMaterial({ color: coated ? new THREE.Color(p.coat) : 0xffffff, map: coated ? null : speckle(p.color), roughness: coated ? 0.32 : 0.88 });
    const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 96), mat);
    g.add(body);
    const score = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.04, 0.07), new THREE.MeshStandardMaterial({ color: (coated ? new THREE.Color(p.coat) : col).clone().multiplyScalar(0.72), roughness: 0.9 }));
    score.position.y = 0.33;
    g.add(score);
    g.rotation.x = 0.55;
  } else if (p.form === 'capsule') {
    const capCol = new THREE.Color(p.coat ?? p.color).multiplyScalar(p.coat ? 1 : 0.85);
    const cap = new THREE.Mesh(new THREE.CapsuleGeometry(0.58, 1.0, 12, 48), new THREE.MeshPhysicalMaterial({ color: capCol, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.15 }));
    cap.position.y = 0.6;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 1.0, 12, 48), new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.2 }));
    body.position.y = -0.45;
    g.add(cap, body);
    g.rotation.z = 1.15;
    g.rotation.x = 0.35;
  } else if (p.form === 'powder') {
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.7, 0.14, 64), new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.25 }));
    dish.position.y = -0.08;
    const pile = new THREE.Mesh(new THREE.ConeGeometry(1.25, 0.75, 64, 1, true), new THREE.MeshStandardMaterial({ color: col, roughness: 1, side: THREE.DoubleSide }));
    pile.position.y = 0.37;
    g.add(dish, pile);
    const grain = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 6, 6), new THREE.MeshStandardMaterial({ color: col, roughness: 1 }), 700);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 700; i++) {
      const r = Math.sqrt(Math.random()) * 1.6;
      const a = Math.random() * Math.PI * 2;
      const h = Math.max(0, 0.75 * (1 - r / 1.25));
      m.setPosition(Math.cos(a) * r, h + 0.02, Math.sin(a) * r);
      grain.setMatrixAt(i, m);
    }
    g.add(grain);
    g.rotation.x = 0.35;
  } else {
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 2.1, 64, 1, true), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, thickness: 0.15, roughness: 0.04, transparent: true, opacity: 0.32, side: THREE.DoubleSide }));
    const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 1.35, 64), new THREE.MeshPhysicalMaterial({ color: col, transparent: true, opacity: 0.72, roughness: 0.1, transmission: 0.3 }));
    liquid.position.y = -0.35;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.06, 64), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.4 }));
    base.position.y = -1.05;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 48), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }));
    neck.position.y = 1.2;
    const crimp = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.28, 48), new THREE.MeshStandardMaterial({ color: 0xc3c7cf, metalness: 1, roughness: 0.3 }));
    crimp.position.y = 1.45;
    const flip = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.14, 48), new THREE.MeshStandardMaterial({ color: new THREE.Color(p.coat ?? '#d9453c'), roughness: 0.5 }));
    flip.position.y = 1.65;
    g.add(glass, liquid, base, neck, crimp, flip);
    const tex = p.label ? labelTexture(p.label) : null;
    if (tex) {
      const label = new THREE.Mesh(new THREE.CylinderGeometry(0.735, 0.735, 0.8, 64, 1, true, Math.PI * 0.15, Math.PI * 1.1), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, side: THREE.DoubleSide }));
      label.position.y = 0.15;
      g.add(label);
    }
    g.rotation.x = 0.12;
  }
  return g;
}

/** Interactive 3D model: drag to turn it. Only loaded on Drug Lab pages. */
export default function PillModel(p: PillProps) {
  const host = useRef<HTMLDivElement>(null);
  const key = `${p.form}|${p.color}|${p.coat}|${p.label}`;
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x223344, 0.8));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(3, 5, 4);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    camera.position.set(0, 1.6, p.form === 'injection' ? 7.2 : 6);
    const obj = build(p);
    scene.add(obj);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.autoRotate = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    controls.autoRotateSpeed = 2.2;
    const size = () => {
      const w = el.clientWidth || 300;
      const h = p.height ?? 280;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);
    let raf = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      obj.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        mats.forEach((mt) => {
          (mt as THREE.MeshStandardMaterial).map?.dispose();
          mt.dispose();
        });
      });
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, p.height]);
  return <div ref={host} className="w-full cursor-grab active:cursor-grabbing" style={{ height: p.height ?? 280 }} role="img" aria-label={`3D model of the ${p.form}. Drag to turn it.`} />;
}
