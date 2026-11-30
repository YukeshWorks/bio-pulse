import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../components/Layout';
import { EmptyState } from '../components/States';
import { Pill, PillFlat } from '../components/Pill';
import { BodyJourney } from '../components/BodyJourney';
import { fuzzyCompounds, matchRestrictedName, suggestCompounds, type SourcedText, type Suggestions } from '../lib/compound';
import {
  defaultExcipients,
  deleteFormulation,
  EXCIPIENTS,
  findInteractions,
  FORMS,
  getFormulation,
  journey,
  parseBioavailability,
  parseHalfLife,
  productColour,
  realSpec,
  ruleOfFive,
  saveFormulation,
  simulate,
  useFormulations,
  WHITE,
  type Active,
  type DoseForm,
  type Formulation,
  type PkResult,
} from '../lib/lab';
import { loadActive, loadTestData, type TestHeading } from '../lib/labData';

const FORM_NAME = Object.fromEntries(FORMS.map((f) => [f.id, f.name])) as Record<DoseForm, string>;
const isForm = (v: string | null): v is DoseForm => FORMS.some((f) => f.id === v);

function Disclaimer() {
  return (
    <p className="rounded-xl border border-ev-preprint/40 bg-ev-preprint/10 px-4 py-3 text-sm text-fg-muted">
      <strong className="text-ev-preprint">Science simulation only.</strong> The Drug Lab uses public data and textbook models to show how a medicine <em>could</em> behave. It is not a recipe, not a dose guide and not medical advice. Real medicines need sterile
      manufacturing, testing and approval. Never make or take anything based on this.
    </p>
  );
}

