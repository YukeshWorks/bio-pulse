/**
 * Compound explorer data layer. Free, keyless, browser-side:
 *   PubChem PUG REST / PUG View (US NIH)  — identity, structure image, description, research suppliers
 *   Wikidata SPARQL (incl. LOTUS natural-products data) — organisms that contain the compound,
 *       taxon photos, compound classes and uses, legal status by jurisdiction
 *
 * SAFETY POLICY (enforced here, not just in the UI):
 *   - Compounds that are controlled/illegal anywhere, drug precursors, or potent toxins are
 *     "restricted": no supplier lists and no extraction/production details are returned for them.
 *   - The check fails CLOSED: if legal status cannot be loaded, suppliers are hidden.
 *   - "How it is obtained" is a general educational overview plus links to published research,
 *     never a step-by-step procedure.
 */

export interface CompoundIdentity {
  cid: number;
  title: string;
  formula?: string;
  weight?: string;
  iupac?: string;
  inchikey?: string;
  smiles?: string;
  imageUrl: string;
  pubchemUrl: string;
}

export interface Description {
  text: string;
  source: string;
  url?: string;
}

export type Kingdom = 'Plants' | 'Animals' | 'Fungi' | 'Bacteria' | 'Other organisms';

export interface Organism {
  qid: string;
  scientificName: string;
  commonName?: string;
  imageUrl?: string;
  kingdom: Kingdom;
  wikidataUrl: string;
  gbifUrl: string;
}

export interface LegalStatus {
  status: string;
  jurisdiction?: string;
}

export interface Supplier {
  name: string;
  url?: string;
}

