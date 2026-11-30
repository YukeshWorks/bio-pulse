import {
  assessRestriction,
  cached,
  getCategories,
  getDrugProps,
  getFacts,
  getSectionTexts,
  getSynonyms,
  matchRestrictedName,
  resolveCompound,
  type Fetcher,
  type SourcedText,
} from './compound';
import { colourFromText, type Active } from './lab';

export type AddResult = { ok: true; active: Active; correctedFrom?: string } | { ok: false; reason: string };

/**
 * Look a compound up for the Drug Lab. Controlled or dangerous substances are refused, and so is
 * anything whose legal status cannot be checked (fails closed, like suppliers on the explorer).
 */
export async function loadActive(name: string, mg = 100, f: Fetcher = fetch): Promise<AddResult> {
  if (matchRestrictedName(name)) return { ok: false, reason: `${name} is a controlled or dangerous substance, so it cannot be used in the Drug Lab.` };
  const { identity, correctedFrom } = await cached(`resolve:${name}`, () => resolveCompound(name, f));
  if (!identity) return { ok: false, reason: `No compound called “${name}” was found. Check the spelling.` };
  const cid = identity.cid;
  const [props, colour, syn, cats, facts] = await Promise.all([
    cached(`drugprops:${cid}`, () => getDrugProps(cid, f)),
    cached(`sec:${cid}:Color/Form`, () => getSectionTexts(cid, 'Color/Form', f)).catch(() => [] as SourcedText[]),
    cached(`syn:${cid}`, () => getSynonyms(cid, f)).catch(() => null),
    cached(`cats:${cid}`, () => getCategories(cid, f)).catch(() => null),
    identity.inchikey ? cached(`facts:${identity.inchikey}`, () => getFacts(identity.inchikey!, f)).catch(() => null) : Promise.resolve({ classes: [], uses: [], legal: [] }),
  ]);
  const r = assessRestriction({ names: [identity.title, ...(syn ?? [])], legal: facts ? facts.legal : null, regulatorySources: cats ? cats.regulatorySources : null });
  if (r.restricted) return { ok: false, reason: `${identity.title} is controlled or dangerous (${r.reasons[0] ?? 'restricted'}), so it cannot be used in the Drug Lab.` };
  if (r.unverified) return { ok: false, reason: `Could not check the legal status of ${identity.title} right now, so it was not added. Please try again in a moment.` };
  const c = colourFromText(colour.map((t) => t.text));
  return { ok: true, correctedFrom, active: { name: identity.title, cid, mg, color: c.hex, colorText: c.word, props } };
}

/** PubChem sections used by the test: how it is absorbed, what it does, how it is removed, and warnings. */
export const TEST_HEADINGS = ['Biological Half-Life', 'Absorption, Distribution and Excretion', 'Mechanism of Action', 'Metabolism/Metabolites', 'Drug Warnings', 'Interactions', 'Pharmacology'] as const;
export type TestHeading = (typeof TEST_HEADINGS)[number];

export async function loadTestData(cid: number, f: Fetcher = fetch): Promise<Record<TestHeading, SourcedText[]>> {
  const entries = await Promise.all(
    TEST_HEADINGS.map(async (h) => [h, await cached(`sec:${cid}:${h}`, () => getSectionTexts(cid, h, f, undefined, h === 'Biological Half-Life' || h === 'Absorption, Distribution and Excretion' ? 8 : 4)).catch(() => [] as SourcedText[])] as const),
  );
  return Object.fromEntries(entries) as Record<TestHeading, SourcedText[]>;
}