// ======================= /lab =======================
export function LabPage() {
  const items = useFormulations();
  return (
    <div className="space-y-8">
      <section className="card relative overflow-hidden p-6 sm:p-10">
        <div className="pointer-events-none absolute -left-20 -top-24 h-72 w-72 rounded-full bg-accent/10 blur-3xl" aria-hidden />
        <div className="relative max-w-3xl">
          <p className="text-sm font-semibold text-accent">Drug Lab</p>
          <h1 className="mt-2 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">Design a medicine and see how it would work</h1>
          <p className="mt-3 text-[17px] leading-relaxed text-fg-muted">
            Pick real compounds, check them against Lipinski’s Rule of Five, build a tablet, capsule, powder or injection in 3D (in the compound’s real colour), then test it: follow it through the body, see how
            much reaches the blood over time, and read what is known about its effects in people.
          </p>
        </div>
        <div className="relative mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {FORMS.map((f) => (
            <Link key={f.id} to={`/lab/new?form=${f.id}`} className="group rounded-2xl border border-ink-600 bg-ink-850 p-4 transition hover:-translate-y-0.5 hover:border-accent/60">
              <PillFlat form={f.id} color={f.id === 'injection' ? '#f2e9a0' : '#f6f5ef'} coat={f.id === 'capsule' ? '#0fa596' : undefined} height={90} />
              <p className="mt-2 font-semibold text-fg">Create {f.name.toLowerCase()}</p>
              <p className="text-xs text-fg-subtle">{f.blurb}</p>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="mine-title">
        <h2 id="mine-title" className="mb-3 text-xl font-semibold tracking-tight">
          My medicines
        </h2>
        {items.length === 0 ? (
          <p className="card p-5 text-sm text-fg-muted">Nothing yet. Create your first one above. Everything you make stays in this browser only.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((f) => (
              <li key={f.id}>
                <Link to={`/lab/${f.id}`} className="card card-hover flex items-center gap-4 p-4">
                  <span className="w-24 shrink-0">
                    <PillFlat form={f.form} color={productColour(f)} coat={f.coat} height={64} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-fg">{f.name}</span>
                    <span className="block text-xs text-fg-subtle">
                      {FORM_NAME[f.form]} · {f.actives.map((a) => `${a.name} ${a.mg} mg`).join(' + ')}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="text-lg font-semibold">The Rule of Five, in one minute</h2>
        <p className="mt-2 text-sm leading-relaxed text-fg-muted">
          In 1997 Christopher Lipinski noticed that most medicines that work when swallowed share four limits, each a multiple of five: molecular weight up to 500, fat-solubility (logP) up to 5, at most 5
          hydrogen-bond donors and at most 10 acceptors. A compound that breaks more than one is often poorly absorbed from the gut. It is a rule of thumb, not a law: many antibiotics and natural products break
          it and still work, and passing it does not guarantee absorption (curcumin passes, yet very little is absorbed). The Lab also shows Veber’s two extra rules.
        </p>
      </section>
      <Disclaimer />
    </div>
  );
}

// ======================= Rule of Five card =======================
function RuleCard({ a, oral }: { a: Active; oral: boolean }) {
  const r = ruleOfFive(a.props);
  const tone = r.verdict === 'likely' ? 'text-ev-peer border-ev-peer/40 bg-ev-peer/10' : r.verdict === 'borderline' ? 'text-ev-preprint border-ev-preprint/40 bg-ev-preprint/10' : r.verdict === 'unlikely' ? 'text-ev-reg border-ev-reg/40 bg-ev-reg/10' : 'text-fg-muted border-ink-500';
  const text =
    r.verdict === 'likely'
      ? 'Passes all four rules: likely to be absorbed when swallowed'
      : r.verdict === 'borderline'
        ? 'Breaks one rule: absorption may still be fine'
        : r.verdict === 'unlikely'
          ? `Breaks ${r.violations} rules: probably poorly absorbed when swallowed${oral ? '' : ' (an injection avoids this)'}`
          : 'Not enough data to check';
  return (
    <details className="rounded-xl border border-ink-600">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2 text-sm">
        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${tone}`}>Rule of Five</span>
        <span className="text-fg-muted">{text}</span>
      </summary>
      <table className="w-full text-sm">
        <tbody>
          {r.rules.map((x) => (
            <tr key={x.id} className="border-t border-ink-600/60">
              <td className="px-3 py-1.5 text-fg">{x.label}</td>
              <td className="px-3 py-1.5 text-fg-subtle">{x.limit}</td>
              <td className="px-3 py-1.5 text-right font-mono text-fg">{x.value ?? '—'}</td>
              <td className="w-8 px-3 py-1.5 text-right" aria-label={x.pass === undefined ? 'unknown' : x.pass ? 'pass' : 'fail'}>
                {x.pass === undefined ? '·' : x.pass ? <span className="text-ev-peer">✓</span> : <span className="text-ev-reg">✗</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-ink-600/60 px-3 py-2 text-xs text-fg-subtle">Values from PubChem (computed properties). The last two are Veber’s rules.</p>
    </details>
  );
}

// ======================= Compound picker =======================
function AddCompound({ onAdd, busy }: { onAdd: (name: string) => void; busy: boolean }) {
  const [value, setValue] = useState('');
  const [sug, setSug] = useState<Suggestions>({ names: [] });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef('');
  const list = sug.corrected ? [sug.corrected, ...sug.names.filter((x) => x !== sug.corrected)] : sug.names;
  const go = (n: string) => {
    if (!n.trim() || busy) return;
    onAdd(n.trim());
    setValue('');
    setSug({ names: [] });
    latest.current = '';
  };
  return (
    <form
      className="relative"
      onSubmit={(e) => {
        e.preventDefault();
        go(value);
      }}
    >
      <label className="block text-sm font-medium text-fg" htmlFor="add-compound">
        Add a compound
      </label>
      <div className="mt-1 flex gap-2">
        <input
          id="add-compound"
          className="input h-11 flex-1"
          autoComplete="off"
          placeholder="e.g. curcumin, caffeine, paracetamol"
          value={value}
          maxLength={120}
          onChange={(e) => {
            const v = e.target.value;
            setValue(v);
            latest.current = v;
            clearTimeout(timer.current);
            if (v.trim().length < 2) return setSug({ names: [] });
            setSug({ names: fuzzyCompounds(v) });
            timer.current = setTimeout(() => suggestCompounds(v).then((r) => latest.current === v && setSug(r), () => undefined), 250);
          }}
        />
        <button type="submit" disabled={busy} className="rounded-lg bg-accent px-5 text-sm font-semibold text-ink-950 disabled:opacity-60">
          {busy ? 'Adding…' : 'Add'}
        </button>
      </div>
      {list.length > 0 && (
        <ul role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-ink-500 bg-ink-800 shadow-xl">
          {list.slice(0, 6).map((s, i) => (
            <li key={s} role="option" aria-selected={false}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => go(s)} className="block w-full px-4 py-2 text-left text-sm text-fg-muted hover:bg-ink-700 hover:text-fg">
                {i === 0 && sug.corrected ? (
                  <>
                    Did you mean <strong className="text-accent">{s}</strong>?
                  </>
                ) : (
                  s
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

// ======================= /lab/new and /lab/:id/edit =======================
/** Start fresh whenever the address changes (e.g. from "Create capsule" straight to "Create injection"). */
export function DesignerRoute() {
  const { id } = useParams();
  const [params] = useSearchParams();
  return <DesignerPage key={`${id ?? 'new'}?${params.toString()}`} />;
}

export function DesignerPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const editing = id ? getFormulation(id) : undefined;
  const startForm: DoseForm = editing?.form ?? (isForm(params.get('form')) ? (params.get('form') as DoseForm) : 'tablet');
  const [form, setForm] = useState<DoseForm>(startForm);
  const [name, setName] = useState(editing?.name ?? '');
  const [actives, setActives] = useState<Active[]>(editing?.actives ?? []);
  const [excipients, setExcipients] = useState<string[]>(editing?.excipients ?? defaultExcipients(startForm));
  const [coat, setCoat] = useState<string | undefined>(editing?.coat);
  const [volumeMl, setVolumeMl] = useState(editing?.volumeMl ?? 5);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const added = useRef(false);

  const add = async (n: string) => {
    if (actives.some((a) => a.name.toLowerCase() === n.toLowerCase())) return setMsg(`${n} is already in it.`);
    if (actives.length >= 4) return setMsg('Up to 4 compounds per medicine.');
    setBusy(true);
    setMsg(null);
    try {
      const r = await loadActive(n);
      if (!r.ok) setMsg(r.reason);
      else {
        setActives((list) => (list.some((a) => a.cid === r.active.cid) ? list : [...list, r.active]));
        if (r.correctedFrom) setMsg(`Added ${r.active.name} (corrected from “${r.correctedFrom}”).`);
      }
    } catch {
      setMsg('Could not reach PubChem right now. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const a = params.get('add');
    if (a && !editing && !added.current) {
      added.current = true;
      void add(a);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const switchForm = (f: DoseForm) => {
    setForm(f);
    setExcipients(defaultExcipients(f));
    setCoat(undefined);
  };
  const draft = { form, actives, volumeMl };
  const colour = productColour(draft);
  const spec = realSpec(draft);
  const pillName = name.trim() || (actives.length ? `${actives.map((a) => a.name).join(' + ')} ${FORM_NAME[form].toLowerCase()}` : `My ${FORM_NAME[form].toLowerCase()}`);
  const valid = actives.length > 0 && actives.every((a) => a.mg > 0 && a.mg <= 2000);
  const coloured = actives.filter((a) => a.color !== WHITE);

  const save = () => {
    if (!valid) return;
    const saved = saveFormulation({ id: editing?.id, name: pillName, form, actives, excipients, coat, volumeMl: form === 'injection' ? volumeMl : undefined });
    nav(`/lab/${saved.id}`);
  };

  if (id && !editing) return <EmptyState title="Medicine not found">It may have been deleted, or made in another browser. <Link to="/lab" className="link">Back to the Drug Lab</Link></EmptyState>;

  return (
    <>
      <PageHeader eyebrow={<Link to="/lab">Drug Lab</Link>} title={editing ? `Edit ${editing.name}` : `Create ${form === 'injection' ? 'an' : 'a'} ${FORM_NAME[form].toLowerCase()}`}>
        Add real compounds, set the amount of each, and choose the inactive ingredients. The model updates as you go.
      </PageHeader>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <fieldset className="card p-4">
            <legend className="sr-only">Form</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {FORMS.map((f) => (
                <button key={f.id} type="button" aria-pressed={form === f.id} onClick={() => switchForm(f.id)} className={`rounded-lg border px-3 py-2 text-sm font-medium transition ${form === f.id ? 'border-accent bg-accent/10 text-fg' : 'border-ink-600 text-fg-muted hover:text-fg'}`}>
                  {f.name}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="card space-y-4 p-4 sm:p-5">
            <AddCompound onAdd={add} busy={busy} />
            {msg && (
              <p className="text-sm text-ev-preprint" role="status">
                {msg}
              </p>
            )}
            {actives.length === 0 ? (
              <p className="text-sm text-fg-subtle">No compounds yet. Try curcumin to see the colour change.</p>
            ) : (
              <ul className="space-y-3">
                {actives.map((a, i) => (
                  <li key={a.cid} className="space-y-2 rounded-xl border border-ink-600 p-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="h-6 w-6 shrink-0 rounded-full border border-ink-500" style={{ background: a.color }} aria-hidden />
                      <div className="min-w-0 flex-1">
                        <Link to={`/?q=${encodeURIComponent(a.name)}`} className="font-semibold text-fg hover:text-signal">
                          {a.name}
                        </Link>
                        <p className="text-xs text-fg-subtle">{a.colorText ? `Pure compound: ${a.colorText}` : 'No colour recorded: shown as white'}</p>
                      </div>
                      <label className="flex items-center gap-1.5 text-sm text-fg-muted">
                        <span className="sr-only">Amount of {a.name} in mg</span>
                        <input
                          type="number"
                          min={0.1}
                          max={2000}
                          step="any"
                          value={a.mg}
                          onChange={(e) => setActives((l) => l.map((x, j) => (j === i ? { ...x, mg: Math.max(0, Math.min(2000, Number(e.target.value) || 0)) } : x)))}
                          className="input h-9 w-24 text-right"
                        />
                        mg
                      </label>
                      <button type="button" onClick={() => setActives((l) => l.filter((_, j) => j !== i))} className="rounded-md px-2 py-1 text-sm text-fg-subtle hover:text-ev-reg" aria-label={`Remove ${a.name}`}>
                        ✕
                      </button>
                    </div>
                    <RuleCard a={a} oral={form !== 'injection'} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <fieldset className="card p-4 sm:p-5">
            <legend className="px-1 text-sm font-medium text-fg">Inactive ingredients (excipients)</legend>
            <ul className="mt-2 space-y-2">
              {EXCIPIENTS[form].map((e) => (
                <li key={e.name}>
                  <label className="flex items-start gap-3 text-sm">
                    <input type="checkbox" className="mt-1" checked={excipients.includes(e.name)} onChange={() => setExcipients((l) => (l.includes(e.name) ? l.filter((x) => x !== e.name) : [...l, e.name]))} />
                    <span>
                      <span className="text-fg">{e.name}</span>
                      <span className="block text-xs text-fg-subtle">{e.role}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            {(form === 'tablet' || form === 'capsule' || form === 'injection') && (
              <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-fg-muted">{form === 'tablet' ? 'Film coat colour' : form === 'capsule' ? 'Cap colour' : 'Vial cap colour'}:</span>
                {[undefined, '#ffffff', '#e2463b', '#2c6fd6', '#0fa596', '#f2a20f', '#7b47a8'].map((c) => (
                  <button
                    key={c ?? 'none'}
                    type="button"
                    aria-pressed={coat === c}
                    aria-label={c ? `Colour ${c}` : 'No coat'}
                    onClick={() => {
                      setCoat(c);
                      if (form === 'tablet') setExcipients((l) => (c ? [...new Set([...l, 'Hypromellose film coat'])] : l.filter((x) => x !== 'Hypromellose film coat')));
                    }}
                    className={`h-7 w-7 rounded-full border-2 ${coat === c ? 'border-accent' : 'border-ink-500'}`}
                    style={{ background: c ?? 'repeating-linear-gradient(45deg,#556 0 3px,transparent 3px 6px)' }}
                  />
                ))}
              </div>
            )}
            {form === 'injection' && (
              <label className="mt-4 flex items-center gap-2 text-sm text-fg-muted">
                Volume
                <select className="input w-auto py-1" value={volumeMl} onChange={(e) => setVolumeMl(Number(e.target.value))}>
                  {[1, 2, 5, 10, 20].map((v) => (
                    <option key={v} value={v}>
                      {v} mL
                    </option>
                  ))}
                </select>
              </label>
            )}
          </fieldset>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <div className="card overflow-hidden p-3">
            <Pill form={form} color={colour} coat={coat} label={`${pillName}`} />
            <p className="px-2 pb-1 text-center text-xs text-fg-subtle">Drag to turn it</p>
          </div>
          <div className="card space-y-2 p-4 text-sm">
            <label className="block">
              <span className="text-fg-muted">Name</span>
              <input className="input mt-1 h-10" value={name} placeholder={pillName} maxLength={60} onChange={(e) => setName(e.target.value)} />
            </label>
            <p className="text-fg">
              <strong>{spec.label}</strong> <span className="text-fg-subtle">· {spec.detail}</span>
            </p>
            {spec.warn && <p className="text-ev-preprint">{spec.warn}</p>}
            <p className="text-fg-subtle">
              {coloured.length
                ? `Colour: ${coloured.map((a) => `${a.name} is ${a.colorText?.toLowerCase() ?? 'coloured'}`).join('; ')}, so the ${FORM_NAME[form].toLowerCase()} takes its colour.`
                : actives.length
                  ? 'Colour: the compounds are white or colourless, so it looks white.'
                  : 'Add a compound to see its real colour.'}
            </p>
            <button type="button" onClick={save} disabled={!valid} className="mt-2 h-11 w-full rounded-lg bg-accent font-semibold text-ink-950 transition hover:brightness-110 disabled:opacity-50">
              {editing ? 'Save changes' : `Create ${FORM_NAME[form].toLowerCase()}`}
            </button>
          </div>
        </aside>
      </div>
      <div className="mt-6">
        <Disclaimer />
      </div>
    </>
  );
}

// ======================= /lab/:id =======================
export function FormulationPage() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  useFormulations();
  const f = getFormulation(id);
  const testing = params.get('test') === '1';
  if (!f) return <EmptyState title="Medicine not found">It may have been deleted, or made in another browser. <Link to="/lab" className="link">Back to the Drug Lab</Link></EmptyState>;
  const spec = realSpec(f);
  const colour = productColour(f);
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={<Link to="/lab">Drug Lab · {FORM_NAME[f.form]}</Link>} title={f.name}>
        {f.actives.map((a) => `${a.name} ${a.mg} mg`).join(' + ')} · {spec.label}
      </PageHeader>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[380px_1fr]">
        <div className="card overflow-hidden p-3">
          <Pill form={f.form} color={colour} coat={f.coat} label={f.name} />
        </div>
        <div className="card space-y-4 p-5">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-fg-subtle">
                <th className="pb-2">Ingredient</th>
                <th className="pb-2">Role</th>
                <th className="pb-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {f.actives.map((a) => (
                <tr key={a.cid} className="border-t border-ink-600/60">
                  <td className="py-2">
                    <span className="mr-2 inline-block h-3 w-3 rounded-full align-middle" style={{ background: a.color }} aria-hidden />
                    <Link to={`/?q=${encodeURIComponent(a.name)}`} className="font-medium text-fg hover:text-signal">
                      {a.name}
                    </Link>
                  </td>
                  <td className="py-2 text-fg-muted">Active</td>
                  <td className="py-2 text-right font-mono">{a.mg} mg</td>
                </tr>
              ))}
              {f.excipients.map((e) => (
                <tr key={e} className="border-t border-ink-600/60">
                  <td className="py-2 text-fg-muted">{e}</td>
                  <td className="py-2 text-fg-subtle">{EXCIPIENTS[f.form].find((x) => x.name === e)?.role.split(':')[0] ?? 'Inactive'}</td>
                  <td className="py-2 text-right text-fg-subtle">—</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-sm text-fg-muted">
            <strong className="text-fg">{spec.label}</strong> · {spec.detail}
            {spec.warn && <span className="block text-ev-preprint">{spec.warn}</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setParams(testing ? {} : { test: '1' })} className="h-11 rounded-lg bg-accent px-6 font-semibold text-ink-950 transition hover:brightness-110">
              {testing ? 'Hide test' : 'Test it'}
            </button>
            <Link to={`/lab/${f.id}/edit`} className="inline-flex h-11 items-center rounded-lg border border-ink-500 px-5 font-medium text-fg hover:border-accent/60">
              Edit
            </Link>
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Delete “${f.name}”? This cannot be undone.`)) {
                  deleteFormulation(f.id);
                  nav('/lab');
                }
              }}
              className="h-11 rounded-lg px-4 text-sm text-fg-subtle hover:text-ev-reg"
            >
              Delete
            </button>
          </div>
          {f.actives.map((a) => (
            <RuleCard key={a.cid} a={a} oral={f.form !== 'injection'} />
          ))}
        </div>
      </div>
      {testing && <TestPanel f={f} />}
      <Disclaimer />
    </div>
  );
}

