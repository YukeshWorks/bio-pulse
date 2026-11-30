/** Live search tests with SYNTHETIC API responses (fake IDs; 10.5555 is a reserved test DOI prefix). */
import { describe, expect, it } from 'vitest';
import { mapCrossref, mapDoaj, mapEuropePmc, mapOpenAlex, mapOpenFda, mapPubmedSummary, mapTrials, mergeResults, PER_SOURCE, searchEverywhere, SEARCHERS, type Fetcher } from '../src/lib/liveSearch';

export const EPMC = { resultList: { result: [
  { id: '99100001', source: 'MED', pmid: '99100001', doi: '10.5555/LIVE.1', title: 'CRISPR base editing in <i>vivo</i>.', authorString: 'Rivera A, Okafor C.', journalTitle: 'Test Journal', firstPublicationDate: '2026-11-10' },
  { id: 'PPR900001', source: 'PPR', doi: '10.5555/live.pre', title: 'A preprint on base editing', authorString: 'Chen L.', firstPublicationDate: '2026-11-12' },
  { id: 'EP4000001', source: 'PAT', title: 'Patent on a nuclease', firstPublicationDate: '2026-11-01' },
] } };
export const PM_SEARCH = { esearchresult: { idlist: ['99100001', '99100002'] } };
export const PM_SUMMARY = { result: { uids: ['99100001', '99100002'],
  '99100001': { uid: '99100001', title: 'CRISPR base editing in vivo.', authors: [{ name: 'Rivera A' }], fulljournalname: 'Test Journal', sortpubdate: '2026/11/10 00:00', pubtype: ['Journal Article'], articleids: [{ idtype: 'doi', value: '10.5555/live.1' }] },
  '99100002': { uid: '99100002', title: 'A PubMed-indexed preprint', authors: [], sortpubdate: '2026/11/11 00:00', pubtype: ['Preprint'], articleids: [] },
} };
export const CT = { studies: [{ protocolSection: { identificationModule: { nctId: 'NCT09999911', briefTitle: 'Base editing trial (TEST)' }, statusModule: { overallStatus: 'RECRUITING', studyFirstPostDateStruct: { date: '2026-11-05' } }, designModule: { phases: ['PHASE1'] }, conditionsModule: { conditions: ['Hypercholesterolemia'] }, sponsorCollaboratorsModule: { leadSponsor: { name: 'Test Bio' } } } }] };
export const OA = { results: [
  { id: 'https://openalex.org/W9990001', doi: 'https://doi.org/10.5555/live.1', display_name: 'CRISPR base editing in vivo', publication_date: '2026-11-10', type: 'article', primary_location: { source: { type: 'journal', display_name: 'Test Journal' } }, authorships: [] },
  { id: 'https://openalex.org/W9990002', doi: null, display_name: 'An OpenAlex-only journal article', publication_date: '2026-10-01', type: 'article', primary_location: { source: { type: 'journal', display_name: 'Other Journal' } }, authorships: [{ author: { display_name: 'K. Lee' } }] },
  { id: 'javascript:alert(1)', doi: null, display_name: 'Bad id must be dropped', type: 'article' },
] };

/** Shapes trimmed from the real APIs (verified 2026-11-30), with test DOIs/ids. */
export const CR = { status: 'ok', message: { 'total-results': 32585, items: [
  { DOI: '10.5555/LIVE.1', title: ['CRISPR base editing in vivo'], type: 'journal-article', issued: { 'date-parts': [[2026, 11, 10]] }, 'container-title': ['Test Journal'], author: [{ given: 'Ana', family: 'Rivera' }] },
  { DOI: '10.5555/cr.pre', title: ['Posted preprint'], type: 'posted-content', issued: { 'date-parts': [[null]] } },
  { DOI: 'not-a-doi', title: ['dropped'] },
] } };
export const DOAJ = { total: 9290, page: 1, pageSize: 2, results: [
  { id: '000e58a47e714f75a6b4bc4402e28cd8', bibjson: { title: 'Curcumin inhibits growth of NCI-H292 cells', year: '2018', month: '2', identifier: [{ id: '1663-9812', type: 'eissn' }, { id: '10.5555/doaj.1', type: 'doi' }], journal: { title: 'Frontiers in Pharmacology' }, author: [{ name: 'Lingling Tang' }] } },
  { id: '0015047a5a11430497228c32bf6ae14d', bibjson: { title: 'No DOI article', year: '2024', identifier: [] } },
  { id: '../evil', bibjson: { title: 'bad id' } },
] };
export const FDA = { meta: { results: { skip: 0, limit: 1, total: 450 } }, results: [
  { set_id: '00cc94fa-23b7-4148-87a3-669111267522', id: '4aaef558-2517-4e1a-b15e-2fb47859eb48', effective_time: '20250904', openfda: { brand_name: ['Stay Awake'], generic_name: ['CAFFEINE'], manufacturer_name: ['Kroger Company'], product_type: ['HUMAN OTC DRUG'], route: ['ORAL'] } },
  { set_id: 'javascript:alert(1)', openfda: {} },
] };

