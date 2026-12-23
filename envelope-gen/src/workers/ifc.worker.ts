// v3 §6.6: IFC import off the main thread. web-ifc (WASM) loads once; the model stays open so storey and plane changes
// re-trace without re-parsing.
import * as Comlink from 'comlink';
import { IfcAPI } from 'web-ifc';
import wasmUrl from 'web-ifc/web-ifc.wasm?url';
import {
  facadeTriangles,
  ifcStoreys,
  outlineOf,
  type IfcOutline,
  type IfcOutlineOptions,
  type IfcStorey,
} from '../core/import/ifcOutline';

let api: IfcAPI | null = null,
  cache: { pos: Float32Array; elements: number; storeys: IfcStorey[] } | null = null;

const ifc = {
  async open(data: Uint8Array): Promise<{ storeys: IfcStorey[]; elements: number; schema: string }> {
    if (!api) {
      api = new IfcAPI();
      await api.Init(() => wasmUrl, true);
    }
    const m = api.OpenModel(data);
    try {
      const schema = api.GetModelSchema(m),
        { pos, elements } = facadeTriangles(api, m),
        storeys = ifcStoreys(api, m);
      cache = { pos, elements, storeys };
      return { storeys, elements, schema };
    } finally {
      api.CloseModel(m);
    }
  },
  outline(o: IfcOutlineOptions): IfcOutline | null {
    return cache ? outlineOf(cache.pos, cache.elements, cache.storeys, o) : null;
  },
};
export type IfcWorker = typeof ifc;
Comlink.expose(ifc);