// ======================= Test =======================
type TestData = Record<TestHeading, SourcedText[]>;

function Chart({ series }: { series: { name: string; color: string; pk: PkResult }[] }) {
  const W = 560;
  const H = 220;
  const pad = { l: 40, r: 12, t: 12, b: 30 };
  const maxT = Math.max(...series.map((s) => s.pk.points[s.pk.points.length - 1].t));
  const sx = (t: number) => pad.l + (t / maxT) * (W - pad.l - pad.r);
  const sy = (c: number) => pad.t + (1 - c / 100) * (H - pad.t - pad.b);
  const stepH = [2, 4, 6, 12, 24].find((x) => maxT / x <= 6) ?? 24;
  const ticks = Array.from({ length: Math.floor(maxT / stepH) + 1 }, (_, i) => i * stepH);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Amount in the blood over time, as a share of the peak">
      {[0, 50, 100].map((c) => (
        <g key={c}>
          <line x1={pad.l} x2={W - pad.r} y1={sy(c)} y2={sy(c)} className="stroke-ink-600" strokeDasharray={c === 50 ? '4 4' : undefined} />
          <text x={pad.l - 6} y={sy(c) + 4} textAnchor="end" className="fill-fg-subtle text-[10px]">
            {c}%
          </text>
        </g>
      ))}
      {ticks.map((t) => (
        <text key={t} x={sx(t)} y={H - 10} textAnchor="middle" className="fill-fg-subtle text-[10px]">
          {t} h
        </text>
      ))}
      {series.map((s) => (
        <g key={s.name}>
          <path d={s.pk.points.map((p, i) => `${i ? 'L' : 'M'}${sx(p.t).toFixed(1)},${sy(p.c).toFixed(1)}`).join('')} fill="none" stroke={s.color} strokeWidth="2.5" className="draw-path" pathLength={1} />
          <circle cx={sx(s.pk.tmaxH)} cy={sy(100)} r="4" fill={s.color} />
        </g>
      ))}
    </svg>
  );
}

