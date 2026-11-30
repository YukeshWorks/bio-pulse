import { useSyncExternalStore } from 'react';
import type { DrugProps, SourcedText } from './compound';

/**
 * Drug Lab: design a virtual medicine from real compounds and see, as an educational model, how it
 * would behave in a body. Everything here is a teaching simulation built from public data
 * (PubChem) and textbook pharmacology. It is never a recipe or a dosing guide.
 */

export type DoseForm = 'tablet' | 'capsule' | 'powder' | 'injection';

export interface Active {
  name: string;
  cid: number;
  mg: number;
  /** Colour recorded for the pure compound, as a hex colour, and the words it came from. */
  color: string;
  colorText?: string;
  props: DrugProps;
}

export interface Formulation {
  id: string;
  name: string;
  form: DoseForm;
  actives: Active[];
  excipients: string[];
  /** Tablet film coat or capsule cap colour; undefined = uncoated / same as body. */
  coat?: string;
  /** Injection volume in mL. */
  volumeMl?: number;
  createdAt: string;
  updatedAt: string;
}

export const FORMS: { id: DoseForm; name: string; blurb: string }[] = [
  { id: 'tablet', name: 'Tablet', blurb: 'Pressed powder that breaks apart in the stomach' },
  { id: 'capsule', name: 'Capsule', blurb: 'Powder inside a gelatin or plant shell' },
  { id: 'powder', name: 'Powder', blurb: 'Sachet you mix with water and drink' },
  { id: 'injection', name: 'Injection', blurb: 'Sterile solution given straight into a vein' },
];

/** Common, real excipients (inactive ingredients) and why each is used. */
export const EXCIPIENTS: Record<DoseForm, { name: string; role: string; default: boolean }[]> = {
  tablet: [
    { name: 'Microcrystalline cellulose', role: 'Filler: bulks the tablet up to a size you can handle', default: true },
    { name: 'Croscarmellose sodium', role: 'Disintegrant: swells in water so the tablet breaks apart', default: true },
    { name: 'Magnesium stearate', role: 'Lubricant: stops powder sticking to the tablet press', default: true },
    { name: 'Povidone', role: 'Binder: holds the pressed powder together', default: false },
    { name: 'Hypromellose film coat', role: 'Coating: easier to swallow, masks taste, adds colour', default: false },
  ],
  capsule: [
    { name: 'Gelatin shell', role: 'Shell that dissolves in the stomach in a few minutes', default: true },
    { name: 'Microcrystalline cellulose', role: 'Filler: makes the dose fill the capsule evenly', default: true },
    { name: 'Colloidal silicon dioxide', role: 'Glidant: helps the powder flow into the capsule', default: true },
    { name: 'HPMC (vegetarian) shell', role: 'Plant-based shell instead of gelatin', default: false },
  ],
  powder: [
    { name: 'Mannitol', role: 'Filler and mild sweetener that dissolves quickly', default: true },
    { name: 'Citric acid', role: 'Flavour and helps some compounds dissolve', default: true },
    { name: 'Sucralose', role: 'Sweetener to mask a bitter taste', default: false },
  ],
  injection: [
    { name: 'Water for injection', role: 'Sterile, pyrogen-free water as the liquid', default: true },
    { name: 'Sodium chloride 0.9%', role: 'Makes the solution isotonic so it does not damage cells', default: true },
    { name: 'Polysorbate 80', role: 'Solubiliser for compounds that do not dissolve well in water', default: false },
  ],
};

export const defaultExcipients = (form: DoseForm) => EXCIPIENTS[form].filter((e) => e.default).map((e) => e.name);

// ---------------- Lipinski's Rule of Five ----------------

export interface Rule {
  id: string;
  label: string;
  limit: string;
  value?: number;
  pass?: boolean;
  why: string;
}

/**
 * Lipinski's Rule of Five (1997): a compound is likely to be absorbed when swallowed if it breaks
 * no more than one of these limits (all multiples of five, hence the name). Veber's two rules
 * (2002) are added because they also predict oral absorption.
 */