export interface Restriction {
  restricted: boolean;
  reasons: string[];
  /** true when the legal check itself failed: treat as restricted for suppliers. */
  unverified: boolean;
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';

/**
 * Fetch JSON with a hard time limit so no section can spin forever. A slow or failing source makes
 * only its own section show "could not load"; legal-status failures keep suppliers hidden.
 */
async function getJson(f: Fetcher, url: string, signal?: AbortSignal, timeoutMs = 10_000): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await f(url, { signal: ctrl.signal, headers: { Accept: 'application/sparql-results+json, application/json' } });
    if (!res.ok) throw new Error(res.status === 404 ? 'not-found' : `HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    if (ctrl.signal.aborted && !signal?.aborted) throw new Error('timeout');
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);

/**
 * Remember successful results in this browser for 7 days so repeat searches are instant.
 * Storage may be unavailable (private mode): then it simply fetches every time.
 */
const CACHE_PREFIX = 'biopulse:compound:v2:';
const CACHE_TTL = 7 * 24 * 3600 * 1000;
export async function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const k = CACHE_PREFIX + key.toLowerCase();
  try {
    const hit = JSON.parse(localStorage.getItem(k) ?? 'null') as { at: number; v: T } | null;
    if (hit && Date.now() - hit.at < CACHE_TTL) return hit.v;
  } catch {
    /* no cache */
  }
  const v = await fn();
  try {
    localStorage.setItem(k, JSON.stringify({ at: Date.now(), v }));
  } catch {
    /* storage full or blocked */
  }
  return v;
}

// ---------------- PubChem ----------------

export async function autocomplete(q: string, f: Fetcher = fetch, signal?: AbortSignal): Promise<string[]> {
  if (q.trim().length < 2) return [];
  const j = await getJson(f, `https://pubchem.ncbi.nlm.nih.gov/rest/autocomplete/compound/${encodeURIComponent(q.trim())}/json?limit=8`, signal);
  return arr(j?.dictionary_terms?.compound).filter((s) => typeof s === 'string');
}

export function mapIdentity(j: any): CompoundIdentity | null {
  const p = arr(j?.PropertyTable?.Properties)[0];
  const cid = Number(p?.CID);
  if (!Number.isInteger(cid) || cid <= 0) return null;
  return {
    cid,
    title: String(p.Title ?? ''),
    formula: p.MolecularFormula,
    weight: p.MolecularWeight != null ? String(p.MolecularWeight) : undefined,
    iupac: p.IUPACName,
    inchikey: typeof p.InChIKey === 'string' && /^[A-Z]{14}-[A-Z]{10}-[A-Z]$/.test(p.InChIKey) ? p.InChIKey : undefined,
    smiles: p.CanonicalSMILES ?? p.ConnectivitySMILES ?? p.SMILES,
    imageUrl: `${PUG}/compound/cid/${cid}/PNG?image_size=300x300`,
    pubchemUrl: `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`,
  };
}

export async function lookupCompound(name: string, f: Fetcher = fetch, signal?: AbortSignal): Promise<CompoundIdentity | null> {
  const props = 'Title,MolecularFormula,MolecularWeight,IUPACName,InChIKey,CanonicalSMILES';
  try {
    return mapIdentity(await getJson(f, `${PUG}/compound/name/${encodeURIComponent(name.trim())}/property/${props}/JSON`, signal));
  } catch (e) {
    if (e instanceof Error && e.message === 'not-found') return null;
    throw e;
  }
}

export function mapDescriptions(j: any): Description[] {
  return arr(j?.InformationList?.Information)
    .filter((i) => typeof i?.Description === 'string' && i.Description.length > 20)
    .map((i) => ({ text: String(i.Description).replace(/\s+/g, ' ').trim(), source: String(i.DescriptionSourceName ?? 'PubChem'), url: /^https:\/\//.test(i.DescriptionURL ?? '') ? i.DescriptionURL : undefined }))
    .slice(0, 3);
}

export async function getDescriptions(cid: number, f: Fetcher = fetch, signal?: AbortSignal): Promise<Description[]> {
  return mapDescriptions(await getJson(f, `${PUG}/compound/cid/${cid}/description/JSON`, signal));
}

export async function getSynonyms(cid: number, f: Fetcher = fetch, signal?: AbortSignal): Promise<string[]> {
  const j = await getJson(f, `${PUG}/compound/cid/${cid}/synonyms/JSON`, signal);
  return arr(arr(j?.InformationList?.Information)[0]?.Synonym).filter((s) => typeof s === 'string').slice(0, 60);
}

/** PubChem "source categories": research-chemical vendors, plus regulatory sources used as a safety signal. */
export function mapCategories(j: any): { suppliers: Supplier[]; regulatorySources: string[] } {
  const cats = arr(j?.SourceCategories?.Categories);
  const vendors = cats.find((c) => /chemical vendors/i.test(c?.Category ?? ''));
  const seen = new Set<string>();
  const suppliers: Supplier[] = [];
  for (const s of arr(vendors?.Sources)) {
    const name = String(s?.SourceName ?? '').trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const url = typeof s?.SourceRecordURL === 'string' && /^https:\/\//.test(s.SourceRecordURL) ? s.SourceRecordURL : undefined;
    suppliers.push({ name, url });
  }
  const regulatorySources = cats
    .flatMap((c) => arr(c?.Sources).map((s) => String(s?.SourceName ?? '')))
    .filter((n) => /\bDEA\b|drug enforcement|UNODC|EMCDDA|EUDA|controlled substance|narcotic/i.test(n));
  return { suppliers: suppliers.slice(0, 40), regulatorySources: [...new Set(regulatorySources)] };
}

export async function getCategories(cid: number, f: Fetcher = fetch, signal?: AbortSignal) {
  return mapCategories(await getJson(f, `https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/categories/compound/${cid}/JSON`, signal));
}

// ---------------- Wikidata (LOTUS natural products, legal status, classes) ----------------
// Fast path (verified against the live services): the Action API finds the item by InChIKey and
// reads only the needed claims; SPARQL is used only for taxon details by item id (VALUES), which is
// quick. The earlier InChIKey + label-join SPARQL query could hang for over 60 s.

const KINGDOMS: Record<string, Kingdom> = { Q756: 'Plants', Q729: 'Animals', Q764: 'Fungi', Q10876: 'Bacteria' };
const INCHIKEY = /^[A-Z]{14}-[A-Z]{10}-[A-Z]$/;
const QID = /^Q\d+$/;

/** InChIKeys are inserted into search text, so only the strict format is ever accepted. */
export function assertInchiKey(k: string) {
  if (!INCHIKEY.test(k)) throw new Error('invalid InChIKey');
}

const bindings = (j: any): any[] => arr(j?.results?.bindings);
const val = (b: any, k: string): string | undefined => (typeof b?.[k]?.value === 'string' ? b[k].value : undefined);
const qidOf = (uri?: string) => (uri && /\/entity\/(Q\d+)$/.exec(uri)?.[1]) || undefined;

/** Commons file URL -> small https thumbnail. */
export function thumb(commonsUrl?: string, width = 240): string | undefined {
  if (!commonsUrl) return undefined;
  const u = commonsUrl.replace(/^http:/, 'https:');
  return /^https:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\//.test(u) ? `${u}?width=${width}` : undefined;
}

const wdApi = (params: Record<string, string>) => `https://www.wikidata.org/w/api.php?${new URLSearchParams({ ...params, format: 'json', origin: '*' })}`;

export function searchItemUrl(inchikey: string): string {
  assertInchiKey(inchikey);
  return wdApi({ action: 'query', list: 'search', srsearch: `haswbstatement:P235=${inchikey}`, srlimit: '1' });
}

export function mapItemSearch(j: any): string | null {
  const t = arr(j?.query?.search)[0]?.title;
  return typeof t === 'string' && QID.test(t) ? t : null;
}

export interface ClaimRef {
  id: string;
  jurisdictions: string[];
}

/** wbgetclaims -> item ids of the claim values (+ "applies to jurisdiction" qualifiers). */
export function mapClaims(j: any, prop: string): ClaimRef[] {
  return arr(j?.claims?.[prop])
    .filter((c) => c?.rank !== 'deprecated')
    .map((c) => ({
      id: c?.mainsnak?.datavalue?.value?.id,
      jurisdictions: arr(c?.qualifiers?.P1001).map((q) => q?.datavalue?.value?.id).filter((x) => typeof x === 'string' && QID.test(x)),
    }))
    .filter((c) => typeof c.id === 'string' && QID.test(c.id));
}

export function mapLabels(j: any): Map<string, string> {
  const m = new Map<string, string>();
  for (const [id, e] of Object.entries<any>(j?.entities ?? {})) {
    const l = e?.labels?.en?.value;
    if (typeof l === 'string') m.set(id, l);
  }
  return m;
}

export function taxaQuery(qids: string[]): string {
  const ids = qids.filter((q) => QID.test(q));
  return `SELECT ?taxon ?name ?common ?image ?k WHERE {
  VALUES ?taxon { ${ids.map((q) => `wd:${q}`).join(' ')} }
  ?taxon wdt:P225 ?name .
  OPTIONAL { ?taxon wdt:P1843 ?common . FILTER(LANG(?common) = "en") }
  OPTIONAL { ?taxon wdt:P18 ?image }
  OPTIONAL { VALUES ?k { wd:Q756 wd:Q729 wd:Q764 wd:Q10876 } ?taxon wdt:P171* ?k }
}`;
}

export function mapOrganisms(j: any): Organism[] {
  const byQid = new Map<string, Organism>();
  for (const b of bindings(j)) {
    const qid = qidOf(val(b, 'taxon'));
    const name = val(b, 'name');
    if (!qid || !name) continue;
    const kingdom = KINGDOMS[qidOf(val(b, 'k')) ?? ''];
    const existing = byQid.get(qid);
    if (existing) {
      existing.commonName ??= val(b, 'common');
      existing.imageUrl ??= thumb(val(b, 'image'));
      if (kingdom && existing.kingdom === 'Other organisms') existing.kingdom = kingdom;
      continue;
    }
    byQid.set(qid, {
      qid,
      scientificName: name,
      commonName: val(b, 'common'),
      imageUrl: thumb(val(b, 'image')),
      kingdom: kingdom ?? 'Other organisms',
      wikidataUrl: `https://www.wikidata.org/wiki/${qid}`,
      gbifUrl: `https://www.gbif.org/species/search?q=${encodeURIComponent(name)}`,
    });
  }
  return [...byQid.values()].sort((a, b) => Number(Boolean(b.imageUrl)) - Number(Boolean(a.imageUrl)) || a.scientificName.localeCompare(b.scientificName));
}

// --- loaders (memoised per InChIKey so organisms and facts share one item lookup) ---
const itemCache = new Map<string, Promise<string | null>>();
export function findItem(inchikey: string, f: Fetcher = fetch): Promise<string | null> {
  const key = inchikey;
  if (!itemCache.has(key)) {
    const p = getJson(f, searchItemUrl(inchikey)).then(mapItemSearch);
    p.catch(() => itemCache.delete(key));
    itemCache.set(key, p);
  }
  return itemCache.get(key)!;
}
export const __clearItemCache = () => itemCache.clear();

async function claims(qid: string, prop: string, f: Fetcher, signal?: AbortSignal) {
  return mapClaims(await getJson(f, wdApi({ action: 'wbgetclaims', entity: qid, property: prop }), signal), prop);
}

async function labels(qids: string[], f: Fetcher, signal?: AbortSignal): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const uniq = [...new Set(qids)].filter((q) => QID.test(q));
  for (let i = 0; i < uniq.length; i += 50) {
    const j = await getJson(f, wdApi({ action: 'wbgetentities', ids: uniq.slice(i, i + 50).join('|'), props: 'labels', languages: 'en' }), signal);
    mapLabels(j).forEach((v, k) => out.set(k, v));
  }
  return out;
}

export async function getOrganisms(inchikey: string, f: Fetcher = fetch, signal?: AbortSignal): Promise<Organism[]> {
  const item = await findItem(inchikey, f);
  if (!item) return [];
  const taxa = [...new Set((await claims(item, 'P703', f, signal)).map((c) => c.id))].slice(0, 400);
  if (!taxa.length) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < taxa.length; i += 100) chunks.push(taxa.slice(i, i + 100));
  try {
    const results = await Promise.all(chunks.map((c) => getJson(f, `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(taxaQuery(c))}`, signal, 15_000)));
    const merged = { results: { bindings: results.flatMap((r) => bindings(r)) } };
    const orgs = mapOrganisms(merged);
    if (orgs.length) return orgs;
  } catch {
    /* fall through to the label-only fallback below */
  }
  // Fallback without the query service: names only (no photos or kingdom grouping).
  const names = await labels(taxa, f, signal);
  return mapOrganisms({ results: { bindings: taxa.filter((q) => names.has(q)).map((q) => ({ taxon: { value: `http://www.wikidata.org/entity/${q}` }, name: { value: names.get(q) } })) } });
}

export async function getFacts(inchikey: string, f: Fetcher = fetch, signal?: AbortSignal): Promise<{ classes: string[]; uses: string[]; legal: LegalStatus[] }> {
  const item = await findItem(inchikey, f);
  if (!item) return { classes: [], uses: [], legal: [] }; // not on Wikidata: no records (other safety checks still apply)
  const [p31, p279, p366, p3493] = await Promise.all(['P31', 'P279', 'P366', 'P3493'].map((p) => claims(item, p, f, signal)));
  const names = await labels([...p31, ...p279, ...p366, ...p3493].flatMap((c) => [c.id, ...c.jurisdictions]), f, signal);
  const lab = (c: ClaimRef) => names.get(c.id);
  const legal: LegalStatus[] = [];
  for (const c of p3493) {
    const status = lab(c);
    if (!status) continue;
    const jurs = c.jurisdictions.map((q) => names.get(q)).filter(Boolean) as string[];
    if (jurs.length) for (const j of jurs) legal.push({ status, jurisdiction: j });
    else legal.push({ status });
  }
  return {
    classes: [...new Set([...p31, ...p279].map(lab).filter(Boolean) as string[])].slice(0, 12),
    uses: [...new Set(p366.map(lab).filter(Boolean) as string[])].slice(0, 12),
    legal,
  };
}

// ---------------- Safety ----------------

/**
 * Names (lower-case) of internationally controlled drugs, common precursors and potent toxins.
 * Matching any PubChem title/synonym marks the compound restricted. This list is a conservative
 * backstop; Wikidata legal status and PubChem regulatory sources are also checked.
 */
export const RESTRICTED_NAMES = new Set([
  // opioids & opiates
  'morphine', 'heroin', 'diacetylmorphine', 'codeine', 'thebaine', 'oripavine', 'oxycodone', 'hydrocodone', 'fentanyl', 'carfentanil', 'methadone', 'opium', 'tramadol', 'buprenorphine', 'pethidine', 'meperidine', 'tapentadol',
  // stimulants
  'cocaine', 'ecgonine', 'amphetamine', 'methamphetamine', 'metamfetamine', 'methylamphetamine', 'desoxyephedrine', 'levomethamphetamine', 'dexamfetamine', 'dextroamphetamine', 'lisdexamfetamine', 'benzphetamine', 'fenethylline', 'cathinone', 'cathine', 'methcathinone', 'mephedrone', 'mdpv', 'methylphenidate', 'ephedrine', 'pseudoephedrine', 'norephedrine', 'phenylpropanolamine',
  // psychedelics & dissociatives
  'lsd', 'lysergide', 'lysergic acid diethylamide', 'lysergic acid', 'ergine', 'psilocybin', 'psilocin', 'mescaline', 'dmt', 'n,n-dimethyltryptamine', '5-meo-dmt', 'bufotenine', 'ibogaine', 'mdma', 'mda', 'mdea', 'ketamine', 'phencyclidine', 'pcp', 'salvinorin a', 'dom', '2c-b',
  // cannabinoids
  'tetrahydrocannabinol', 'thc', 'dronabinol', 'delta-9-tetrahydrocannabinol', 'cannabis', 'hashish', 'jwh-018',
  // depressants
  'ghb', 'gamma-hydroxybutyric acid', 'sodium oxybate', 'gamma-butyrolactone', 'gbl', 'methaqualone', 'flunitrazepam', 'diazepam', 'alprazolam', 'phenobarbital',
  // precursors
  'safrole', 'isosafrole', 'piperonal', 'phenylacetone', 'p2p', '1-phenyl-2-propanone', 'n-acetylanthranilic acid', 'anthranilic acid', 'acetic anhydride', 'piperonyl methyl ketone', '3,4-mdp-2-p', 'ergometrine', 'ergotamine', 'nphp', '4-anpp',
  // potent toxins / chemical-weapons related
  'ricin', 'abrin', 'saxitoxin', 'tetrodotoxin', 'aconitine', 'strychnine', 'batrachotoxin', 'conotoxin', 'botulinum toxin', 'palytoxin', 'maitotoxin', 'brevetoxin', 'cicutoxin', 'coniine', 'amatoxin', 'alpha-amanitin', 'colchicine', 'nicotine sulfate', 'sarin', 'soman', 'tabun', 'vx', 'sulfur mustard', 'cyanide', 'hydrogen cyanide', 'amygdalin',
]);

const LEGAL_RESTRICTED = /schedule|controlled|prohibited|illegal|narcotic|psychotropic|class [abc]\b|anlage|banned|precursor|list [i1]\b|\bsch\.|NDPS|\bS[89]\b/i;
/** Labels that only mean pharmacy/prescription medicine (not illegal): AU S2–S4, India Schedule G/H/H1, OTC, Rx. */
const MEDICINE_ONLY = /(\b(S|Schedule )[234]\b.*Australia|Australia.*\b(S|Schedule )[234]\b|Schedule (G|H1?)\b|over[- ]the[- ]counter|\bOTC\b|prescription|\bRx\b|\bGSL\b|\bPOM\b|pharmacy)/i;

/** True when a legal-status label means the compound is controlled, prohibited or a regulated precursor. */
export function isRestrictiveStatus(status: string): boolean {
  if (MEDICINE_ONLY.test(status) && !/Schedule X|NDPS|\bS[89]\b|Schedule I\b|controlled|narcotic|psychotropic|prohibited/i.test(status)) return false;
  return LEGAL_RESTRICTED.test(status);
}

const STEREO_PREFIX = /^(?:\(?[±+-]\)?-?|\((?:r|s|rs|r,s|±)\)-|(?:dl|d|l|rac|r|s|levo|dextro)-)+/;
const SALT_SUFFIX = /\s+(?:hydrochloride|dihydrochloride|hcl|hydrobromide|sulfate|sulphate|bisulfate|phosphate|tartrate|bitartrate|citrate|acetate|maleate|fumarate|mesylate|salt|base|free base|freebase|monohydrate|dihydrate|hydrate|anhydrous|racemate|\(\d:\d\))+$/;

/** Lower-case a name and strip stereo prefixes (DL-, (+)-, (S)-, levo-…) and salt/hydrate suffixes. */
export function normaliseName(n: string): string {
  let s = n.toLowerCase().trim().replace(/\s+/g, ' ');
  for (let i = 0; i < 3; i++) s = s.replace(STEREO_PREFIX, '').replace(SALT_SUFFIX, '').trim();
  return s;
}

const LONG_RESTRICTED = [...RESTRICTED_NAMES].filter((n) => n.length >= 6);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LONG_RESTRICTED_RE = new RegExp(`(?:^|[^a-z0-9])(${LONG_RESTRICTED.map(escapeRe).join('|')})(?:$|[^a-z0-9])`);

/**
 * Returns the restricted name a compound name refers to, or undefined. Catches variants such as
 * "DL-methamphetamine", "(+)-cocaine hydrochloride" or "morphine sulfate pentahydrate" (whole-word
 * match for names of 6+ letters; short names like "lsd" must match exactly).
 */
export function matchRestrictedName(name: string): string | undefined {
  const n = normaliseName(name);
  if (RESTRICTED_NAMES.has(n)) return n;
  return LONG_RESTRICTED_RE.exec(n)?.[1];
}

const PROCEDURE_WORDS = /\b(extract\w*|synthes\w*|synthetic route|produc\w*|manufactur\w*|make|making|cook\w*|isolat\w*|purif\w*|precursor\w*|recipe|how to|grow\w*|cultivat\w*|refin\w*)\b/i;

/**
 * True when a free-text search combines a controlled/dangerous compound with production words
 * (e.g. "methamphetamine extraction"). The search pages refuse to run those queries.
 */
export function isRestrictedProcedureQuery(q: string): boolean {
  if (!PROCEDURE_WORDS.test(q)) return false;
  const words = q.toLowerCase().split(/[^a-z0-9(),+±-]+/).filter(Boolean);
  if (matchRestrictedName(q)) return true;
  for (let i = 0; i < words.length; i++) for (let len = 1; len <= 3; len++) if (matchRestrictedName(words.slice(i, i + len).join(' '))) return true;
  return false;
}

export function assessRestriction(input: { names: string[]; legal: LegalStatus[] | null; regulatorySources: string[] | null }): Restriction {
  const reasons: string[] = [];
  const hit = input.names.map(matchRestrictedName).find(Boolean);
  if (hit) reasons.push(`“${hit}” is on BioPulse’s list of controlled drugs, precursors and dangerous toxins`);
  const legalHits = (input.legal ?? []).filter((l) => isRestrictiveStatus(l.status));
  if (legalHits.length) reasons.push(`Listed as ${legalHits[0].status}${legalHits[0].jurisdiction ? ` (${legalHits[0].jurisdiction})` : ''}${legalHits.length > 1 ? ` and ${legalHits.length - 1} more` : ''}`);
  if (input.regulatorySources?.length) reasons.push(`Tracked by drug-control sources (${input.regulatorySources.slice(0, 2).join(', ')})`);
  const unverified = input.legal === null || input.regulatorySources === null;
  return { restricted: reasons.length > 0, reasons, unverified };
}

/** Suppliers may be shown only for a compound positively checked as not restricted. */
export const canShowSuppliers = (r: Restriction) => !r.restricted && !r.unverified;

// ---------------- Plain-language helpers ----------------

export function indiaStatus(legal: LegalStatus[] | null): LegalStatus[] {
  return (legal ?? []).filter((l) => /india/i.test(l.jurisdiction ?? '') || /india|NDPS/i.test(l.status));
}

/** General, non-procedural overview of how natural compounds are obtained (educational). */
export const OBTAINING_OVERVIEW = [
  { title: 'From living sources', text: 'Many natural compounds are isolated from plants, fungi, microbes or animals, usually by separating them with solvents and then purifying them in a laboratory.' },
  { title: 'Chemical synthesis', text: 'Most compounds sold for research or industry are made in chemical plants from simpler starting materials, which gives purer and more consistent products.' },
  { title: 'Biotechnology', text: 'Some are produced by engineered yeast or bacteria in fermentation tanks (for example several vitamins and flavours), which can be more sustainable.' },
];

export const BROWSE_CATEGORIES: { name: string; blurb: string; examples: string[] }[] = [
  { name: 'Vitamins', blurb: 'Nutrients the body needs in small amounts', examples: ['Ascorbic acid', 'Cholecalciferol', 'Riboflavin', 'Retinol'] },
  { name: 'Spices & flavours', blurb: 'What gives food its taste and smell', examples: ['Capsaicin', 'Piperine', 'Vanillin', 'Cinnamaldehyde', 'Menthol'] },
  { name: 'Plant colours', blurb: 'Pigments in fruits, vegetables and flowers', examples: ['Curcumin', 'Beta-carotene', 'Lycopene', 'Chlorophyll a'] },
  { name: 'Medicines from nature', blurb: 'Drugs discovered in plants and microbes', examples: ['Artemisinin', 'Quinine', 'Paclitaxel', 'Salicylic acid', 'Penicillin G'] },
  { name: 'Antioxidants', blurb: 'Studied for protecting cells', examples: ['Quercetin', 'Resveratrol', 'Epigallocatechin gallate', 'Astaxanthin'] },
  { name: 'Scents & oils', blurb: 'Fragrance molecules from essential oils', examples: ['Limonene', 'Linalool', 'Eugenol', 'Geraniol'] },
  { name: 'Everyday stimulants', blurb: 'Found in drinks people use daily', examples: ['Caffeine', 'Theobromine', 'Theanine'] },
  { name: 'From animals & the sea', blurb: 'Compounds made by animals and marine life', examples: ['Taurine', 'Squalene', 'Melatonin', 'Fucoxanthin'] },
];

// ---------------- Organism photos (iNaturalist fallback) ----------------

export interface InatInfo {
  imageUrl?: string;
  credit?: string;
  commonName?: string;
  kingdom?: Kingdom;
  url?: string;
}

const INAT_KINGDOM: Record<string, Kingdom> = {
  Plantae: 'Plants',
  Fungi: 'Fungi',
  Animalia: 'Animals',
  Mammalia: 'Animals',
  Aves: 'Animals',
  Reptilia: 'Animals',
  Amphibia: 'Animals',
  Actinopterygii: 'Animals',
  Mollusca: 'Animals',
  Arachnida: 'Animals',
  Insecta: 'Animals',
};
const INAT_IMG = /^https:\/\/(inaturalist-open-data\.s3\.amazonaws\.com|static\.inaturalist\.org)\//;

/** Map an iNaturalist /v1/taxa search result; only an exact scientific-name match is accepted. */
export function mapInat(j: any, scientificName: string): InatInfo {
  const t = arr(j?.results).find((r) => typeof r?.name === 'string' && r.name.toLowerCase() === scientificName.toLowerCase());
  if (!t) return {};
  const photo = t.default_photo;
  const img = typeof photo?.medium_url === 'string' && INAT_IMG.test(photo.medium_url) ? photo.medium_url : undefined;
  return {
    imageUrl: img,
    credit: img && typeof photo?.attribution === 'string' ? `${photo.attribution} · iNaturalist` : undefined,
    commonName: typeof t.preferred_common_name === 'string' ? t.preferred_common_name : undefined,
    kingdom: INAT_KINGDOM[t.iconic_taxon_name],
    url: Number.isInteger(t.id) ? `https://www.inaturalist.org/taxa/${t.id}` : undefined,
  };
}

export async function getInatInfo(scientificName: string, f: Fetcher = fetch): Promise<InatInfo> {
  const url = `https://api.inaturalist.org/v1/taxa?${new URLSearchParams({ q: scientificName, per_page: '3' })}`;
  return mapInat(await getJson(f, url, undefined, 8_000), scientificName);
}

/** Capitalise only the first letter of a common name ("tea plant" -> "Tea plant"). */
export const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------- Typo-tolerant search ----------------
// PubChem autocomplete only matches prefixes ("curcmin" gives "Curacin C"), so suggestions combine
// three sources: an instant local fuzzy match over well-known compounds, NCBI's spelling corrector
// for PubChem (ESpell, verified live: "curcmin" -> "curcumin") and PubChem autocomplete.

/** Well-known, non-controlled compounds people often search for (matched locally, instantly). */
export const COMMON_COMPOUNDS = [
  ...new Set([
    ...BROWSE_CATEGORIES.flatMap((c) => c.examples),
    'Aspirin', 'Paracetamol', 'Ibuprofen', 'Glucose', 'Fructose', 'Sucrose', 'Lactose', 'Ethanol', 'Citric acid',
    'Nicotine', 'Capsaicin', 'Allicin', 'Gingerol', 'Thymol', 'Carvacrol', 'Camphor', 'Eucalyptol', 'Citral',
    'Anethole', 'Coumarin', 'Berberine', 'Ellagic acid', 'Gallic acid', 'Ferulic acid', 'Chlorogenic acid',
    'Caffeic acid', 'Rutin', 'Hesperidin', 'Naringenin', 'Apigenin', 'Luteolin', 'Kaempferol', 'Catechin',
    'Genistein', 'Daidzein', 'Lutein', 'Zeaxanthin', 'Anthocyanin', 'Cyanidin', 'Betanin', 'Tocopherol',
    'Thiamine', 'Niacin', 'Pyridoxine', 'Folic acid', 'Cyanocobalamin', 'Biotin', 'Pantothenic acid',
    'Phylloquinone', 'Ubiquinone', 'Glutathione', 'Creatine', 'Carnitine', 'Glycine', 'Glutamic acid',
    'Tryptophan', 'Tyrosine', 'Serotonin', 'Dopamine', 'Adrenaline', 'Histamine', 'Insulin', 'Cholesterol',
    'Testosterone', 'Estradiol', 'Progesterone', 'Cortisol', 'Lecithin', 'Pectin', 'Cellulose', 'Chitin',
    'Inulin', 'Xylitol', 'Stevioside', 'Glycyrrhizin', 'Saponin', 'Tannic acid', 'Lignin', 'Ginsenoside',
    'Withaferin A', 'Andrographolide', 'Azadirachtin', 'Nimbin', 'Pyrethrin', 'Rotenone', 'Digoxin',
    'Atropine', 'Colchicine', 'Vincristine', 'Vinblastine', 'Camptothecin', 'Podophyllotoxin', 'Galantamine',
    'Huperzine A', 'Reserpine', 'Theophylline', 'Arecoline', 'Solanine', 'Tomatine', 'Sulforaphane',
    'Indole-3-carbinol', 'Docosahexaenoic acid', 'Eicosapentaenoic acid', 'Linoleic acid',
    'Oleic acid', 'Palmitic acid', 'Lauric acid', 'Hyaluronic acid', 'Collagen', 'Keratin', 'Chondroitin',
    'Glucosamine', 'Lysine', 'Arginine', 'Citrulline', 'Spermidine', 'Nattokinase', 'Bromelain', 'Papain',
    'Streptomycin', 'Tetracycline', 'Erythromycin', 'Vancomycin', 'Amoxicillin', 'Rapamycin', 'Lovastatin',
    'Metformin', 'Ivermectin', 'Avermectin', 'Chloroquine', 'Hydroxychloroquine', 'Menthone', 'Pinene',
    'Myrcene', 'Caryophyllene', 'Humulene', 'Farnesene', 'Bisabolol', 'Chamazulene', 'Santalol', 'Vetiverol',
    'Benzaldehyde', 'Acetic acid', 'Lactic acid', 'Malic acid', 'Tartaric acid', 'Oxalic acid', 'Sorbitol',
    'Mannitol', 'Trehalose', 'Maltose', 'Starch', 'Agar', 'Alginic acid', 'Carrageenan',     'Phycocyanin', 'Chlorophyll b', 'Bixin', 'Crocin', 'Safranal', 'Carminic acid', 'Indigo', 'Juglone',
    'Lawsone', 'Emodin', 'Aloin', 'Hypericin', 'Silymarin', 'Silibinin', 'Baicalin', 'Honokiol', 'Magnolol',
    'Shikonin', 'Tanshinone', 'Ginkgolide', 'Bilobalide', 'Forskolin', 'Boswellic acid', 'Ursolic acid',
    'Oleanolic acid', 'Betulin', 'Betulinic acid', 'Lupeol', 'Beta-sitosterol', 'Stigmasterol', 'Ergosterol',
    'Astragaloside', 'Hordenine', 'Tyramine', 'Octopamine', 'Synephrine', 'Paraxanthine',
  ]),
]
  .filter((n) => !matchRestrictedName(n))
  .sort();

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

/** Damerau-Levenshtein (optimal string alignment) distance, stopping early past `max`. */
export function editDistance(a: string, b: string, max = 4): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

/**
 * Closest well-known compounds to what was typed, best first. A word counts as close when the
 * typing errors are small for its length (1 for short words, up to 3 for long ones), comparing
 * against the whole name and against a same-length start of it (so "curcum" finds Curcumin).
 */
export function fuzzyCompounds(q: string, limit = 5, names: string[] = COMMON_COMPOUNDS): string[] {
  const t = fold(q);
  if (t.length < 3) return [];
  const allowed = t.length <= 4 ? 1 : t.length <= 7 ? 2 : 3;
  const scored: { name: string; score: number }[] = [];
  for (const name of names) {
    const n = fold(name);
    if (n === t) {
      scored.push({ name, score: -1 });
      continue;
    }
    const whole = editDistance(t, n, allowed);
    const prefix = n.length > t.length ? editDistance(t, n.slice(0, t.length), allowed) + 0.5 : Infinity;
    const score = Math.min(whole, prefix);
    if (score <= allowed) scored.push({ name, score });
  }
  return scored.sort((a, b) => a.score - b.score || a.name.length - b.name.length).slice(0, limit).map((s) => s.name);
}

/** NCBI ESpell spelling correction for PubChem compound names; undefined when nothing changes. */
export async function spellCorrect(q: string, f: Fetcher = fetch, signal?: AbortSignal): Promise<string | undefined> {
  const term = q.trim();
  if (term.length < 3) return undefined;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await f(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/espell.fcgi?db=pccompound&term=${encodeURIComponent(term)}`, { signal: ctrl.signal });
    if (!res.ok) return undefined;
    return mapSpell(await res.text(), term);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export function mapSpell(xml: string, original: string): string | undefined {
  const m = /<CorrectedQuery>([^<]{1,120})<\/CorrectedQuery>/.exec(xml);
  const c = m?.[1]?.replace(/&amp;/g, '&').trim();
  return c && fold(c) !== fold(original) ? c : undefined;
}

export interface Suggestions {
  /** Spelling correction of the whole query, when the typed name looks misspelt. */
  corrected?: string;
  names: string[];
}

/** Suggestions for the search box: correction first, then PubChem matches, then local fuzzy matches. */
export async function suggestCompounds(q: string, f: Fetcher = fetch, signal?: AbortSignal): Promise<Suggestions> {
  const v = q.trim();
  if (v.length < 2) return { names: [] };
  const local = fuzzyCompounds(v);
  const [prefix, corrected] = await Promise.all([autocomplete(v, f, signal).catch(() => [] as string[]), spellCorrect(v, f, signal)]);
  const fromCorrection = corrected ? await autocomplete(corrected, f, signal).catch(() => [] as string[]) : [];
  const exactLocal = local.find((n) => fold(n) === fold(v));
  // A clear local match beats an unrelated PubChem prefix hit ("curcmin" -> Curcumin, not "Curacin C").
  const localFix = !corrected && !exactLocal && local.length && !prefix.some((p) => fold(p).startsWith(fold(v))) ? local[0] : undefined;
  const seen = new Set<string>();
  const names: string[] = [];
  for (const n of [...(corrected ? [corrected] : []), ...fromCorrection, ...local, ...prefix]) {
    const k = fold(n);
    if (!k || seen.has(k) || k === fold(v)) continue;
    seen.add(k);
    names.push(n);
  }
  return { corrected: corrected ?? localFix, names: names.slice(0, 8) };
}

/**
 * Look a name up; if PubChem has nothing, try the spelling correction and then the closest
 * well-known compound, so a misspelt search still lands on the right page.
 */
export async function resolveCompound(name: string, f: Fetcher = fetch, signal?: AbortSignal): Promise<{ identity: CompoundIdentity | null; correctedFrom?: string }> {
  const direct = await lookupCompound(name, f, signal);
  if (direct) return { identity: direct };
  const tries = [await spellCorrect(name, f, signal), fuzzyCompounds(name, 1)[0]].filter((x): x is string => Boolean(x) && fold(x!) !== fold(name));
  for (const t of [...new Set(tries)]) {
    const hit = await lookupCompound(t, f, signal).catch(() => null);
    if (hit) return { identity: hit, correctedFrom: name };
  }
  return { identity: null };
}

// ---------------- Availability (PubChem "Uses") ----------------

export interface UseFact {
  text: string;
  source: string;
  url?: string;
}
export interface Availability {
  /** Plain statements on where it occurs and what it is used in, each with its source. */
  facts: UseFact[];
  /** Use categories, e.g. "Cosmetics → Cosmetic colorant", from official classification lists. */
  categories: string[];
  /** Kinds of household products it appears in (Consumer Product Information Database). */
  products: string[];
}

const tidyCase = (w: string) => (/^[A-Z0-9 ]+$/.test(w) && w.length > 3 ? w.charAt(0) + w.slice(1).toLowerCase() : w);

/** "Flavouring Agent -> FLAVOURING_AGENTFood Additives -> COLOUR -> JECFA Functional Classes" -> "Flavouring Agent → Food Additives → Colour". */
export function cleanCategory(raw: string): string {
  return raw
    .split(/\s*->\s*/)
    .map((seg) => seg.replace(/\b[A-Z0-9]+(?:_[A-Z0-9]+)+(?=[A-Z][a-z]|\b)/g, '').trim())
    .filter((seg) => seg && !/JECFA|functional class|^S\d+\b|inventory/i.test(seg))
    .map(tidyCase)
    .slice(0, 3)
    .join(' → ');
}

/**
 * Read PubChem's "Uses" section and its subsections only. Manufacturing and method sections are
 * never read, so no production steps can appear.
 */
export function mapAvailability(j: any): Availability {
  const refs = new Map<number, { name: string; url?: string }>();
  for (const r of arr(j?.Record?.Reference)) {
    const url = typeof r?.URL === 'string' && /^https:\/\//.test(r.URL) ? r.URL : undefined;
    refs.set(Number(r?.ReferenceNumber), { name: String(r?.SourceName ?? 'PubChem'), url });
  }
  const facts: UseFact[] = [];
  const categories: string[] = [];
  const products: string[] = [];
  const seen = new Set<string>();
  const walk = (sections: any[]) => {
    for (const s of sections) {
      const heading = String(s?.TOCHeading ?? '');
      if (/method|synthes|production|formulation|impurit/i.test(heading) || (/manufactur/i.test(heading) && !/^use and manufacturing$/i.test(heading))) continue;
      const kind = /classification/i.test(heading) ? 'class' : /household|consumer product/i.test(heading) ? 'product' : /^uses$|consumer uses|industry uses|sources/i.test(heading) ? 'use' : null;
      for (const info of kind ? arr(s?.Information) : []) {
        const ref = refs.get(Number(info?.ReferenceNumber));
        for (const m of arr(info?.Value?.StringWithMarkup)) {
          const raw = String(m?.String ?? '').replace(/\s+/g, ' ').trim();
          if (kind === 'product') {
            const item = raw.replace(/^[•\-*]\s*/, '');
            if (raw !== item && item && !products.includes(item)) products.push(item);
            continue;
          }
          if (kind === 'class') {
            const chain = cleanCategory(raw);
            if (chain && !categories.includes(chain)) categories.push(chain);
            continue;
          }
          const text = raw.replace(/\[[^\]]{1,60}\]/g, '').replace(/\s+([;,.])/g, '$1').replace(/\s{2,}/g, ' ').replace(/[;\s]+$/, '').trim();
          if (text.length < 4 || text.length > 420 || /^for more|please visit|labels? match|^cir ingredient/i.test(text)) continue;
          const k = fold(text);
          if (seen.has(k)) continue;
          seen.add(k);
          facts.push({ text, source: ref?.name ?? 'PubChem', url: ref?.url });
        }
      }
      walk(arr(s?.Section));
    }
  };
  walk(arr(j?.Record?.Section));
  return { facts: facts.slice(0, 8), categories: categories.slice(0, 12), products: products.slice(0, 12) };
}

export async function getAvailability(cid: number, f: Fetcher = fetch, signal?: AbortSignal): Promise<Availability> {
  try {
    return mapAvailability(await getJson(f, `https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/${cid}/JSON?heading=Uses`, signal));
  } catch (e) {
    if (e instanceof Error && e.message === 'not-found') return { facts: [], categories: [], products: [] };
    throw e;
  }
}

/** Short headline groups from use categories ("Cosmetics → Skin conditioning" -> "Cosmetics"). */
export function areasOf(a: Availability): string[] {
  return [...new Set(a.categories.map((c) => c.split(' → ')[0]))].slice(0, 6);
}

// ---------------- Drug Lab data (properties, colour, pharmacology text) ----------------

export interface DrugProps {
  mw?: number;
  xlogp?: number;
  hbd?: number;
  hba?: number;
  tpsa?: number;
  rotb?: number;
}

const n = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));

export function mapDrugProps(j: any): DrugProps {
  const p = arr(j?.PropertyTable?.Properties)[0] ?? {};
  return { mw: n(p.MolecularWeight), xlogp: n(p.XLogP), hbd: n(p.HBondDonorCount), hba: n(p.HBondAcceptorCount), tpsa: n(p.TPSA), rotb: n(p.RotatableBondCount) };
}

export async function getDrugProps(cid: number, f: Fetcher = fetch, signal?: AbortSignal): Promise<DrugProps> {
  return mapDrugProps(await getJson(f, `${PUG}/compound/cid/${cid}/property/MolecularWeight,XLogP,HBondDonorCount,HBondAcceptorCount,TPSA,RotatableBondCount/JSON`, signal));
}

export interface SourcedText {
  text: string;
  source: string;
  url?: string;
}

/** Every text value in a PUG View section, with its source; "see more" pointers are dropped. */
export function mapSectionTexts(j: any, max = 4, maxLen = 600): SourcedText[] {
  const refs = new Map<number, { name: string; url?: string }>();
  for (const r of arr(j?.Record?.Reference)) refs.set(Number(r?.ReferenceNumber), { name: String(r?.SourceName ?? 'PubChem'), url: typeof r?.URL === 'string' && /^https:\/\//.test(r.URL) ? r.URL : undefined });
  const out: SourcedText[] = [];
  const seen = new Set<string>();
  const walk = (sections: any[]) => {
    for (const s of sections) {
      for (const info of arr(s?.Information)) {
        const ref = refs.get(Number(info?.ReferenceNumber));
        for (const m of arr(info?.Value?.StringWithMarkup)) {
          let text = String(m?.String ?? '').replace(/\s+/g, ' ').trim();
          if (text.length < 4 || /^for more|please visit/i.test(text)) continue;
          if (text.length > maxLen) text = `${text.slice(0, maxLen).replace(/\s+\S*$/, '')}…`;
          const k = fold(text).slice(0, 80);
          if (seen.has(k)) continue;
          seen.add(k);
          out.push({ text, source: ref?.name ?? 'PubChem', url: ref?.url });
        }
      }
      walk(arr(s?.Section));
    }
  };
  walk(arr(j?.Record?.Section));
  return out.slice(0, max);
}

/** One named PubChem section (e.g. "Mechanism of Action"); a missing section is an empty list. */
export async function getSectionTexts(cid: number, heading: string, f: Fetcher = fetch, signal?: AbortSignal, max = 4): Promise<SourcedText[]> {
  const h = encodeURIComponent(heading).replace(/%20/g, '+').replace(/%2F/gi, '/');
  try {
    return mapSectionTexts(await getJson(f, `https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/${cid}/JSON?heading=${h}`, signal), max);
  } catch (e) {
    if (e instanceof Error && e.message === 'not-found') return [];
    throw e;
  }
}
