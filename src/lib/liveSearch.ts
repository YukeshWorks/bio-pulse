/**
 * Live "search everywhere": queries free, official/open scholarly APIs directly from the browser.
 * No keys, no server, no cost. Each source is independent: one failing never blocks the others.
 *
 *   Europe PMC   https://europepmc.org/RestfulWebService        papers + preprints (bioRxiv, medRxiv, …)
 *   PubMed       https://www.ncbi.nlm.nih.gov/books/NBK25501/   biomedical journals (E-utilities, JSON)
 *   ClinicalTrials.gov  https://clinicaltrials.gov/data-api/api  trial registrations (API v2)
 *   OpenAlex     https://docs.openalex.org/                     open index of scholarly works
 *   Crossref     https://api.crossref.org/                      DOI metadata from every major publisher
 *   DOAJ         https://doaj.org/api/                          open-access journal articles
 *   openFDA      https://open.fda.gov/apis/drug/label/          official US drug labels (DailyMed)
 *
 * Results are shown as the sources describe them. BioPulse does NOT validate, classify or summarise
 * live results; evidence labels come only from source metadata, and "peer-reviewed" is used only
 * where the source marks a journal article (Europe PMC MED / PubMed non-preprint).
 */

export type LiveSourceId = 'europepmc' | 'pubmed' | 'clinicaltrials' | 'openalex' | 'crossref' | 'doaj' | 'openfda';

export type LiveKind = 'peer-reviewed' | 'preprint' | 'journal-article' | 'trial' | 'patent' | 'drug-label' | 'other';

export interface LiveResult {
  key: string;
  source: LiveSourceId;
  title: string;
  url: string;
  authors?: string;
  venue?: string;
  date?: string;
  kind: LiveKind;
  doi?: string;
  pmid?: string;
  nct?: string;
  extra?: string;
  alsoIn: { source: LiveSourceId; url: string }[];
}

export const LIVE_SOURCES: { id: LiveSourceId; name: string; covers: string; docs: string }[] = [
  { id: 'europepmc', name: 'Europe PMC', covers: 'Papers and preprints (incl. bioRxiv, medRxiv)', docs: 'https://europepmc.org/RestfulWebService' },
  { id: 'pubmed', name: 'PubMed', covers: 'Biomedical journal articles', docs: 'https://www.ncbi.nlm.nih.gov/books/NBK25501/' },
  { id: 'clinicaltrials', name: 'ClinicalTrials.gov', covers: 'Registered clinical trials', docs: 'https://clinicaltrials.gov/data-api/api' },
  { id: 'openalex', name: 'OpenAlex', covers: 'Open index of scholarly works across all fields', docs: 'https://docs.openalex.org/' },
  { id: 'crossref', name: 'Crossref', covers: 'Articles, preprints and book chapters from every major publisher', docs: 'https://api.crossref.org/swagger-ui/index.html' },
  { id: 'doaj', name: 'DOAJ', covers: 'Free-to-read open-access journal articles', docs: 'https://doaj.org/api/docs' },
  { id: 'openfda', name: 'FDA drug labels', covers: 'Official US medicine labels (prescription and over-the-counter)', docs: 'https://open.fda.gov/apis/drug/label/' },
];

export const KIND_LABEL: Record<LiveKind, string> = {
  'peer-reviewed': 'Peer-reviewed study',
  preprint: 'Preprint · not peer-reviewed',
  'journal-article': 'Journal article · review status not stated',
  trial: 'Clinical trial registration',
  patent: 'Patent filing · not proof it works',
  'drug-label': 'Official drug label (US FDA)',
  other: 'Other record',
};

/** Results fetched per source per page ("Load more" fetches the next page). */
export const PER_SOURCE = 50;

/** Malformed responses (non-arrays) are treated as empty rather than crashing the page. */
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);

const clean = (s: unknown): string =>
  String(s ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.$/, '');

const normDoi = (d: unknown): string | undefined => {
  const s = String(d ?? '')
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .trim()
    .toLowerCase();
  return /^10\.\d{4,9}\/\S+$/.test(s) ? s : undefined;
};

const isoDate = (s: unknown): string | undefined => {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(String(s ?? ''));
  if (!m) return undefined;
  return [m[1], m[2], m[3]].filter(Boolean).join('-');
};

function shortAuthors(list: string[]): string | undefined {
  const a = list.filter(Boolean);
  if (!a.length) return undefined;
  return a.length > 3 ? `${a.slice(0, 3).join(', ')} et al.` : a.join(', ');
}