export function ruleOfFive(p: DrugProps): { rules: Rule[]; violations: number; unknown: number; verdict: 'likely' | 'borderline' | 'unlikely' | 'unknown' } {
  const r = (id: string, label: string, limit: string, value: number | undefined, max: number, why: string): Rule => ({ id, label, limit, value, pass: value === undefined ? undefined : value <= max, why });
  const rules = [
    r('mw', 'Molecular weight', '≤ 500 g/mol', p.mw, 500, 'Small molecules pass through the gut wall more easily.'),
    r('logp', 'Fat-solubility (XLogP)', '≤ 5', p.xlogp, 5, 'Too oily and it will not dissolve in gut fluid; it needs some fat-solubility to cross membranes.'),
    r('hbd', 'Hydrogen-bond donors', '≤ 5', p.hbd, 5, 'Each donor holds on to water, making it harder to leave the gut and enter cells.'),
    r('hba', 'Hydrogen-bond acceptors', '≤ 10', p.hba, 10, 'Same reason as donors: too many and it stays stuck in water.'),
  ];
  const veber = [
    r('tpsa', 'Polar surface area (Veber)', '≤ 140 Å²', p.tpsa, 140, 'A large polar surface slows passage through cell membranes.'),
    r('rotb', 'Rotatable bonds (Veber)', '≤ 10', p.rotb, 10, 'Very floppy molecules are absorbed less well.'),
  ];
  const known = rules.filter((x) => x.pass !== undefined);
  const violations = known.filter((x) => !x.pass).length;
  const unknown = rules.length - known.length;
  const verdict = known.length < 3 ? 'unknown' : violations === 0 ? 'likely' : violations === 1 ? 'borderline' : 'unlikely';
  return { rules: [...rules, ...veber], violations, unknown, verdict };
}

// ---------------- Colour ----------------

const PALETTE: [RegExp, string][] = [
  [/orange[\s-]*yellow|yellow[\s-]*orange/, '#f2a20f'],
  [/red[\s-]*brown|brownish[\s-]*red/, '#8f3a22'],
  [/yellow[\s-]*green|greenish[\s-]*yellow/, '#c4d22a'],
  [/off[\s-]*white|cream|ivory|beige/, '#efe6cf'],
  [/yellow/, '#f4cf1b'],
  [/orange/, '#ef7d1a'],
  [/crimson|scarlet|\bred/, '#c42b2b'],
  [/pink|rose/, '#ec8fb3'],
  [/violet|purple/, '#7b47a8'],
  [/blue/, '#2c6fd6'],
  [/green/, '#3a9e4d'],
  [/brown|tan\b/, '#8a5a2b'],
  [/black/, '#232323'],
  [/gr[ae]y/, '#9aa0a6'],
  [/white|colou?rless|clear/, '#f6f5ef'],
];

export const WHITE = '#f6f5ef';

/** Turn PubChem "Color/Form" text ("Orange-yellow, crystal powder") into a hex colour. */
export function colourFromText(texts: string[]): { hex: string; word?: string } {
  for (const t of texts) {
    const s = t.toLowerCase();
    for (const [re, hex] of PALETTE) {
      const m = re.exec(s);
      if (m) {
        const light = /(light|pale|faint)[\s-]*$/.test(s.slice(0, m.index));
        return { hex: light ? mix([{ hex, w: 1 }, { hex: WHITE, w: 1 }]) : hex, word: t.split(/[;,.]/)[0].trim().slice(0, 60) };
      }
    }
  }
  return { hex: WHITE };
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c: number[]) => `#${c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('')}`;

export function mix(parts: { hex: string; w: number }[]): string {
  const total = parts.reduce((s, p) => s + p.w, 0) || 1;
  const acc = [0, 0, 0];
  for (const p of parts) rgb(p.hex).forEach((v, i) => (acc[i] += (v * p.w) / total));
  return toHex(acc);
}

/**
 * The colour of the finished product. Coloured compounds are pigments: a little colours a lot, so
 * they count ten times their weight against the white excipients (curcumin turns a tablet yellow).
 */
export function productColour(f: Pick<Formulation, 'actives' | 'form'>): string {
  const activeMg = f.actives.reduce((s, a) => s + a.mg, 0);
  const filler = f.form === 'injection' ? 0 : Math.max(activeMg * 0.35, 80);
  const parts = f.actives.map((a) => ({ hex: a.color, w: a.mg * (a.color === WHITE ? 1 : 10) }));
  if (filler) parts.push({ hex: WHITE, w: filler });
  return parts.length ? mix(parts) : WHITE;
}