function Quote({ t }: { t: SourcedText }) {
  return (
    <p className="text-sm leading-relaxed text-fg-muted">
      {t.text}{' '}
      <span className="text-xs text-fg-subtle">
        —{' '}
        {t.url ? (
          <a href={t.url} target="_blank" rel="noopener noreferrer" className="hover:text-fg">
            {t.source}
          </a>
        ) : (
          t.source
        )}
      </span>
    </p>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card p-5 sm:p-6">
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

const lineColour = (hex: string, i: number) => (hex === WHITE || hex === '#efe6cf' ? ['#2dd4bf', '#60a5fa', '#f472b6', '#a3e635'][i % 4] : hex);

export function TestPanel({ f }: { f: Formulation }) {
  const blocked = f.actives.find((a) => matchRestrictedName(a.name));
  const [data, setData] = useState<Record<number, TestData> | null>(null);
  const [failed, setFailed] = useState(false);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const steps = journey(f.form);

  useEffect(() => {
    if (blocked) return;
    let alive = true;
    Promise.all(f.actives.map(async (a) => [a.cid, await loadTestData(a.cid)] as const)).then(
      (r) => alive && setData(Object.fromEntries(r)),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [f, blocked]);

  useEffect(() => {
    if (!playing) return;
    if (step >= steps.length - 1) return setPlaying(false);
    const t = setTimeout(() => setStep((s) => s + 1), 2600);
    return () => clearTimeout(t);
  }, [playing, step, steps.length]);

  const series = useMemo(
    () =>
      f.actives.map((a, i) => {
        const d = data?.[a.cid];
        const hl = d ? parseHalfLife(d['Biological Half-Life'].map((t) => t.text)) : undefined;
        const bio = d ? parseBioavailability([...d['Absorption, Distribution and Excretion'], ...d.Pharmacology].map((t) => t.text)) : undefined;
        return { name: a.name, color: lineColour(a.color, i), a, pk: simulate({ form: f.form, mg: a.mg, halfLifeH: hl, bio, rule: ruleOfFive(a.props) }) };
      }),
    [f, data],
  );

  if (blocked) return <p className="card p-5 text-sm text-ev-reg">Testing is not available for {blocked.name}, a controlled or dangerous substance.</p>;

  const cur = steps[step];
  const times = stepTimes(f.form, steps, series[0]?.pk);
  const interactions = data ? findInteractions(Object.fromEntries(f.actives.map((a) => [a.name, data[a.cid]?.Interactions ?? []])), f.actives.map((a) => a.name)) : [];
  const checks = [
    ...realChecks(f),
    ...series
      .filter((x) => f.form !== 'injection' && x.pk.fHow === 'reported as poor' && ruleOfFive(x.a.props).verdict === 'likely')
      .map((x) => ({ ok: false, text: `${x.name} passes the Rule of Five, yet studies report it is poorly absorbed: a reminder that the rule is only a first filter. Researchers try special delivery systems such as nanoparticles${/curcumin/i.test(x.name) ? ', or adding piperine from black pepper,' : ''} to improve this.` })),
  ];

  return (
    <div className="space-y-5" aria-live="polite">
      <Block title={`Journey through the body: ${FORM_NAME[f.form].toLowerCase()}`}>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,300px)_1fr]">
          <BodyJourney form={f.form} steps={steps} step={step} color={productColour(f)} times={times} />
          <div>
            <div className="mb-3 h-1 overflow-hidden rounded-full bg-ink-700" aria-hidden>
              <div className="h-full origin-left rounded-full bg-accent" style={{ transform: `scaleX(${(step + 1) / steps.length})`, transition: 'transform 300ms cubic-bezier(0.16, 1, 0.3, 1)' }} />
            </div>
            <ol className="relative space-y-1">
              {steps.map((s, i) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      setStep(i);
                    }}
                    aria-current={i === step ? 'step' : undefined}
                    className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors duration-150 ${i === step ? 'bg-accent/10 text-fg' : i < step ? 'text-fg-muted hover:bg-ink-800' : 'text-fg-subtle hover:bg-ink-800'}`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold transition-colors duration-200 ${i < step ? 'border-accent bg-accent text-ink-950' : i === step ? 'border-accent text-accent' : 'border-ink-500 text-fg-subtle'}`}
                    >
                      {i < step ? '✓' : i + 1}
                    </span>
                    <span className="flex-1">{s.title}</span>
                    <span className="hidden text-xs text-fg-subtle sm:inline">{times[i]}</span>
                  </button>
                </li>
              ))}
            </ol>
            <div key={step} className="step-in mt-3 rounded-xl border border-ink-600 bg-ink-850 p-4">
              <p className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium text-fg">{cur.title}</span>
                {times[step] && <span className="text-xs text-accent">{times[step]}</span>}
              </p>
              <p className="mt-1 text-sm text-fg-muted">{cur.text}</p>
              {cur.heading &&
                data &&
                f.actives.map((a) => {
                  const t = data[a.cid]?.[cur.heading!]?.[0];
                  return t ? (
                    <div key={a.cid} className="mt-3 border-t border-ink-600/60 pt-3">
                      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-fg-subtle">{a.name}</p>
                      <Quote t={t} />
                    </div>
                  ) : null;
                })}
              {cur.heading && !data && !failed && <div className="skeleton mt-3 h-12 rounded-lg" />}
            </div>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                className="rounded-lg border border-ink-500 px-4 py-1.5 text-sm text-fg transition-colors duration-150 hover:border-accent/60"
                onClick={() => {
                  setStep(0);
                  setPlaying(true);
                }}
              >
                ↻ Replay
              </button>
              {step < steps.length - 1 && (
                <button type="button" className="rounded-lg border border-ink-500 px-4 py-1.5 text-sm text-fg transition-colors duration-150 hover:border-accent/60" onClick={() => setPlaying((p) => !p)}>
                  {playing ? 'Pause' : 'Play'}
                </button>
              )}
            </div>
          </div>
        </div>
      </Block>

      <Block title="How much is in the blood over time">
        <Chart series={series} />
        <ul className="flex flex-wrap gap-3 text-xs">
          {series.map((s) => (
            <li key={s.name} className="flex items-center gap-1.5 text-fg-muted">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} aria-hidden />
              {s.name}
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {series.map((s) => (
            <div key={s.name} className="rounded-xl border border-ink-600 p-4 text-sm">
              <p className="font-semibold text-fg">{s.name}</p>
              <ul className="mt-2 space-y-1 text-fg-muted">
                <li>
                  Highest level after about <strong className="text-fg">{fmtH(s.pk.tmaxH)}</strong>
                </li>
                <li>
                  Half-life <strong className="text-fg">{fmtH(s.pk.halfLifeH)}</strong> {s.pk.halfLifeAssumed ? <span className="text-ev-preprint">(no data found, assumed)</span> : <span className="text-fg-subtle">(from PubChem)</span>}
                </li>
                <li>
                  About <strong className="text-fg">{s.pk.absorbedMg} mg</strong> of {s.a.mg} mg reaches the blood <span className="text-fg-subtle">({s.pk.fHow})</span>
                </li>
                <li>Above half its peak for about {fmtH(s.pk.hoursAboveHalf)}</li>
                <li>Mostly gone after about {fmtH(s.pk.goneByH)}</li>
              </ul>
            </div>
          ))}
        </div>
        <p className="text-xs text-fg-subtle">
          Standard one-compartment model with first-order absorption, shown as a share of each compound’s own peak. Real levels depend on body weight, age, food, liver and kidney health, genes and the exact
          product, so this shows the shape, not exact numbers.
        </p>
      </Block>

      <Block title="What it does in the body">
        {!data && !failed && <div className="skeleton h-20 rounded-xl" />}
        {failed && <p className="text-sm text-ev-preprint">Could not load data from PubChem right now.</p>}
        {data &&
          f.actives.map((a) => {
            const moa = [...data[a.cid]['Mechanism of Action'], ...data[a.cid].Pharmacology].slice(0, 2);
            return (
              <div key={a.cid}>
                <p className="mb-1 text-sm font-semibold text-fg">{a.name}</p>
                {moa.length ? moa.map((t) => <Quote key={t.text} t={t} />) : <p className="text-sm text-fg-subtle">PubChem has no mechanism-of-action record for {a.name}.</p>}
              </div>
            );
          })}
      </Block>

      <Block title="Possible reactions in a person">
        {data &&
          f.actives.map((a) => {
            const w = data[a.cid]['Drug Warnings'];
            return (
              <div key={a.cid}>
                <p className="mb-1 text-sm font-semibold text-fg">{a.name}</p>
                {w.length ? w.map((t) => <Quote key={t.text} t={t} />) : <p className="text-sm text-fg-subtle">No warnings recorded in PubChem for {a.name}. That does not mean it is harmless.</p>}
              </div>
            );
          })}
        {interactions.map((x) => (
          <div key={`${x.a}${x.b}`} className="rounded-xl border border-ev-reg/40 bg-ev-reg/10 p-3">
            <p className="text-sm font-semibold text-ev-reg">
              Known interaction: {x.a} + {x.b}
            </p>
            <Quote t={x.text} />
          </div>
        ))}
        {data && f.actives.length > 1 && interactions.length === 0 && <p className="text-sm text-fg-subtle">No interaction between these compounds is mentioned in their PubChem records.</p>}
        <p className="text-xs text-fg-subtle">Quoted from the sources PubChem collects (e.g. HSDB, DrugBank). Effects vary from person to person, and depend on dose and health.</p>
      </Block>

      <Block title="Real-life checks">
        <ul className="space-y-2">
          {checks.map((c) => (
            <li key={c.text} className="flex gap-2 text-sm">
              <span className={c.ok ? 'text-ev-peer' : 'text-ev-preprint'} aria-hidden>
                {c.ok ? '✓' : '!'}
              </span>
              <span className="text-fg-muted">{c.text}</span>
            </li>
          ))}
        </ul>
      </Block>
    </div>
  );
}

