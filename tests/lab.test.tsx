// @vitest-environment jsdom
/** Drug Lab tests with SYNTHETIC API responses (no network). Shapes follow PubChem's real PUG View replies. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __clearItemCache, mapDrugProps, mapSectionTexts } from '../src/lib/compound';
import {
  __resetLab,
  colourFromText,
  deleteFormulation,
  findInteractions,
  getFormulation,
  journey,
  mix,
  parseBioavailability,
  parseHalfLife,
  productColour,
  realSpec,
  ruleOfFive,
  saveFormulation,
  simulate,
  WHITE,
  type Active,
} from '../src/lib/lab';
import { loadActive } from '../src/lib/labData';
import { DesignerRoute as DesignerPage, FormulationPage, LabPage, realChecks } from '../src/pages/LabPages';
import { Link } from 'react-router-dom';

const CURCUMIN_PROPS = { mw: 368.4, xlogp: 3.2, hbd: 2, hba: 6, tpsa: 93.1, rotb: 8 };
const curcumin: Active = { name: 'Curcumin', cid: 969516, mg: 100, color: '#f2a20f', colorText: 'Orange-yellow', props: CURCUMIN_PROPS };
const caffeine: Active = { name: 'Caffeine', cid: 2519, mg: 100, color: WHITE, colorText: 'White', props: { mw: 194.19, xlogp: -0.1, hbd: 0, hba: 3, tpsa: 58.4, rotb: 0 } };

const sec = (strs: string[]) => ({
  Record: {
    Section: [{ TOCHeading: 'Pharmacology and Biochemistry', Section: [{ TOCHeading: 'X', Information: strs.map((s) => ({ ReferenceNumber: 1, Value: { StringWithMarkup: [{ String: s }] } })) }] }],
    Reference: [{ ReferenceNumber: 1, SourceName: 'Hazardous Substances Data Bank (HSDB)', URL: 'https://pubchem.ncbi.nlm.nih.gov/source/hsdb/4334' }],
  },
});

function apis(opts: { legalDown?: boolean; controlled?: boolean } = {}) {
  return async (url: string) => {
    const u = decodeURIComponent(String(url));
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    const cur = /curcumin|969516/i.test(u);
    if (u.includes('/name/') && u.includes('/property/')) return json({ PropertyTable: { Properties: [cur ? { CID: 969516, Title: 'Curcumin', InChIKey: 'VFLDPWHFBUODDF-FCXRPNKRSA-N' } : { CID: 2519, Title: 'Caffeine', InChIKey: 'RYYVLZVUVIJVGH-UHFFFAOYSA-N' }] } });
    if (u.includes('/property/MolecularWeight,XLogP')) return json({ PropertyTable: { Properties: [cur ? { MolecularWeight: '368.4', XLogP: 3.2, HBondDonorCount: 2, HBondAcceptorCount: 6, TPSA: 93.1, RotatableBondCount: 8 } : { MolecularWeight: '194.19', XLogP: -0.1, HBondDonorCount: 0, HBondAcceptorCount: 3, TPSA: 58.4, RotatableBondCount: 0 }] } });
    if (u.includes('heading=Color/Form')) return json(sec([cur ? 'Orange-yellow, crystal powder; gives brownish-red color with alkali' : 'White, odorless powder']));
    if (u.includes('Biological+Half-Life')) return json(sec(['In an average-sized adult the half-life is approximately 5 hours.']));
    if (u.includes('Absorption')) return json(sec([cur ? 'Curcumin has poor oral bioavailability.' : 'Rapidly and completely absorbed from the gut.']));
    if (u.includes('Mechanism')) return json(sec([cur ? 'TEST curcumin mechanism.' : 'TEST caffeine blocks adenosine receptors.']));
    if (u.includes('Drug+Warnings')) return json(sec([cur ? 'TEST curcumin may upset the stomach.' : 'TEST caffeine can cause a fast heartbeat.']));
    if (u.includes('Interactions')) return json(sec(cur ? ['Curcumin may change the effect of caffeine (TEST).'] : []));
    if (u.includes('pug_view/categories')) return opts.legalDown ? json({}, 503) : json({ SourceCategories: { Categories: opts.controlled ? [{ Category: 'Governmental', Sources: [{ SourceName: 'Drug Enforcement Administration (DEA)' }] }] : [] } });
    if (u.includes('pug_view')) return json({}, 404);
    if (u.includes('/synonyms/')) return json({ InformationList: { Information: [{ Synonym: [cur ? 'Curcumin' : 'Caffeine'] }] } });
    if (u.includes('wikidata')) return json({ query: { search: [] } });
    return json({}, 404);
  };
}

beforeEach(() => {
  localStorage.clear();
  __resetLab();
  __clearItemCache();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Lipinski's Rule of Five", () => {
  it('passes a small drug-like molecule and explains each limit', () => {
    const r = ruleOfFive(CURCUMIN_PROPS);
    expect(r.verdict).toBe('likely');
    expect(r.rules.map((x) => x.id)).toEqual(['mw', 'logp', 'hbd', 'hba', 'tpsa', 'rotb']);
    expect(r.rules.every((x) => x.pass)).toBe(true);
  });
  it('counts violations: one is borderline, two or more unlikely; missing data is unknown', () => {
    expect(ruleOfFive({ mw: 600, xlogp: 2, hbd: 1, hba: 4 }).verdict).toBe('borderline');
    expect(ruleOfFive({ mw: 1200, xlogp: 7, hbd: 9, hba: 20 })).toMatchObject({ verdict: 'unlikely', violations: 4 });
    expect(ruleOfFive({ mw: 300 }).verdict).toBe('unknown');
  });
  it('reads PubChem computed properties', () => {
    expect(mapDrugProps({ PropertyTable: { Properties: [{ MolecularWeight: '368.4', XLogP: 3.2, HBondDonorCount: 2, HBondAcceptorCount: 6, TPSA: 93.1, RotatableBondCount: 8 }] } })).toEqual(CURCUMIN_PROPS);
    expect(mapDrugProps({})).toEqual({ mw: undefined, xlogp: undefined, hbd: undefined, hba: undefined, tpsa: undefined, rotb: undefined });
  });
});

describe('real colour', () => {
  it('turns PubChem colour text into a colour', () => {
    expect(colourFromText(['Orange-yellow, crystal powder; gives brownish-red color with alkali'])).toEqual({ hex: '#f2a20f', word: 'Orange-yellow' });
    expect(colourFromText(['White, odorless powder']).hex).toBe(WHITE);
    expect(colourFromText(['Colorless liquid']).hex).toBe(WHITE);
    expect(colourFromText([]).hex).toBe(WHITE);
    expect(colourFromText(['Light yellow needles']).hex).not.toBe('#f4cf1b'); // lightened
  });
  it('curcumin turns a tablet yellow; caffeine alone leaves it white', () => {
    const yellow = productColour({ form: 'tablet', actives: [curcumin, caffeine] });
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(yellow.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(b + 80);
    expect(g).toBeGreaterThan(b + 40);
    expect(productColour({ form: 'tablet', actives: [caffeine] })).toBe(WHITE);
    expect(mix([{ hex: '#000000', w: 1 }, { hex: '#ffffff', w: 1 }])).toBe('#808080');
  });
});

describe('real-life size', () => {
  it('sizes tablets, capsules, powders and vials like real products', () => {
    expect(realSpec({ form: 'tablet', actives: [{ ...caffeine, mg: 500 }] })).toMatchObject({ totalMg: 675, label: '12 mm round tablet' });
    expect(realSpec({ form: 'tablet', actives: [{ ...caffeine, mg: 1500 }] }).warn).toMatch(/swallow/);
    expect(realSpec({ form: 'capsule', actives: [{ ...caffeine, mg: 300 }] }).label).toBe('Size 0 capsule');
    expect(realSpec({ form: 'capsule', actives: [{ ...caffeine, mg: 900 }] }).label).toBe('Too big for one capsule');
    expect(realSpec({ form: 'injection', actives: [caffeine], volumeMl: 2 })).toMatchObject({ label: '2 mL vial', detail: '50 mg per mL' });
  });
});

describe('body model', () => {
  it('reads half-lives in hours, minutes and days, preferring adult values', () => {
    expect(parseHalfLife(['In neonates, the /T 1/2/ is approximately 3-4 days', 'In an average-sized adult the half-life of caffeine is approximately 5 hours.'])).toBe(5);
    expect(parseHalfLife(['Elimination 1/2 life in adults = 2.5-4.5 hours'])).toBe(3.5);
    expect(parseHalfLife(['half-life of 30 minutes'])).toBe(0.5);
    expect(parseHalfLife(['no numbers here'])).toBeUndefined();
  });
  it('reads bioavailability: explicit %, poor, or well absorbed', () => {
    expect(parseBioavailability(['Oral bioavailability is about 40% in adults.'])).toEqual({ f: 0.4, how: '40% reported' });
    expect(parseBioavailability(['Curcumin has poor oral bioavailability.'])).toEqual({ f: 0.05, how: 'reported as poor' });
    expect(parseBioavailability(['It is rapidly and completely absorbed.'])?.f).toBe(0.9);
    expect(parseBioavailability([])).toBeUndefined();
  });
  it('simulates: injections peak at once and deliver everything; tablets peak later than powders', () => {
    const rule = ruleOfFive(caffeine.props);
    const iv = simulate({ form: 'injection', mg: 100, halfLifeH: 5, rule });
    expect(iv.tmaxH).toBe(0);
    expect(iv.absorbedMg).toBe(100);
    const tab = simulate({ form: 'tablet', mg: 100, halfLifeH: 5, rule });
    const pow = simulate({ form: 'powder', mg: 100, halfLifeH: 5, rule });
    expect(tab.tmaxH).toBeGreaterThan(pow.tmaxH);
    expect(Math.max(...tab.points.map((p) => p.c))).toBe(100);
    expect(tab.absorbedMg).toBe(70); // estimated from the Rule of Five
    expect(simulate({ form: 'tablet', mg: 100, rule }).halfLifeAssumed).toBe(true);
    expect(simulate({ form: 'tablet', mg: 100, halfLifeH: 6, bio: { f: 0.05, how: 'reported as poor' }, rule }).absorbedMg).toBe(5);
  });
  it('routes swallowed forms through the gut and liver; injections skip them', () => {
    expect(journey('tablet').map((s) => s.id)).toEqual(['mouth', 'stomach', 'gut', 'liver', 'blood', 'target', 'clear']);
    expect(journey('injection').map((s) => s.id)).toEqual(['vein', 'blood', 'target', 'clear']);
  });
  it('finds interactions only when one record names the other compound', () => {
    const t = { text: 'Curcumin may change the effect of caffeine.', source: 'HSDB' };
    expect(findInteractions({ Curcumin: [t], Caffeine: [] }, ['Curcumin', 'Caffeine'])).toEqual([{ a: 'Curcumin', b: 'Caffeine', text: t }]);
    expect(findInteractions({ Curcumin: [{ text: 'Interacts with warfarin.', source: 'x' }] }, ['Curcumin', 'Caffeine'])).toEqual([]);
  });
  it('maps any PubChem section to sourced text, dropping "see more" pointers', () => {
    const r = mapSectionTexts(sec(['First fact.', 'For more Interactions (Complete) data, please visit the HSDB record page.', 'First fact.']));
    expect(r).toEqual([{ text: 'First fact.', source: 'Hazardous Substances Data Bank (HSDB)', url: 'https://pubchem.ncbi.nlm.nih.gov/source/hsdb/4334' }]);
  });
  it('gives pharmacist-style checks', () => {
    const base = { id: 'x', name: 'x', actives: [{ ...curcumin, props: { ...CURCUMIN_PROPS, xlogp: 3.2 } }], createdAt: '', updatedAt: '' };
    expect(realChecks({ ...base, form: 'tablet', excipients: [] }).map((c) => c.text).join(' ')).toMatch(/No disintegrant.*No lubricant/);
    expect(realChecks({ ...base, form: 'injection', excipients: ['Water for injection'] }).some((c) => /solubiliser/.test(c.text))).toBe(true);
  });
});

describe('safety gate', () => {
  it('refuses controlled substances by name without any lookup', async () => {
    const f = vi.fn(apis());
    const r = await loadActive('DL-methamphetamine', 100, f);
    expect(r.ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
  it('refuses compounds flagged by drug-control sources, and fails closed when legal data is down', async () => {
    expect(await loadActive('caffeine', 100, apis({ controlled: true }))).toMatchObject({ ok: false });
    localStorage.clear();
    const down = await loadActive('caffeine', 100, apis({ legalDown: true }));
    expect(down.ok).toBe(false);
    expect(!down.ok && down.reason).toMatch(/Could not check the legal status/);
  });
  it('adds an allowed compound with its real colour and properties', async () => {
    const r = await loadActive('curcumin', 100, apis());
    expect(r).toMatchObject({ ok: true, active: { name: 'Curcumin', cid: 969516, color: '#f2a20f', colorText: 'Orange-yellow', props: CURCUMIN_PROPS } });
  });
});

describe('storage', () => {
  it('saves, updates and deletes formulations in this browser', () => {
    const a = saveFormulation({ name: 'Test', form: 'tablet', actives: [curcumin], excipients: [] });
    expect(getFormulation(a.id)?.name).toBe('Test');
    const b = saveFormulation({ ...a, name: 'Renamed' });
    expect(b.id).toBe(a.id);
    expect(b.createdAt).toBe(a.createdAt);
    expect(JSON.parse(localStorage.getItem('biopulse:lab:v1')!)).toHaveLength(1);
    deleteFormulation(a.id);
    expect(getFormulation(a.id)).toBeUndefined();
  });
  it('ignores corrupted stored data', () => {
    localStorage.setItem('biopulse:lab:v1', JSON.stringify([{ id: 1 }, { id: 'a', name: 'n', form: 'pill', actives: [], excipients: [] }]));
    __resetLab();
    expect(getFormulation('a')).toBeUndefined();
  });
});

const app = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/lab" element={<LabPage />} />
        <Route path="/lab/new" element={<DesignerPage />} />
        <Route path="/lab/:id" element={<FormulationPage />} />
        <Route path="/lab/:id/edit" element={<DesignerPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('Drug Lab pages', () => {
  it('lab home offers the four forms and an empty list', () => {
    app('/lab');
    for (const f of ['tablet', 'capsule', 'powder', 'injection']) expect(screen.getByRole('link', { name: new RegExp(`Create ${f}`) })).toBeTruthy();
    expect(screen.getByText(/Nothing yet/)).toBeTruthy();
  });
  it('create → add curcumin → yellow + rule of five → save → test shows journey, curve, effects and interaction', async () => {
    vi.stubGlobal('fetch', apis());
    app('/lab/new?form=tablet&add=curcumin');
    await screen.findByText('Pure compound: Orange-yellow');
    expect(screen.getByText(/Passes all four rules/)).toBeTruthy();
    expect(screen.getByText(/Curcumin is orange-yellow, so the tablet takes its colour/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Add a compound'), { target: { value: 'caffeine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByText('Pure compound: White');
    fireEvent.click(screen.getByRole('button', { name: 'Create tablet' }));
    await screen.findByRole('heading', { name: 'Curcumin + Caffeine tablet' });
    fireEvent.click(screen.getByRole('button', { name: 'Test it' }));
    await screen.findByText('Journey through the body: tablet');
    await screen.findByText('TEST caffeine blocks adenosine receptors.');
    expect(screen.getByText('TEST curcumin may upset the stomach.')).toBeTruthy();
    expect(screen.getByText(/Known interaction: Curcumin \+ Caffeine/)).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/passes the Rule of Five, yet studies report it is poorly absorbed/)).toBeTruthy());
    expect(screen.getByText(/adding piperine/)).toBeTruthy();
    expect(screen.getByRole('img', { name: /Amount in the blood over time/ })).toBeTruthy();
  });
  it('blocks a controlled compound in the designer', async () => {
    vi.stubGlobal('fetch', apis());
    app('/lab/new?form=tablet');
    fireEvent.change(screen.getByLabelText('Add a compound'), { target: { value: 'morphine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByText(/controlled or dangerous substance, so it cannot be used/);
    expect(screen.getByRole('button', { name: 'Create tablet' }).hasAttribute('disabled')).toBe(true);
  });
  it('switching straight from one Create page to another starts fresh', async () => {
    render(
      <MemoryRouter initialEntries={['/lab/new?form=capsule']}>
        <Link to="/lab/new?form=injection">go</Link>
        <Routes>
          <Route path="/lab/new" element={<DesignerPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Create a capsule' })).toBeTruthy();
    fireEvent.click(screen.getByText('go'));
    expect(await screen.findByRole('heading', { name: 'Create an injection' })).toBeTruthy();
  });
  it('edit keeps the same medicine', async () => {
    const saved = saveFormulation({ name: 'Mine', form: 'capsule', actives: [caffeine], excipients: [] });
    app(`/lab/${saved.id}/edit`);
    expect(screen.getByRole('heading', { name: 'Edit Mine' })).toBeTruthy();
    fireEvent.change(screen.getByDisplayValue('Mine'), { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('heading', { name: 'Renamed' });
    expect(getFormulation(saved.id)?.name).toBe('Renamed');
  });
});

describe('body journey route', () => {
  it('passes every step of each form in order along a smooth path', async () => {
    const { routeFor, sampleRoute } = await import('../src/components/BodyJourney');
    for (const form of ['tablet', 'capsule', 'powder', 'injection'] as const) {
      const { pts, stops } = sampleRoute(routeFor(form));
      const order = journey(form).map((s) => stops[s.id]);
      expect(order.every((x) => typeof x === 'number')).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      expect(pts.length).toBeGreaterThan(order.length * 10);
    }
  });
  it('shows times for each step from the model', async () => {
    const { stepTimes } = await import('../src/pages/LabPages');
    const pk = simulate({ form: 'tablet', mg: 100, halfLifeH: 5, rule: ruleOfFive(caffeine.props) });
    const t = stepTimes('tablet', journey('tablet'), pk);
    expect(t[0]).toBe('0 min');
    expect(t[4]).toMatch(/^peak ≈ /);
    expect(t[6]).toMatch(/^mostly gone by ~/);
  });
});