// ---------------- Real-life size ----------------

export interface Spec {
  totalMg: number;
  label: string;
  detail: string;
  warn?: string;
}

const CAPSULE_SIZES: [string, number][] = [['4', 120], ['3', 200], ['2', 270], ['1', 360], ['0', 500], ['00', 730], ['000', 1000]];

export function realSpec(f: Pick<Formulation, 'actives' | 'form' | 'volumeMl'>): Spec {
  const activeMg = f.actives.reduce((s, a) => s + a.mg, 0);
  if (f.form === 'injection') {
    const ml = f.volumeMl ?? 5;
    const conc = activeMg / ml;
    return { totalMg: activeMg, label: `${ml} mL vial`, detail: `${round(conc)} mg per mL`, warn: conc > 200 ? 'Very concentrated: most compounds will not dissolve this much in water.' : undefined };
  }
  const totalMg = Math.round(activeMg + Math.max(activeMg * 0.35, 80));
  if (f.form === 'tablet') {
    // Pressed powder ≈ 1.2 mg/mm³; a round tablet is about 0.4 times as thick as it is wide.
    const d = Math.cbrt(totalMg / 1.2 / 0.314);
    return { totalMg, label: `${round(d)} mm round tablet`, detail: `${totalMg} mg in total, about ${round(d * 0.4)} mm thick`, warn: totalMg > 1200 ? 'Larger than most tablets people can swallow comfortably; real products split this into two.' : undefined };
  }
  if (f.form === 'capsule') {
    const size = CAPSULE_SIZES.find(([, max]) => totalMg <= max);
    return { totalMg, label: size ? `Size ${size[0]} capsule` : 'Too big for one capsule', detail: `${totalMg} mg of fill`, warn: size ? undefined : 'Over 1000 mg does not fit the largest standard capsule (size 000); it would be split into two.' };
  }
  return { totalMg, label: `${(totalMg / 1000).toFixed(1)} g sachet`, detail: 'Mix with a glass of water (about 150 mL)' };
}

const round = (x: number) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10);

// ---------------- Pharmacology model (educational) ----------------