/** Rough time after taking it for each step, from textbook ranges and the model's own peak and clearance. */
export function stepTimes(form: DoseForm, steps: { id: string }[], pk?: PkResult): string[] {
  const t: Record<string, string> = {
    mouth: '0 min',
    stomach: form === 'tablet' ? '5–30 min' : form === 'capsule' ? '5–15 min' : '1–5 min',
    gut: pk ? `up to ${fmtH(pk.tmaxH)}` : '30 min – 2 h',
    liver: 'same time',
    vein: '0 min',
    blood: form === 'injection' ? 'within 1 min' : pk ? `peak ≈ ${fmtH(pk.tmaxH)}` : 'peak in 1–2 h',
    target: pk ? `strongest for ~${fmtH(Math.max(pk.hoursAboveHalf, 0.2))}` : 'while levels are high',
    clear: pk ? `mostly gone by ~${fmtH(pk.goneByH)}` : 'about 5 half-lives',
  };
  return steps.map((s) => t[s.id] ?? '');
}

const fmtH = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${h >= 10 ? Math.round(h) : Math.round(h * 10) / 10} h`);

/** Practical formulation checks a pharmacist would think about. */
export function realChecks(f: Formulation): { ok: boolean; text: string }[] {
  const out: { ok: boolean; text: string }[] = [];
  const spec = realSpec(f);
  if (spec.warn) out.push({ ok: false, text: spec.warn });
  else out.push({ ok: true, text: `Size is realistic: ${spec.label}.` });
  for (const a of f.actives) {
    const r = ruleOfFive(a.props);
    if (f.form !== 'injection') {
      if (r.verdict === 'unlikely') out.push({ ok: false, text: `${a.name} breaks ${r.violations} Rule-of-Five limits, so swallowing it may deliver little; real products sometimes use an injection or special delivery systems instead.` });
      else if (r.verdict !== 'unknown') out.push({ ok: true, text: `${a.name} fits the Rule of Five for a medicine you swallow.` });
    } else if ((a.props.xlogp ?? 0) > 3 && !f.excipients.includes('Polysorbate 80')) {
      out.push({ ok: false, text: `${a.name} is quite fat-soluble (XLogP ${a.props.xlogp}), so it may not dissolve in water for injection; real products add a solubiliser such as polysorbate 80.` });
    }
  }
  if (f.form === 'tablet' && !f.excipients.includes('Croscarmellose sodium')) out.push({ ok: false, text: 'No disintegrant: the tablet may not break apart in the stomach.' });
  if (f.form === 'tablet' && !f.excipients.includes('Magnesium stearate')) out.push({ ok: false, text: 'No lubricant: the powder would stick to a real tablet press.' });
  if (f.form === 'injection') out.push({ ok: false, text: 'A real injection must be sterile and free of particles and fever-causing substances, made only in licensed facilities.' });
  return out;
}
