// v3 §5: IFC4 opens in an IFC engine (web-ifc) with the expected elements; gbXML validates against the official 7.03 XSD.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as WebIFC from 'web-ifc';
import { facadeTriangles, ifcStoreys, outlineOf } from '../../src/core/import/ifcOutline';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { computeDesign } from '../../src/core/evaluate';
import { newComponent } from '../../src/core/components';
import { gbxmlStr } from '../../src/core/export/gbxml';
import { ifcStr } from '../../src/core/export/ifc';

const design = () => {
  const S = defaultParams();
  const ctx = createCtx({ ...S, components: [newComponent('fin', S, { depth: 0.5 }), newComponent('louver', S)] });
  computeDesign(ctx);
  return ctx;
};

describe('BIM exports', () => {
  it('IFC4 opens in web-ifc with wall, screen, windows, components, site and metrics', async () => {
    const t = ifcStr(design(), 'Jakarta');
    expect(t.startsWith('ISO-10303-21;')).toBe(true);
    const api = new WebIFC.IfcAPI();
    await api.Init();
    const m = api.OpenModel(new TextEncoder().encode(t));
    const count = (ty: number) => api.GetLineIDsWithType(m, ty).size();
    expect(count(WebIFC.IFCWALL)).toBe(1);
    expect(count(WebIFC.IFCPLATE)).toBe(1);
    expect(count(WebIFC.IFCWINDOW)).toBe(3);
    expect(count(WebIFC.IFCMEMBER)).toBe(2);
    expect(count(WebIFC.IFCSITE)).toBe(1);
    let tris = 0;
    api.StreamAllMeshes(m, (mesh) => {
      for (let i = 0; i < mesh.geometries.size(); i++)
        tris += api.GetGeometry(m, mesh.geometries.get(i).geometryExpressID).GetIndexDataSize() / 3;
    });
    expect(tris).toBeGreaterThan(1000);
    const ps = api.GetLine(m, api.GetLineIDsWithType(m, WebIFC.IFCPROPERTYSET).get(0));
    expect(ps.Name.value).toBe('EnvelopeGen_Performance');
    api.CloseModel(m);
  });
  it('gbXML validates against the official 7.03 schema', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gbxml-')),
      f = join(dir, 'out.xml');
    writeFileSync(f, gbxmlStr(design(), 'Jakarta & co'));
    let xmllint = true;
    try {
      execFileSync('xmllint', ['--version'], { stdio: 'ignore' });
    } catch {
      xmllint = false;
    }
    if (!xmllint) return; // CI without libxml2: skip the schema check
    const out = execFileSync('xmllint', ['--noout', '--schema', 'tests/export/GreenBuildingXML_Ver7.03.xsd', f], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    expect(out).toBe('');
  });
});

describe('IFC import (v3 §6.6)', () => {
  it('reads the facade outline and storeys back from an exported IFC', async () => {
    const ctx = design(),
      api = new WebIFC.IfcAPI();
    await api.Init();
    const m = api.OpenModel(new TextEncoder().encode(ifcStr(ctx, 'Jakarta')));
    const { pos, elements } = facadeTriangles(api, m),
      storeys = ifcStoreys(api, m);
    api.CloseModel(m);
    expect(storeys).toEqual([expect.objectContaining({ name: 'Facade', elevation: 0 })]);
    expect(elements).toBeGreaterThanOrEqual(2);
    const o = outlineOf(pos, elements, storeys, { storeys: [], plane: 'auto' });
    expect(o.plane).toBe('front');
    expect(o.w).toBeCloseTo(ctx.S.w, 0);
    expect(o.h).toBeCloseTo(ctx.S.h, 0);
    expect(o.pts.length).toBeGreaterThanOrEqual(4);
    // the side elevation is the building depth
    const side = outlineOf(pos, elements, storeys, { storeys: [], plane: 'side' });
    expect(side.w).toBeLessThan(o.w);
  });
});