/** Read a half-life in hours from PubChem text ("approximately 5 hours", "2.5-4.5 hours"). */
export function parseHalfLife(texts: string[]): number | undefined {
  const re = /(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s*(hours?|hrs?|h\b|minutes?|mins?|days?)/i;
  const ordered = [...texts.filter((t) => /adult/i.test(t) && !/neonat|infant|premature/i.test(t.split(/adult/i)[0])), ...texts];
  for (const t of ordered) {
    const m = re.exec(t);
    if (!m) continue;
    const v = m[2] ? (Number(m[1]) + Number(m[2])) / 2 : Number(m[1]);
    const unit = m[3].toLowerCase();
    const h = unit.startsWith('d') ? v * 24 : unit.startsWith('m') ? v / 60 : v;
    if (h > 0.05 && h < 1000) return h;
  }
  return undefined;
}

/** Oral bioavailability from text: an explicit % if stated, otherwise "poor/low" wording. */
export function parseBioavailability(texts: string[]): { f: number; how: string } | undefined {
  for (const t of texts) {
    const m = /bioavailab\w*[^.%]{0,80}?(\d+(?:\.\d+)?)\s*%/i.exec(t);
    if (m && Number(m[1]) > 0 && Number(m[1]) <= 100) return { f: Number(m[1]) / 100, how: `${m[1]}% reported` };
  }
  for (const t of texts) if (/(poor|low|limited)\s+(oral\s+)?(bioavailab|absorption)|poorly absorbed/i.test(t)) return { f: 0.05, how: 'reported as poor' };
  for (const t of texts) if (/(well|rapidly|completely|readily)\s+absorbed/i.test(t)) return { f: 0.9, how: 'reported as well absorbed' };
  return undefined;
}

/** How fast each form releases the drug: absorption rate (per hour) and delay before it starts. */
const RELEASE: Record<DoseForm, { ka: number; lag: number }> = {
  injection: { ka: Infinity, lag: 0 },
  powder: { ka: 2.2, lag: 0.05 },
  capsule: { ka: 1.4, lag: 0.15 },
  tablet: { ka: 1.0, lag: 0.3 },
};

export interface PkInput {
  form: DoseForm;
  mg: number;
  halfLifeH?: number;
  bio?: { f: number; how: string };
  rule: ReturnType<typeof ruleOfFive>;
}

export interface PkResult {
  points: { t: number; c: number }[]; // c = % of this compound's own peak
  tmaxH: number;
  halfLifeH: number;
  halfLifeAssumed: boolean;
  f: number;
  fHow: string;
  absorbedMg: number;
  hoursAboveHalf: number;
  goneByH: number;
}

/**
 * One-compartment model with first-order absorption (the standard textbook model):
 *   C(t) ∝ F·ka/(ka−ke) · (e^(−ke·t) − e^(−ka·t)),  or e^(−ke·t) for an injection into a vein.
 * Shown as a share of the peak, because real blood levels depend on body size, food, genes and
 * the exact product, which a model like this cannot know.
 */
export function simulate(i: PkInput): PkResult {
  const halfLifeH = i.halfLifeH ?? 4;
  const ke = Math.LN2 / halfLifeH;
  const { ka, lag } = RELEASE[i.form];
  let f: number;
  let fHow: string;
  if (i.form === 'injection') {
    f = 1;
    fHow = 'all of it: an injection into a vein skips the gut and liver';
  } else if (i.bio) {
    ({ f, how: fHow } = i.bio);
  } else {
    f = i.rule.verdict === 'likely' ? 0.7 : i.rule.verdict === 'borderline' ? 0.45 : i.rule.verdict === 'unlikely' ? 0.15 : 0.5;
    if (i.rule.rules.find((r) => r.id === 'tpsa')?.pass === false) f *= 0.5;
    fHow = `estimated from the Rule of Five (${i.rule.verdict === 'unknown' ? 'not enough data' : `${i.rule.violations} rule${i.rule.violations === 1 ? '' : 's'} broken`})`;
  }
  const horizon = Math.min(72, Math.max(12, halfLifeH * 5 + lag));
  const steps = 120;
  const raw: { t: number; c: number }[] = [];
  for (let k = 0; k <= steps; k++) {
    const t = (horizon * k) / steps;
    const tt = t - lag;
    let c = 0;
    if (ka === Infinity) c = Math.exp(-ke * t);
    else if (tt > 0) c = Math.abs(ka - ke) < 1e-6 ? ka * tt * Math.exp(-ke * tt) : (ka / (ka - ke)) * (Math.exp(-ke * tt) - Math.exp(-ka * tt));
    raw.push({ t, c });
  }
  const peak = Math.max(...raw.map((p) => p.c)) || 1;
  const points = raw.map((p) => ({ t: Math.round(p.t * 100) / 100, c: Math.round((p.c / peak) * 1000) / 10 }));
  const tmaxH = points.reduce((best, p) => (p.c > best.c ? p : best), points[0]).t;
  const dt = horizon / steps;
  const hoursAboveHalf = points.filter((p) => p.c >= 50).length * dt;
  const goneByH = halfLifeH * 5 + (ka === Infinity ? 0 : lag + 3 / ka);
  return { points, tmaxH, halfLifeH, halfLifeAssumed: i.halfLifeH === undefined, f, fHow, absorbedMg: Math.round(i.mg * f * 10) / 10, hoursAboveHalf: round(hoursAboveHalf), goneByH: round(goneByH) };
}

/** The route through the body for each form; `heading` links a step to PubChem text for that step. */
export interface Step {
  id: string;
  title: string;
  where: string;
  text: string;
  heading?: 'Absorption, Distribution and Excretion' | 'Mechanism of Action' | 'Metabolism/Metabolites';
}

export function journey(form: DoseForm): Step[] {
  const swallow: Step[] = [
    { id: 'mouth', title: 'Swallowed', where: 'mouth', text: form === 'powder' ? 'The powder is stirred into water and drunk, so it is already dissolved.' : `The ${form} is swallowed with water and reaches the stomach in about 10 seconds.` },
    {
      id: 'stomach',
      title: form === 'tablet' ? 'Tablet breaks apart' : form === 'capsule' ? 'Shell dissolves' : 'Mixes with stomach fluid',
      where: 'stomach',
      text:
        form === 'tablet'
          ? 'The disintegrant swells with water and the tablet falls apart in roughly 5–30 minutes; the compound then has to dissolve.'
          : form === 'capsule'
            ? 'The shell softens and opens in about 5–15 minutes, releasing the powder inside.'
            : 'Already in solution, it passes on quickly; food in the stomach can slow this down.',
    },
    { id: 'gut', title: 'Absorbed in the small intestine', where: 'intestine', text: 'Most absorption happens here, through the gut wall into small blood vessels. This is the step the Rule of Five predicts.', heading: 'Absorption, Distribution and Excretion' },
    { id: 'liver', title: 'First pass through the liver', where: 'liver', text: 'Blood from the gut goes to the liver first, which can break down part of the dose before it reaches the rest of the body.', heading: 'Metabolism/Metabolites' },
  ];
  const iv: Step[] = [{ id: 'vein', title: 'Injected into a vein', where: 'arm', text: 'The whole dose enters the bloodstream at once: no gut, no first pass through the liver, effects can start within minutes.' }];
  return [
    ...(form === 'injection' ? iv : swallow),
    { id: 'blood', title: 'Carried around the body', where: 'heart', text: 'The heart pumps it everywhere in about a minute. Some binds to blood proteins; the free part reaches tissues.', heading: 'Absorption, Distribution and Excretion' },
    { id: 'target', title: 'Acts on its targets', where: 'brain', text: 'It binds to receptors, enzymes or other molecules. What it does is described by its mechanism of action.', heading: 'Mechanism of Action' },
    { id: 'clear', title: 'Broken down and removed', where: 'kidney', text: 'The liver changes it into metabolites and the kidneys (or bile) remove it. About five half-lives later almost none is left.', heading: 'Metabolism/Metabolites' },
  ];
}

/** Interaction warnings where one compound's PubChem "Interactions" text names another active. */
export function findInteractions(texts: Record<string, SourcedText[]>, names: string[]): { a: string; b: string; text: SourcedText }[] {
  const out: { a: string; b: string; text: SourcedText }[] = [];
  for (const a of names)
    for (const b of names) {
      if (a === b) continue;
      const hit = (texts[a] ?? []).find((t) => new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(t.text));
      if (hit && !out.some((o) => (o.a === b && o.b === a) || (o.a === a && o.b === b))) out.push({ a, b, text: hit });
    }
  return out;
}

// ---------------- Storage (this browser only) ----------------

const KEY = 'biopulse:lab:v1';
const listeners = new Set<() => void>();
const HEX = /^#[0-9a-f]{6}$/i;

function valid(f: any): f is Formulation {
  return (
    f &&
    typeof f.id === 'string' &&
    typeof f.name === 'string' &&
    FORMS.some((x) => x.id === f.form) &&
    Array.isArray(f.actives) &&
    f.actives.every((a: any) => a && typeof a.name === 'string' && Number.isInteger(a.cid) && Number.isFinite(a.mg) && HEX.test(a.color)) &&
    Array.isArray(f.excipients)
  );
}

function load(): Formulation[] {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(p) ? p.filter(valid) : [];
  } catch {
    return [];
  }
}

let items: Formulation[] = load();

function commit(next: Formulation[]) {
  items = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* storage unavailable: keep in memory for this visit */
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useFormulations = () => useSyncExternalStore(subscribe, () => items, () => items);
export const getFormulation = (id: string) => items.find((f) => f.id === id);

export function saveFormulation(f: Omit<Formulation, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Formulation {
  const now = new Date().toISOString();
  const existing = f.id ? items.find((x) => x.id === f.id) : undefined;
  const saved: Formulation = { ...f, id: existing?.id ?? `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, createdAt: existing?.createdAt ?? now, updatedAt: now };
  commit(existing ? items.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...items]);
  return saved;
}

export const deleteFormulation = (id: string) => commit(items.filter((f) => f.id !== id));
export const __resetLab = () => {
  items = load();
};
