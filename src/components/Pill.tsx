import { Component, lazy, Suspense, type ReactNode } from 'react';
import type { PillProps } from './PillModel';

const PillModel = lazy(() => import('./PillModel'));

function hasWebGL(): boolean {
  try {
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Flat drawing used while the 3D model loads, or on devices without 3D graphics. */
export function PillFlat({ form, color, coat, height = 280 }: PillProps) {
  const id = `g${form}${color.slice(1)}${(coat ?? '').slice(1)}`;
  return (
    <svg viewBox="0 0 200 140" style={{ height }} className="mx-auto block w-full" role="img" aria-label={`Drawing of the ${form}`}>
      <defs>
        <radialGradient id={id} cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="0.5" stopColor={coat && form === 'tablet' ? coat : color} />
          <stop offset="1" stopColor={coat && form === 'tablet' ? coat : color} stopOpacity="0.85" />
        </radialGradient>
      </defs>
      {form === 'tablet' && (
        <>
          <ellipse cx="100" cy="78" rx="62" ry="30" fill="#000" opacity="0.15" />
          <ellipse cx="100" cy="70" rx="62" ry="30" fill={`url(#${id})`} stroke="#0003" />
          <line x1="58" y1="70" x2="142" y2="70" stroke="#0002" strokeWidth="3" />
        </>
      )}
      {form === 'capsule' && (
        <g transform="rotate(-25 100 70)">
          <rect x="40" y="52" width="70" height="36" rx="18" fill={coat ?? color} />
          <rect x="95" y="53" width="65" height="34" rx="17" fill={`url(#${id})`} />
        </g>
      )}
      {form === 'powder' && (
        <>
          <ellipse cx="100" cy="100" rx="80" ry="18" fill="#eef1f4" />
          <path d="M45 98 Q100 30 155 98 Z" fill={`url(#${id})`} />
        </>
      )}
      {form === 'injection' && (
        <>
          <rect x="78" y="10" width="44" height="14" rx="3" fill={coat ?? '#d9453c'} />
          <rect x="82" y="22" width="36" height="12" fill="#c3c7cf" />
          <rect x="70" y="34" width="60" height="96" rx="8" fill="#ffffff22" stroke="#ffffff66" />
          <rect x="73" y="70" width="54" height="57" rx="6" fill={color} opacity="0.75" />
        </>
      )}
    </svg>
  );
}

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** 3D model when the device supports it, otherwise a flat drawing in the same colours. */
export function Pill(p: PillProps) {
  const flat = <PillFlat {...p} />;
  if (!hasWebGL()) return flat;
  return (
    <Boundary fallback={flat}>
      <Suspense fallback={flat}>
        <PillModel {...p} />
      </Suspense>
    </Boundary>
  );
}
