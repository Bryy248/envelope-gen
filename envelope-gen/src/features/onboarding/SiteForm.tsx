// Project site on the landing page: city (or coordinates) and the direction the facade faces. Required before a start path.
import { ALL_CITIES } from '../../core/data/cities';
import { LocateFixed, MapPin } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { ORIENTATIONS } from '../../core/data/tables';
import { nearest } from '../../core/climate/irradiance';
import { confirmSite, useSite } from '../../state/site';

const DIRS: [az: number, short: string][] = [
  [315, 'NW'],
  [0, 'N'],
  [45, 'NE'],
  [270, 'W'],
  [-1, ''],
  [90, 'E'],
  [225, 'SW'],
  [180, 'S'],
  [135, 'SE'],
];

const parse = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')));

export function SiteForm() {
  const site = useSite((s) => s.site);
  const [editing, setEditing] = useState(!site);
  const [name, setName] = useState(site?.name ?? '');
  const [lat, setLat] = useState(site ? String(site.lat) : '');
  const [lon, setLon] = useState(site ? String(site.lon) : '');
  const [az, setAz] = useState<number | null>(site?.az ?? null);
  const [err, setErr] = useState<Record<string, string>>({});
  const [geo, setGeo] = useState('');
  const id = useId();
  const refs = {
    name: useRef<HTMLInputElement>(null),
    lat: useRef<HTMLInputElement>(null),
    lon: useRef<HTMLInputElement>(null),
    az: useRef<HTMLFieldSetElement>(null),
  };

  const check = (k: 'lat' | 'lon', v: string): string => {
    const n = parse(v),
      lim = k === 'lat' ? 70 : 180;
    if (!Number.isFinite(n)) return `Enter the ${k === 'lat' ? 'latitude' : 'longitude'} in decimal degrees.`;
    if (Math.abs(n) > lim) return `${k === 'lat' ? 'Latitude' : 'Longitude'} must be between −${lim} and ${lim}.`;
    return '';
  };
  const pickCity = (v: string) => {
    setName(v);
    const c = ALL_CITIES.find((x) => x[0].toLowerCase() === v.trim().toLowerCase());
    if (c) {
      setLat(String(c[1]));
      setLon(String(c[2]));
      setErr((e) => ({ ...e, lat: '', lon: '' }));
    }
  };
  const locate = () => {
    if (!navigator.geolocation) return setGeo('Location is not available in this browser.');
    setGeo('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const la = +p.coords.latitude.toFixed(4),
          lo = +p.coords.longitude.toFixed(4);
        setLat(String(la));
        setLon(String(lo));
        if (!name.trim()) setName(`Near ${ALL_CITIES[nearest({ lat: la, lon: lo }).i][0]}`);
        setErr((e) => ({ ...e, lat: '', lon: '' }));
        setGeo('');
      },
      () => setGeo('Could not get your location. Type the city or the coordinates instead.'),
      { timeout: 10000 },
    );
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {
      lat: check('lat', lat),
      lon: check('lon', lon),
      az: az == null ? 'Choose the direction the facade faces.' : '',
    };
    setErr(next);
    const first = (['lat', 'lon', 'az'] as const).find((k) => next[k]);
    if (first) {
      if (first === 'az') refs.az.current?.querySelector('input')?.focus();
      else refs[first].current?.focus();
      return;
    }
    const la = parse(lat),
      lo = parse(lon),
      n = nearest({ lat: la, lon: lo });
    confirmSite({ name: name.trim() || ALL_CITIES[n.i][0], lat: la, lon: lo, az: az! });
    setEditing(false);
  };

  if (site && !editing) {
    const n = nearest(site);
    return (
      <section className="lg-site done" aria-labelledby={id + '-h'}>
        <MapPin size={22} strokeWidth={1.5} aria-hidden className="lg-ic" />
        <div>
          <h2 id={id + '-h'} className="lg-site-h">
            {site.name}
          </h2>
          <p>
            {site.lat.toFixed(4)}°, {site.lon.toFixed(4)}° · facade faces {ORIENTATIONS[site.az]} · climate data from{' '}
            {ALL_CITIES[n.i][0]} ({n.km.toFixed(0)} km, GHI {ALL_CITIES[n.i][3]} kWh/m²/yr)
          </p>
        </div>
        <button type="button" className="lg-btn" onClick={() => setEditing(true)}>
          Change
        </button>
      </section>
    );
  }
  return (
    <form className="lg-site" aria-labelledby={id + '-h'} onSubmit={submit} noValidate>
      <h2 id={id + '-h'} className="lg-h">
        1. Where is the building?
      </h2>
      <p className="lg-note">
        Sun, climate, wind, daylight, energy and cost all depend on the site, so set it first. Pick a city or type the
        coordinates.
      </p>
      <div className="lg-site-grid">
        <div className="lg-field lg-city">
          <label htmlFor={id + '-city'}>City or site name</label>
          <div className="lg-row">
            <input
              ref={refs.name}
              id={id + '-city'}
              name="city"
              list={id + '-cities'}
              value={name}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              onChange={(e) => pickCity(e.target.value)}
            />
            <button type="button" className="lg-btn" onClick={locate}>
              <LocateFixed size={16} strokeWidth={1.5} aria-hidden /> Use my location
            </button>
          </div>
          <datalist id={id + '-cities'}>
            {ALL_CITIES.map((c) => (
              <option key={c[0]} value={c[0]} />
            ))}
          </datalist>
          <span className="lg-hint" role="status">
            {geo || 'Pick a listed city to fill the coordinates, or type any name and enter the coordinates.'}
          </span>
        </div>
        {(['lat', 'lon'] as const).map((k) => (
          <div className="lg-field" key={k}>
            <label htmlFor={id + '-' + k}>
              {k === 'lat' ? 'Latitude' : 'Longitude'} <span aria-hidden="true">*</span>
            </label>
            <input
              ref={refs[k]}
              id={id + '-' + k}
              name={k}
              inputMode="decimal"
              required
              value={k === 'lat' ? lat : lon}
              aria-invalid={err[k] ? true : undefined}
              aria-describedby={id + '-' + k + '-e'}
              placeholder={k === 'lat' ? '-6.21' : '106.85'}
              onChange={(e) => {
                (k === 'lat' ? setLat : setLon)(e.target.value);
                if (err[k]) setErr((x) => ({ ...x, [k]: '' }));
              }}
              onBlur={(e) => e.target.value && setErr((x) => ({ ...x, [k]: check(k, e.target.value) }))}
            />
            <span className="lg-err" id={id + '-' + k + '-e'}>
              {err[k] || (k === 'lat' ? 'Decimal degrees, south is negative.' : 'Decimal degrees, west is negative.')}
            </span>
          </div>
        ))}
        <fieldset className="lg-compass" ref={refs.az} aria-describedby={id + '-az-e'}>
          <legend>
            The facade faces <span aria-hidden="true">*</span>
          </legend>
          <div className="lg-rose">
            {DIRS.map(([a, s]) =>
              a < 0 ? (
                <span key="c" className="lg-rose-c" aria-hidden>
                  {az != null ? ORIENTATIONS[az] : 'facade'}
                </span>
              ) : (
                <label key={a} className={az === a ? 'on' : ''}>
                  <input
                    type="radio"
                    name="az"
                    value={a}
                    checked={az === a}
                    required
                    onChange={() => (setAz(a), setErr((x) => ({ ...x, az: '' })))}
                  />
                  <span>{s}</span>
                  <span className="sr-only">{ORIENTATIONS[a]}</span>
                </label>
              ),
            )}
          </div>
          <span className="lg-err" id={id + '-az-e'}>
            {err.az || 'The direction a person looking out of the facade faces.'}
          </span>
        </fieldset>
      </div>
      <div className="lg-row" style={{ justifyContent: 'flex-end' }}>
        {site && (
          <button type="button" className="lg-btn" onClick={() => setEditing(false)}>
            Cancel
          </button>
        )}
        <button type="submit" className="lg-btn primary">
          Confirm site
        </button>
      </div>
    </form>
  );
}
