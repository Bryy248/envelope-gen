// Catalog of best designs per facade type and panel size (v3 §3), cached in IndexedDB per site, size and goal.
import { get, set } from 'idb-keyval';
import { create } from 'zustand';
import { catalogKey, type CatalogEntry } from '../core/catalog';
import { record, saveVariant } from './actions';
import { runJob } from './engine';
import { useDesign, useResult, useUi } from './stores';

const IDB = 'envgen_catalog';

interface CatalogState {
  entries: CatalogEntry[];
  /** catalogKey of the design the entries belong to */
  key: string;
  set: (p: Partial<CatalogState>) => void;
}
export const useCatalog = create<CatalogState>((setState) => ({ entries: [], key: '', set: (p) => setState(p) }));

/** Load a cached catalog for the current design, if one exists. */
export async function loadCatalog(): Promise<void> {
  const key = catalogKey(useDesign.getState().params);
  if (useCatalog.getState().key === key) return;
  try {
    const all = ((await get(IDB)) ?? {}) as Record<string, CatalogEntry[]>;
    useCatalog.getState().set({ entries: all[key] ?? [], key: all[key] ? key : '' });
  } catch {
    /* storage blocked: build on demand */
  }
}

export async function buildCatalogNow(): Promise<void> {
  const key = catalogKey(useDesign.getState().params);
  const out = await runJob('Building the catalog', { kind: 'catalog' }, { apply: false });
  if (!out?.catalog) return;
  useCatalog.getState().set({ entries: out.catalog, key });
  try {
    const all = ((await get(IDB)) ?? {}) as Record<string, CatalogEntry[]>;
    // keep the five most recent catalogs
    const keys = Object.keys(all)
      .filter((k) => k !== key)
      .slice(-4);
    await set(IDB, Object.fromEntries([...keys.map((k) => [k, all[k]]), [key, out.catalog]]));
  } catch {
    /* not cached */
  }
  useUi.getState().toast(`Catalog ready: ${out.catalog.length} designs.`, 'good');
}

/** Apply a catalog design (the site and the uploaded weather file stay). */
export function applyEntry(e: CatalogEntry): void {
  record();
  const cur = useDesign.getState().params;
  useDesign.getState().replace({ ...e.S, epw: cur.epw, img: cur.img, imgPend: cur.imgPend });
  useUi.getState().toast(`Applied ${e.size.label} ${e.type} from the catalog.`, 'good');
}

export async function saveEntry(e: CatalogEntry): Promise<void> {
  const before = useResult.getState().rev;
  applyEntry(e);
  await new Promise<void>((res) => {
    if (useResult.getState().rev !== before) return res();
    const off = useResult.subscribe((r) => {
      if (r.rev !== before) {
        off();
        res();
      }
    });
  });
  await saveVariant();
}