// ---------- Europe PMC ----------
export function mapEuropePmc(json: any): LiveResult[] {
  return arr(json?.resultList?.result)
    .map((r: any): LiveResult | null => {
      if (!r?.id || !r?.source || !r?.title) return null;
      const src = String(r.source);
      const kind: LiveKind = src === 'MED' ? 'peer-reviewed' : src === 'PPR' ? 'preprint' : src === 'PAT' ? 'patent' : 'other';
      return {
        key: '',
        source: 'europepmc',
        title: clean(r.title),
        url: `https://europepmc.org/article/${encodeURIComponent(src)}/${encodeURIComponent(r.id)}`,
        authors: r.authorString ? clean(r.authorString) : undefined,
        venue: r.journalTitle ? clean(r.journalTitle) : src === 'PPR' ? clean(r.bookOrReportDetails?.publisher ?? 'Preprint server') : undefined,
        date: isoDate(r.firstPublicationDate ?? r.pubYear),
        kind,
        doi: normDoi(r.doi),
        pmid: src === 'MED' && /^\d+$/.test(String(r.pmid ?? '')) ? String(r.pmid) : undefined,
        alsoIn: [],
      };
    })
    .filter(Boolean) as LiveResult[];
}

// ---------- PubMed (esummary JSON) ----------
export function mapPubmedSummary(json: any): LiveResult[] {
  const res = json?.result ?? {};
  return arr(res.uids)
    .map((uid: string): LiveResult | null => {
      const r = res[uid];
      if (!r?.title || !/^\d+$/.test(uid)) return null;
      const types: string[] = r.pubtype ?? [];
      const doi = normDoi((r.articleids ?? []).find((a: any) => a?.idtype === 'doi')?.value);
      return {
        key: '',
        source: 'pubmed',
        title: clean(r.title),
        url: `https://pubmed.ncbi.nlm.nih.gov/${uid}/`,
        authors: shortAuthors((r.authors ?? []).map((a: any) => a?.name)),
        venue: r.fulljournalname || r.source || undefined,
        date: isoDate(String(r.sortpubdate ?? '').replace(/\//g, '-')),
        kind: types.includes('Preprint') ? 'preprint' : 'peer-reviewed',
        doi,
        pmid: uid,
        alsoIn: [],
      };
    })
    .filter(Boolean) as LiveResult[];
}

// ---------- ClinicalTrials.gov v2 ----------
const human = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export function mapTrials(json: any): LiveResult[] {
  return arr(json?.studies)
    .map((s: any): LiveResult | null => {
      const p = s?.protocolSection;
      const nct = String(p?.identificationModule?.nctId ?? '').toUpperCase();
      if (!/^NCT\d{8}$/.test(nct)) return null;
      const phases: string[] = p?.designModule?.phases ?? [];
      const status = p?.statusModule?.overallStatus;
      return {
        key: '',
        source: 'clinicaltrials',
        title: clean(p?.identificationModule?.briefTitle ?? p?.identificationModule?.officialTitle ?? nct),
        url: `https://clinicaltrials.gov/study/${nct}`,
        authors: p?.sponsorCollaboratorsModule?.leadSponsor?.name,
        venue: 'ClinicalTrials.gov',
        date: isoDate(p?.statusModule?.studyFirstPostDateStruct?.date),
        kind: 'trial',
        nct,
        extra: [status && human(status), phases.length ? phases.map((x) => human(x).replace('Phase', 'Phase ')).join('/') : '', (p?.conditionsModule?.conditions ?? []).slice(0, 2).join(', ')]
          .filter(Boolean)
          .join(' · '),
        alsoIn: [],
      };
    })
    .filter(Boolean) as LiveResult[];
}

// ---------- OpenAlex ----------
export function mapOpenAlex(json: any): LiveResult[] {
  return arr(json?.results)
    .map((w: any): LiveResult | null => {
      if (!w?.id || !w?.display_name) return null;
      const doi = normDoi(w.doi);
      const loc = w.primary_location ?? {};
      const sourceType = loc.source?.type;
      const kind: LiveKind = w.type === 'preprint' || sourceType === 'repository' ? 'preprint' : w.type === 'article' && sourceType === 'journal' ? 'journal-article' : 'other';
      const id = String(w.id);
      const landing = doi ? `https://doi.org/${doi}` : /^https:\/\/openalex\.org\/W\d+$/.test(id) ? id : null;
      if (!landing) return null;
      return {
        key: '',
        source: 'openalex',
        title: clean(w.display_name),
        url: landing,
        authors: shortAuthors((w.authorships ?? []).map((a: any) => a?.author?.display_name)),
        venue: loc.source?.display_name ?? undefined,
        date: isoDate(w.publication_date ?? w.publication_year),
        kind,
        doi,
        alsoIn: [],
      };
    })
    .filter(Boolean) as LiveResult[];
}

// ---------- Crossref ----------
const CROSSREF_TYPES: Record<string, LiveKind> = { 'journal-article': 'journal-article', 'posted-content': 'preprint', 'proceedings-article': 'other', 'book-chapter': 'other' };

export function mapCrossref(json: any): LiveResult[] {
  return arr(json?.message?.items)
    .map((w: any): LiveResult | null => {
      const doi = normDoi(w?.DOI);
      const title = clean(arr(w?.title)[0]);
      if (!doi || !title) return null;
      const parts = arr(arr(w?.issued?.['date-parts'])[0]).filter((n) => Number.isInteger(n));
      return {
        key: '',
        source: 'crossref',
        title,
        url: `https://doi.org/${doi}`,
        authors: shortAuthors(arr(w?.author).map((a: any) => clean(a?.name ?? [a?.given, a?.family].filter(Boolean).join(' ')))),
        venue: arr(w?.['container-title'])[0] ? clean(arr(w['container-title'])[0]) : undefined,
        date: parts.length ? parts.map((n: number, i: number) => (i ? String(n).padStart(2, '0') : String(n))).join('-') : undefined,
        kind: CROSSREF_TYPES[String(w?.type)] ?? 'other',
        doi,
        alsoIn: [],
      };
    })
    .filter(Boolean) as LiveResult[];
}

// ---------- DOAJ ----------
export function mapDoaj(json: any): LiveResult[] {
  return arr(json?.results)
    .map((a: any): LiveResult | null => {
      const b = a?.bibjson ?? {};
      const title = clean(b.title);
      const id = String(a?.id ?? '');
      if (!title || !/^[a-f0-9]{16,64}$/.test(id)) return null;
      const doi = normDoi(arr(b.identifier).find((x: any) => x?.type === 'doi')?.id);
      return {
        key: '',
        source: 'doaj',
        title,
        url: doi ? `https://doi.org/${doi}` : `https://doaj.org/article/${id}`,
        authors: shortAuthors(arr(b.author).map((x: any) => clean(x?.name))),
        venue: b.journal?.title ? clean(b.journal.title) : undefined,
        date: /^\d{4}$/.test(String(b.year ?? '')) ? [b.year, /^\d{1,2}$/.test(String(b.month ?? '')) ? String(b.month).padStart(2, '0') : ''].filter(Boolean).join('-') : undefined,
        kind: 'journal-article',
        doi,
        extra: 'Open access',
        alsoIn: [],
      };
    })
    .filter(Boolean) as LiveResult[];
}

// ---------- openFDA drug labels ----------
const first = (v: unknown) => (Array.isArray(v) ? v[0] : undefined);
const fdaDate = (s: unknown) => {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(s ?? ''));
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
};

export function mapOpenFda(json: any): LiveResult[] {
  return arr(json?.results)
    .map((r: any): LiveResult | null => {
      const setId = String(r?.set_id ?? '');
      if (!/^[0-9a-f-]{36}$/i.test(setId)) return null;
      const o = r.openfda ?? {};
      const brand = first(o.brand_name);
      const generic = first(o.generic_name);
      const name = clean([brand, generic && generic !== brand ? `(${String(generic).toLowerCase()})` : ''].filter(Boolean).join(' ')) || 'Drug label';
      return {
        key: `fda:${setId}`,
        source: 'openfda',
        title: name,
        url: `https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=${setId}`,
        authors: first(o.manufacturer_name),
        venue: 'DailyMed (US FDA label)',
        date: fdaDate(r.effective_time),
        kind: 'drug-label',
        extra: [human(String(first(o.product_type) ?? '')), human(String(first(o.route) ?? ''))].filter(Boolean).join(' · '),
        alsoIn: [],
      };
    })
    .filter(Boolean) as LiveResult[];
}

// ---------- Fetchers ----------
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

async function getJson(fetcher: Fetcher, url: string, signal: AbortSignal): Promise<any> {
  const res = await fetcher(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** One page of results from a source; `next` continues the same search, `total` is the source's own hit count. */
export interface Page {
  results: LiveResult[];
  total?: number;
  next?: string;
}

const num = (v: unknown) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : undefined);
/** Plain words only for databases whose query syntax would break on quotes, colons or brackets. */
const plain = (q: string) => q.replace(/[^\p{L}\p{N}\s\-.]/gu, ' ').replace(/\s+/g, ' ').trim();

export const SEARCHERS: Record<LiveSourceId, (q: string, f: Fetcher, signal: AbortSignal, cursor?: string) => Promise<Page>> = {
  europepmc: async (q, f, signal, cursor) => {
    const p = new URLSearchParams({ query: q, format: 'json', resultType: 'lite', pageSize: String(PER_SOURCE), cursorMark: cursor ?? '*' });
    const j = await getJson(f, `https://www.ebi.ac.uk/europepmc/webservices/rest/search?${p}`, signal);
    const results = mapEuropePmc(j);
    const nc = typeof j?.nextCursorMark === 'string' ? j.nextCursorMark : undefined;
    return { results, total: num(j?.hitCount), next: results.length && nc && nc !== (cursor ?? '*') ? nc : undefined };
  },
  pubmed: async (q, f, signal, cursor) => {
    const start = Number(cursor ?? 0);
    const s = new URLSearchParams({ db: 'pubmed', term: q, retmode: 'json', retmax: String(PER_SOURCE), retstart: String(start), sort: 'relevance', tool: 'biopulse' });
    const sr = (await getJson(f, `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?${s}`, signal))?.esearchresult ?? {};
    const ids: string[] = arr(sr.idlist).filter((id) => /^\d+$/.test(String(id)));
    const total = num(sr.count);
    if (!ids.length) return { results: [], total };
    const m = new URLSearchParams({ db: 'pubmed', id: ids.join(','), retmode: 'json', tool: 'biopulse' });
    const out = mapPubmedSummary(await getJson(f, `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?${m}`, signal));
    const order = new Map(ids.map((id, i) => [id, i]));
    out.sort((a, b) => (order.get(a.pmid!) ?? 0) - (order.get(b.pmid!) ?? 0)); // keep PubMed relevance order
    const nextStart = start + ids.length;
    return { results: out, total, next: total !== undefined && nextStart < Math.min(total, 9999) ? String(nextStart) : undefined };
  },
  clinicaltrials: async (q, f, signal, cursor) => {
    const p = new URLSearchParams({ 'query.term': q, pageSize: String(PER_SOURCE), format: 'json', countTotal: 'true' });
    if (cursor) p.set('pageToken', cursor);
    const j = await getJson(f, `https://clinicaltrials.gov/api/v2/studies?${p}`, signal);
    return { results: mapTrials(j), total: num(j?.totalCount), next: typeof j?.nextPageToken === 'string' ? j.nextPageToken : undefined };
  },
  openalex: async (q, f, signal, cursor) => {
    const page = Number(cursor ?? 1);
    const p = new URLSearchParams({ search: q, 'per-page': String(PER_SOURCE), page: String(page), select: 'id,doi,display_name,publication_date,publication_year,type,primary_location,authorships' });
    const j = await getJson(f, `https://api.openalex.org/works?${p}`, signal);
    const total = num(j?.meta?.count);
    return { results: mapOpenAlex(j), total, next: total !== undefined && page * PER_SOURCE < Math.min(total, 10_000) ? String(page + 1) : undefined };
  },
  crossref: async (q, f, signal, cursor) => {
    const offset = Number(cursor ?? 0);
    const p = new URLSearchParams({ query: q, rows: String(PER_SOURCE), offset: String(offset), select: 'DOI,title,author,container-title,issued,type,URL', filter: 'type:journal-article,type:posted-content,type:book-chapter,type:proceedings-article' });
    const j = await getJson(f, `https://api.crossref.org/works?${p}`, signal);
    const total = num(j?.message?.['total-results']);
    const next = offset + PER_SOURCE;
    return { results: mapCrossref(j), total, next: total !== undefined && next < Math.min(total, 10_000) ? String(next) : undefined };
  },
  doaj: async (q, f, signal, cursor) => {
    const words = plain(q);
    if (!words) return { results: [], total: 0 };
    const page = Number(cursor ?? 1);
    const j = await getJson(f, `https://doaj.org/api/search/articles/${encodeURIComponent(words)}?page=${page}&pageSize=${PER_SOURCE}`, signal);
    const total = num(j?.total);
    return { results: mapDoaj(j), total, next: total !== undefined && page * PER_SOURCE < Math.min(total, 10_000) ? String(page + 1) : undefined };
  },
  openfda: async (q, f, signal, cursor) => {
    const words = plain(q);
    if (!words) return { results: [], total: 0 };
    const skip = Number(cursor ?? 0);
    const term = `"${words}"`;
    const search = `openfda.generic_name:${term} openfda.brand_name:${term} openfda.substance_name:${term}`;
    const p = new URLSearchParams({ search, limit: String(PER_SOURCE), skip: String(skip) });
    const res = await f(`https://api.fda.gov/drug/label.json?${p}`, { signal, headers: { Accept: 'application/json' } });
    if (res.status === 404) return { results: [], total: 0 }; // openFDA answers "no matches" with 404
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    const total = num(j?.meta?.results?.total);
    return { results: mapOpenFda(j), total, next: total !== undefined && skip + PER_SOURCE < Math.min(total, 25_000) ? String(skip + PER_SOURCE) : undefined };
  },
};

/** Merge records that share a DOI, PMID or NCT ID; the first source keeps the card, others become "also in". */
export function mergeResults(lists: LiveResult[][]): LiveResult[] {
  const out: LiveResult[] = [];
  const index = new Map<string, LiveResult>();
  // Round-robin across sources so each source's best results appear near the top.
  const max = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < max; i++) {
    for (const list of lists) {
      const r = list[i];
      if (!r) continue;
      const keys = [r.doi && `doi:${r.doi}`, r.pmid && `pmid:${r.pmid}`, r.nct && `nct:${r.nct}`].filter(Boolean) as string[];
      const existing = keys.map((k) => index.get(k)).find(Boolean);
      if (existing) {
        if (existing.source !== r.source && !existing.alsoIn.some((a) => a.source === r.source)) existing.alsoIn.push({ source: r.source, url: r.url });
        // A preprint label from any copy wins over a generic label (conservative).
        if (r.kind === 'preprint' && existing.kind !== 'preprint') existing.kind = 'preprint';
        for (const k of keys) index.set(k, existing);
        continue;
      }
      const item = { ...r, key: keys[0] ?? `${r.source}:${r.url}`, alsoIn: [] };
      for (const k of keys) index.set(k, item);
      out.push(item);
    }
  }
  return out;
}

export interface SourceState {
  status: 'idle' | 'loading' | 'ok' | 'error';
  /** Results fetched so far from this source. */
  count: number;
  /** How many matches the source says it has in total (when it reports it). */
  total?: number;
  /** Cursor for "Load more"; absent when the source has nothing more. */
  next?: string;
  error?: string;
}

export interface SearchOptions {
  fetcher?: Fetcher;
  signal?: AbortSignal;
  onSource?: (id: LiveSourceId, s: SourceState) => void;
  onPartial?: (results: LiveResult[]) => void;
  timeoutMs?: number;
  /** Results already shown, per source (for "Load more"). */
  previous?: Partial<Record<LiveSourceId, LiveResult[]>>;
  /** Cursor per source (for "Load more"). */
  cursors?: Partial<Record<LiveSourceId, string>>;
}

/**
 * Query every source at once. Each source reports as soon as it answers (onSource + onPartial),
 * so fast databases show results immediately and a slow or failing one never holds up the rest.
 */
export async function searchEverywhere(
  q: string,
  sources: LiveSourceId[],
  opts: SearchOptions = {},
): Promise<{ results: LiveResult[]; states: Record<string, SourceState>; bySource: Partial<Record<LiveSourceId, LiveResult[]>> }> {
  const fetcher: Fetcher = opts.fetcher ?? ((u, i) => fetch(u, i));
  const states: Record<string, SourceState> = {};
  const report = (id: LiveSourceId, st: SourceState) => {
    states[id] = st;
    opts.onSource?.(id, st);
  };
  const bySource: Partial<Record<LiveSourceId, LiveResult[]>> = { ...(opts.previous ?? {}) };
  const order: LiveSourceId[] = [...new Set([...(Object.keys(bySource) as LiveSourceId[]), ...sources])];
  const merged = () => mergeResults(order.map((id) => bySource[id] ?? []));
  await Promise.all(
    sources.map(async (id) => {
      const before = bySource[id] ?? [];
      report(id, { status: 'loading', count: before.length });
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 25000);
      opts.signal?.addEventListener('abort', () => ctrl.abort());
      try {
        const page = await SEARCHERS[id](q, fetcher, ctrl.signal, opts.cursors?.[id]);
        bySource[id] = [...before, ...page.results];
        report(id, { status: 'ok', count: bySource[id]!.length, total: page.total, next: page.next });
        if (!opts.signal?.aborted) opts.onPartial?.(merged());
      } catch (e) {
        const msg = ctrl.signal.aborted ? 'timed out or cancelled' : e instanceof Error ? e.message : 'failed';
        report(id, { status: 'error', count: before.length, error: msg });
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return { results: merged(), states, bySource };
}
