import {
  Compass,
  Download,
  FolderOpen,
  Layers,
  MapPin,
  Pause,
  Play,
  Scale,
  Shapes,
  SlidersHorizontal,
  Image as ImageIcon,
  Wand2,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { enterStudio } from '../../state/actions';
import { startFromPrecedent } from '../../state/precedent';
import { ThemeToggle } from '../shell/ThemeToggle';
import { useSite } from '../../state/site';
import { SiteForm } from './SiteForm';
import type { StartPath } from '../../state/stores';

const SLIDES: readonly [ReactNode, string, string][] = [
  [<Shapes key="a" size={28} strokeWidth={1.5} />, '1. Pick a type', '8 facade types to start from'],
  [<Wand2 key="b" size={28} strokeWidth={1.5} />, '2. Auto-design to a goal', 'Cooling, daylight or cost'],
  [<Layers key="c" size={28} strokeWidth={1.5} />, '3. Explore 12 layers', 'Daylight, glare, wind, carbon and more'],
  [<Download key="d" size={28} strokeWidth={1.5} />, '4. Tune and export', 'Per-metric tuning, CSV, DXF, OBJ'],
];

const PATHS: readonly [StartPath, ReactNode, string, string][] = [
  ['quick', <Compass key="q" size={22} strokeWidth={1.5} />, 'Quickstart', 'Pick a preset, auto-design to a goal'],
  [
    'manual',
    <SlidersHorizontal key="m" size={22} strokeWidth={1.5} />,
    'Manual control',
    'Open every parameter yourself',
  ],
  [
    'precedent',
    <ImageIcon key="p" size={22} strokeWidth={1.5} />,
    'Precedent input',
    'Match the facade to a reference photo',
  ],
  ['compare', <Scale key="c" size={22} strokeWidth={1.5} />, 'Compare presets', 'Auto-design all 8 types at once'],
  ['site', <MapPin key="s" size={22} strokeWidth={1.5} />, 'Site-first', 'Set location and climate before design'],
  ['import', <FolderOpen key="i" size={22} strokeWidth={1.5} />, 'Import design', 'Reopen the variant library'],
];

export function Landing() {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(!reduce);
  const fileRef = useRef<HTMLInputElement>(null);
  const site = useSite((s) => s.site);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setI((v) => (v + 1) % SLIDES.length), 2400);
    return () => clearInterval(t);
  }, [playing]);
  return (
    <div className="landing">
      <div className="lg-wrap">
        <header className="lg-head">
          <h1>Envelope Gen</h1>
          <span>Building envelope and facade studio</span>
          <ThemeToggle className="lg-theme" />
        </header>
        <section className="lg-intro" aria-label="Walkthrough">
          <div className="lg-frame">
            {SLIDES.map((s, k) => (
              <div key={k} className={'lg-slide' + (k === i ? ' on' : '')} aria-hidden={k !== i}>
                {s[0]}
                <b>{s[1]}</b>
                <span>{s[2]}</span>
              </div>
            ))}
            <div className="lg-dots" role="group" aria-label="Walkthrough steps">
              {SLIDES.map((s, k) => (
                <button key={k} type="button" aria-pressed={k === i} aria-label={s[1]} onClick={() => setI(k)} />
              ))}
            </div>
            <button
              type="button"
              className="lg-play"
              onClick={() => setPlaying(!playing)}
              aria-label={playing ? 'Pause walkthrough' : 'Play walkthrough'}
            >
              {playing ? <Pause size={16} strokeWidth={1.5} /> : <Play size={16} strokeWidth={1.5} />}
            </button>
          </div>
          <div className="lg-intro-txt">
            <b>60-second tour</b>
            <p>A 60-second walkthrough of the four steps. No sound.</p>
          </div>
        </section>
        <SiteForm />
        <h2 className="lg-h" id="lg-start">
          2. Choose how to start
        </h2>
        {!site && (
          <p className="lg-note" id="lg-start-note">
            Confirm the site above first: every start path uses it.
          </p>
        )}
        <div className="lg-grid">
          {PATHS.map(([p, icon, t, d]) => (
            <button
              key={p}
              type="button"
              className="lg-card"
              disabled={!site}
              onClick={() => (p === 'precedent' ? fileRef.current?.click() : enterStudio(p))}
              aria-describedby={'lgd-' + p + (site ? '' : ' lg-start-note')}
            >
              <span className="lg-ic">{icon}</span>
              <b>{t}</b>
              <small id={'lgd-' + p}>{d}</small>
            </button>
          ))}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          data-testid="precedent-file"
          onChange={(e) => e.target.files?.[0] && void startFromPrecedent(e.target.files[0])}
        />
        <p className="lg-foot">All six start options open the same studio.</p>
      </div>
    </div>
  );
}
