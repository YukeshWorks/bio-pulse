import { useEffect, useMemo, useRef, useState } from 'react';
import type { DoseForm, Step } from '../lib/lab';

/**
 * Anatomical illustration of a medicine's route through the body. A particle in the compound's own
 * colour travels the real route (mouth → oesophagus → stomach → intestine → liver → heart → …),
 * leaving a trail; once it is in the blood, particles circulate through the vessels.
 */

type Pt = { x: number; y: number; at?: string };

/** Waypoints along the route; `at` marks where each journey step stops. */
export function routeFor(form: DoseForm): Pt[] {
  if (form === 'injection')
    return [
      { x: 193, y: 228, at: 'vein' },
      { x: 186, y: 172 },
      { x: 164, y: 112 },
      { x: 127, y: 131, at: 'blood' },
      { x: 121, y: 88 },
      { x: 120, y: 42, at: 'target' },
      { x: 112, y: 120 },
      { x: 104, y: 205, at: 'clear' },
    ];
  return [
    { x: 120, y: 66, at: 'mouth' },
    { x: 121, y: 104 },
    { x: 127, y: 152 },
    { x: 142, y: 181, at: 'stomach' },
    { x: 132, y: 214 },
    { x: 106, y: 222 },
    { x: 134, y: 236 },
    { x: 112, y: 250, at: 'gut' },
    { x: 101, y: 196 },
    { x: 104, y: 166, at: 'liver' },
    { x: 127, y: 131, at: 'blood' },
    { x: 121, y: 88 },
    { x: 120, y: 42, at: 'target' },
    { x: 112, y: 120 },
    { x: 104, y: 205, at: 'clear' },
  ];
}

/** Smooth Catmull-Rom curve through the waypoints; returns samples and the sample index of each stop. */
export function sampleRoute(pts: Pt[], perSegment = 24): { pts: { x: number; y: number }[]; stops: Record<string, number> } {
  const out: { x: number; y: number }[] = [];
  const stops: Record<string, number> = {};
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].at) stops[pts[i].at!] = out.length;
    if (i === pts.length - 1) {
      out.push({ x: pts[i].x, y: pts[i].y });
      break;
    }
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < perSegment; k++) {
      const t = k / perSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  return { pts: out, stops };
}

// Right half of the body outline; the left half is the same path mirrored.
const HALF =
  'M120 14C136 14 148 27 148 45C148 62 140 73 133 78L132 89C147 92 166 95 177 102C187 108 190 121 191 135L197 210C199 226 201 238 200 250C200 261 193 265 189 258L184 214L176 152L174 170C172 196 167 220 168 246C169 262 173 272 171 286L163 410C163 421 152 425 146 418L133 302L120 297Z';

const VESSELS = {
  up: 'M127 131C124 110 122 92 121 70C121 58 121 50 120 44',
  down: 'M127 131C122 170 120 210 120 260C120 280 116 296 112 312',
  arm: 'M127 131C146 112 168 106 180 120C186 150 190 190 194 232',
};

const ORGAN_LABEL: Record<string, string> = {
  mouth: 'Mouth',
  stomach: 'Stomach',
  intestine: 'Small intestine',
  liver: 'Liver',
  heart: 'Heart and blood',
  brain: 'Target cells',
  kidney: 'Kidneys',
  arm: 'Vein in the arm',
};

const reduced = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