describe('more databases', () => {
  it('Crossref: DOI links, preprints from posted content, invalid DOIs dropped', () => {
    const r = mapCrossref(CR);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ url: 'https://doi.org/10.5555/live.1', date: '2026-11-10', kind: 'journal-article', authors: 'Ana Rivera', venue: 'Test Journal' });
    expect(r[1]).toMatchObject({ kind: 'preprint', date: undefined });
  });
  it('DOAJ: open-access articles with DOI or DOAJ links; bad ids dropped', () => {
    const r = mapDoaj(DOAJ);
    expect(r.map((x) => x.url)).toEqual(['https://doi.org/10.5555/doaj.1', 'https://doaj.org/article/0015047a5a11430497228c32bf6ae14d']);
    expect(r[0]).toMatchObject({ date: '2018-02', kind: 'journal-article', extra: 'Open access' });
  });
  it('openFDA: official labels link to DailyMed and are never called research', () => {
    const r = mapOpenFda(FDA);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ title: 'Stay Awake (caffeine)', kind: 'drug-label', date: '2025-09-04', url: 'https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=00cc94fa-23b7-4148-87a3-669111267522' });
  });
  it('openFDA treats its 404 "no matches" as an empty result, not an error', async () => {
    const page = await SEARCHERS.openfda('zzz', async () => new Response('{"error":{"code":"NOT_FOUND"}}', { status: 404 }), new AbortController().signal);
    expect(page).toEqual({ results: [], total: 0 });
  });
});

describe('collecting more: totals and "load more"', () => {
  it('asks for 50 per source and reports each source total and next page', async () => {
    const seen: string[] = [];
    const f: Fetcher = async (u, i) => {
      seen.push(u);
      if (u.includes('europepmc')) return Response.json({ ...EPMC, hitCount: 1234, nextCursorMark: 'AoE' });
      if (u.includes('esearch')) return Response.json({ esearchresult: { ...PM_SEARCH.esearchresult, count: '900' } });
      if (u.includes('clinicaltrials')) return Response.json({ ...CT, totalCount: 77, nextPageToken: 'tok2' });
      return routes()(u, i);
    };
    const { states } = await searchEverywhere('x', ['europepmc', 'pubmed', 'clinicaltrials', 'crossref', 'doaj', 'openfda'], { fetcher: f });
    expect(PER_SOURCE).toBe(50);
    expect(seen.find((u) => u.includes('europepmc'))).toContain('pageSize=50');
    expect(states.europepmc).toMatchObject({ total: 1234, next: 'AoE' });
    expect(states.pubmed).toMatchObject({ total: 900, next: '2' }); // 2 ids fetched -> continue at retstart 2
    expect(states.clinicaltrials).toMatchObject({ total: 77, next: 'tok2' });
    expect(states.crossref).toMatchObject({ total: 32585, next: '50' });
    expect(states.doaj).toMatchObject({ total: 9290, next: '2' });
    expect(states.openfda).toMatchObject({ total: 450, next: '50' });
  });
  it('load more continues from the cursor and appends to earlier results', async () => {
    const seen: string[] = [];
    const f: Fetcher = async (u, i) => {
      seen.push(u);
      return routes()(u, i);
    };
    const first = await searchEverywhere('x', ['crossref'], { fetcher: f });
    const more = await searchEverywhere('x', ['crossref'], { fetcher: f, previous: first.bySource, cursors: { crossref: '50' } });
    expect(seen[1]).toContain('offset=50');
    expect(more.states.crossref.count).toBe(4);
    expect(more.results).toHaveLength(2); // same records twice merge by DOI
  });
  it('strips query syntax for DOAJ and openFDA', async () => {
    const seen: string[] = [];
    const f: Fetcher = async (u, i) => {
      seen.push(decodeURIComponent(u));
      return routes()(u, i);
    };
    await searchEverywhere('CAR-T: "solid" (tumors)', ['doaj', 'openfda'], { fetcher: f });
    expect(seen.find((u) => u.includes('doaj'))).toContain('/articles/CAR-T solid tumors?');
    expect(seen.find((u) => u.includes('fda'))).toContain('openfda.generic_name:"CAR-T+solid+tumors"');
  });
});

describe('source mappers', () => {
  it('Europe PMC: journal = peer-reviewed, PPR = preprint, PAT = patent; official links', () => {
    const r = mapEuropePmc(EPMC);
    expect(r.map((x) => x.kind)).toEqual(['peer-reviewed', 'preprint', 'patent']);
    expect(r[0]).toMatchObject({ title: 'CRISPR base editing in vivo', doi: '10.5555/live.1', pmid: '99100001', url: 'https://europepmc.org/article/MED/99100001' });
  });
  it('PubMed: preprint publication type is never labelled peer-reviewed', () => {
    const r = mapPubmedSummary(PM_SUMMARY);
    expect(r.map((x) => x.kind)).toEqual(['peer-reviewed', 'preprint']);
    expect(r[0].url).toBe('https://pubmed.ncbi.nlm.nih.gov/99100001/');
  });
  it('ClinicalTrials.gov: registrations with status and phase', () => {
    const [t] = mapTrials(CT);
    expect(t).toMatchObject({ kind: 'trial', nct: 'NCT09999911', url: 'https://clinicaltrials.gov/study/NCT09999911' });
    expect(t.extra).toContain('Recruiting');
  });
  it('OpenAlex: journal articles carry no peer-review claim; unsafe ids are dropped', () => {
    const r = mapOpenAlex(OA);
    expect(r).toHaveLength(2);
    expect(r.every((x) => x.kind === 'journal-article')).toBe(true);
    expect(r[1].url).toBe('https://openalex.org/W9990002');
    expect(r.every((x) => x.url.startsWith('https://'))).toBe(true);
  });
  it('handles empty and malformed responses', () => {
    expect(mapEuropePmc({})).toEqual([]);
    expect(mapPubmedSummary(null)).toEqual([]);
    expect(mapTrials({ studies: [{}] })).toEqual([]);
    expect(mapOpenAlex({ results: 'x' as unknown as [] })).toEqual([]);
  });
});

describe('merging across sources', () => {
  it('merges the same article from Europe PMC, PubMed and OpenAlex by DOI/PMID', () => {
    const merged = mergeResults([mapEuropePmc(EPMC), mapPubmedSummary(PM_SUMMARY), mapOpenAlex(OA)]);
    const art = merged.filter((r) => r.doi === '10.5555/live.1');
    expect(art).toHaveLength(1);
    expect(art[0].source).toBe('europepmc');
    expect(art[0].alsoIn.map((a) => a.source).sort()).toEqual(['openalex', 'pubmed']);
    expect(new Set(merged.map((r) => r.key)).size).toBe(merged.length);
  });
});

function routes(fail: string[] = []): Fetcher {
  return async (url) => {
    const host = new URL(url).host;
    if (fail.some((f) => host.includes(f))) return new Response('down', { status: 503 });
    if (url.includes('europepmc')) return Response.json(EPMC);
    if (url.includes('esearch')) return Response.json(PM_SEARCH);
    if (url.includes('esummary')) return Response.json(PM_SUMMARY);
    if (url.includes('clinicaltrials')) return Response.json(CT);
    if (url.includes('openalex')) return Response.json(OA);
    if (url.includes('crossref')) return Response.json(CR);
    if (url.includes('doaj')) return Response.json(DOAJ);
    if (url.includes('api.fda.gov')) return Response.json(FDA);
    return new Response('', { status: 404 });
  };
}

describe('searchEverywhere', () => {
  it('queries all sources and merges results', async () => {
    const { results, states } = await searchEverywhere('base editing', ['europepmc', 'pubmed', 'clinicaltrials', 'openalex'], { fetcher: routes() });
    expect(Object.values(states).every((s) => s.status === 'ok')).toBe(true);
    expect(results.some((r) => r.kind === 'trial')).toBe(true);
    expect(results.some((r) => r.kind === 'preprint')).toBe(true);
  });
  it('keeps results from working sources when one fails', async () => {
    const { results, states } = await searchEverywhere('x', ['europepmc', 'pubmed', 'clinicaltrials', 'openalex'], { fetcher: routes(['ebi.ac.uk']) });
    expect(states.europepmc).toMatchObject({ status: 'error', error: 'HTTP 503' });
    expect(states.pubmed.status).toBe('ok');
    expect(results.length).toBeGreaterThan(0);
  });
  it('sends the query URL-encoded and only to official API hosts', async () => {
    const seen: string[] = [];
    const f: Fetcher = async (u, i) => {
      seen.push(u);
      return routes()(u, i);
    };
    await searchEverywhere('CAR-T & "solid" tumors', ['europepmc', 'pubmed', 'clinicaltrials', 'openalex'], { fetcher: f });
    const hosts = new Set(seen.map((u) => new URL(u).host));
    expect([...hosts].sort()).toEqual(['api.openalex.org', 'clinicaltrials.gov', 'eutils.ncbi.nlm.nih.gov', 'www.ebi.ac.uk']);
    expect(seen.every((u) => u.startsWith('https://') && !u.includes('"solid"'))).toBe(true);
  });
  it('times out a hanging source without blocking the rest', async () => {
    const f: Fetcher = (u, i) => (u.includes('openalex') ? new Promise((_, rej) => i?.signal?.addEventListener('abort', () => rej(new Error('aborted')))) : routes()(u, i));
    const { states } = await searchEverywhere('x', ['europepmc', 'openalex'], { fetcher: f, timeoutMs: 50 });
    expect(states.openalex.status).toBe('error');
    expect(states.europepmc.status).toBe('ok');
  });
});

describe('progressive results', () => {
  it('reports results as each source answers', async () => {
    const partials: number[] = [];
    const slow: Fetcher = async (u, i) => {
      if (u.includes('openalex')) await new Promise((r) => setTimeout(r, 30));
      return routes()(u, i);
    };
    await searchEverywhere('x', ['clinicaltrials', 'openalex'], { fetcher: slow, onPartial: (r) => partials.push(r.length) });
    expect(partials.length).toBe(2);
    expect(partials[0]).toBeLessThan(partials[1]);
  });
});