export function BodyJourney({ form, steps, step, color, times }: { form: DoseForm; steps: Step[]; step: number; color: string; times: string[] }) {
  const { pts, stops } = useMemo(() => sampleRoute(routeFor(form)), [form]);
  const target = stops[steps[step]?.id] ?? 0;
  const [pos, setPos] = useState(target);
  const raf = useRef(0);
  const from = useRef(target);

  useEffect(() => {
    cancelAnimationFrame(raf.current);
    if (reduced()) {
      setPos(target);
      return;
    }
    const start = performance.now();
    const a = from.current;
    const dur = Math.min(1600, 300 + Math.abs(target - a) * 12);
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / dur);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; // ease-in-out
      const v = a + (target - a) * e;
      from.current = v;
      setPos(v);
      if (k < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [target]);

  const i = Math.max(0, Math.min(pts.length - 1, Math.round(pos)));
  const dot = pts[i];
  const trail = pts.slice(0, i + 1).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const where = steps[step]?.where ?? 'heart';
  const inBlood = step >= steps.findIndex((s) => s.id === 'blood');
  const clearing = steps[step]?.id === 'clear';
  const active = (k: string) => (where === k ? 'organ organ-on' : 'organ');
  const pc = color.toLowerCase() === '#f6f5ef' ? '#5eead4' : color;
  const label = ORGAN_LABEL[where];

  return (
    <figure className="relative mx-auto w-full max-w-[300px]">
      <svg viewBox="0 0 240 430" className="w-full" role="img" aria-label={`Now at: ${label}. ${times[step] ?? ''}`}>
        <defs>
          <linearGradient id="bj-skin" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1f3247" />
            <stop offset="1" stopColor="#132233" />
          </linearGradient>
          <filter id="bj-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3.5" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <radialGradient id="bj-dot">
            <stop offset="0" stopColor="#fff" />
            <stop offset="0.35" stopColor={pc} />
            <stop offset="1" stopColor={pc} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Body */}
        <g opacity="0.95">
          <path d={HALF} fill="url(#bj-skin)" />
          <path d={HALF} fill="url(#bj-skin)" transform="translate(240 0) scale(-1 1)" />
          <path d={HALF} fill="none" stroke="#2c4a66" strokeWidth="1" />
          <path d={HALF} fill="none" stroke="#2c4a66" strokeWidth="1" transform="translate(240 0) scale(-1 1)" />
        </g>

        {/* Vessels */}
        <g fill="none" strokeLinecap="round" opacity={inBlood ? 0.9 : 0.35} style={{ transition: 'opacity 300ms ease-out' }}>
          <path d={VESSELS.up} stroke="#d9546a" strokeWidth="2" />
          <path d={VESSELS.down} stroke="#d9546a" strokeWidth="2" />
          <path d={VESSELS.arm} stroke="#5b8de0" strokeWidth="1.6" />
          <path d="M120 44C110 60 108 100 112 120C110 150 104 180 104 205" stroke="#5b8de0" strokeWidth="1.2" />
        </g>

        {/* Organs */}
        <g>
          <g className={active('brain')}>
            <ellipse cx="120" cy="41" rx="19" ry="16" fill="#e9a3b8" />
            <path d="M106 38c4-6 8 2 12-4s9 3 13-2M105 46c5 3 9-4 14 1s9-3 15 1M120 26v30" fill="none" stroke="#b86d86" strokeWidth="1.2" />
          </g>
          <ellipse cx="120" cy="66" rx="5" ry="2.5" className={active('mouth')} fill="#e58a8a" />
          <path d="M120 69C121 100 124 140 130 168" fill="none" stroke="#d9a58e" strokeWidth="3" strokeLinecap="round" opacity="0.6" />
          <g opacity="0.35">
            <path d="M100 108c-10 6-14 28-12 48 2 10 12 12 18 6 4-12 4-38 2-50-2-6-6-6-8-4z" fill="#8fb3d9" />
            <path d="M140 108c10 6 14 28 12 48-2 10-12 12-18 6-4-12-4-38-2-50 2-6 6-6 8-4z" fill="#8fb3d9" />
          </g>
          <path className={active('heart')} d="M127 141c-11-7-17-13-17-20 0-5 4-9 9-9 3 0 6 2 8 5 2-3 5-5 8-5 5 0 9 4 9 9 0 7-6 13-17 20z" fill="#e05a6b" />
          <path className={active('liver')} d="M88 162c6-12 32-14 46-6 2 6-2 12-10 15-12 5-26 8-34 4-4-2-4-8-2-13z" fill="#b5544b" />
          <path className={active('stomach')} d="M136 165c14-6 24 8 20 22-4 13-20 18-28 9-3-4 2-6 6-8 6-3 8-9 4-14-3-4-6-7-2-9z" fill="#f0a37c" />
          <g className={active('kidney')}>
            <ellipse cx="104" cy="206" rx="6" ry="10" fill="#c35f6b" />
            <ellipse cx="137" cy="206" rx="6" ry="10" fill="#c35f6b" />
          </g>
          <path
            className={active('intestine')}
            d="M132 214c-28-6-40 4-26 8 18 5 34 6 28 14-6 7-30 2-28 10 2 8 26 3 24 10-2 6-20 4-22 2"
            fill="none"
            stroke="#eab07f"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* Route: faint full path, bright travelled trail */}
        <polyline points={pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} fill="none" stroke="#3b5878" strokeWidth="1" strokeDasharray="2 3" />
        <polyline points={trail} fill="none" stroke={pc} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" opacity="0.75" filter="url(#bj-glow)" />

        {/* Circulating particles once it is in the blood */}
        {inBlood && !reduced() && (
          <g opacity={clearing ? 0.35 : 0.9} style={{ transition: 'opacity 300ms ease-out' }}>
            {(['up', 'down', 'arm', 'up', 'down', 'arm'] as const).map((v, k) => (
              <circle key={k} r="2" fill={pc}>
                <animateMotion dur={`${2.4 + (k % 3) * 0.5}s`} begin={`${k * 0.4}s`} repeatCount="indefinite" path={VESSELS[v]} keyPoints={k % 2 ? '1;0' : '0;1'} keyTimes="0;1" calcMode="linear" />
              </circle>
            ))}
          </g>
        )}

        {/* The medicine itself */}
        <circle cx={dot.x} cy={dot.y} r="11" fill="url(#bj-dot)" opacity="0.8" />
        <circle cx={dot.x} cy={dot.y} r="4.2" fill={pc} stroke="#fff" strokeWidth="1.5" />
        {steps[step]?.id === 'target' && !reduced() && <circle cx={dot.x} cy={dot.y} r="6" fill="none" stroke={pc} strokeWidth="1.5" className="bj-ripple" />}
      </svg>
      <figcaption className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 whitespace-nowrap rounded-full border border-ink-500 bg-ink-900/90 px-3 py-1 text-xs text-fg shadow">
        <span className="font-semibold">{label}</span>
        {times[step] && <span className="text-fg-subtle"> · {times[step]}</span>}
      </figcaption>
    </figure>
  );
}
