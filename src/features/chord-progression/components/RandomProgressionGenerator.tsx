import { useState } from 'react';
import { useGlobalKey } from '@shared/context/GlobalKeyContext';
import { saveComposition } from '../../my-compositions/compositionRepository';
import { generateRandomProgression, recolorRandomProgression, RANDOM_LENGTHS, type RandomMode, type RandomStyle } from '../services/randomProgression';
import type { GeneratedProgression } from '../types/progression.types';
import { ProgressionDetail } from './ProgressionDisplay';
import { KEYS, SPICE_LEVELS } from './options';

const STYLE_OPTIONS: { value: RandomStyle; label: string; hint: string }[] = [
  { value: 'functional', label: 'Functional', hint: 'Each proposal follows the functional path Tonic → Subdominant → Dominant → Tonic with strong root motion.' },
  { value: 'jazz', label: 'Jazz (Real Book)', hint: 'Chord moves learned from Real Book tunes: ii–V–I chains, backdoor, tritone subs, Coltrane and Shorter colours.' },
  { value: 'fusion', label: 'Fusion (Snarky Puppy · Yellowjackets)', hint: 'Chord moves learned from Snarky Puppy and Yellowjackets scores: sus and slash chords, bII and bVI–bVII colours.' },
];

const newSeed = () => Math.floor(Math.random() * 1_000_000_000);
const symbolsOf = (p: GeneratedProgression) => p.chords.map(c => c.symbol).join(' ');

const selectStyle = {
  padding: '6px 10px', background: '#0d1117', border: '1px solid #30363d',
  borderRadius: 6, color: '#e6edf3', fontSize: 13,
} as const;

const buttonStyle = (accent: string, filled = false) => ({
  padding: '8px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer',
  background: filled ? accent : '#0d1117', border: `1px solid ${accent}`,
  borderRadius: 6, color: filled ? '#fff' : accent,
}) as const;

export default function RandomProgressionGenerator({ withExtensions }: { withExtensions: boolean }) {
  const { globalKey } = useGlobalKey();
  const [key, setKey] = useState(globalKey);
  const [mode, setMode] = useState<RandomMode>('major');
  const [style, setStyle] = useState<RandomStyle>('functional');
  const [length, setLength] = useState(4);
  const [spice, setSpice] = useState(1);
  const [history, setHistory] = useState<GeneratedProgression[]>([]);
  const [status, setStatus] = useState('');
  const current = history[history.length - 1];
  // Gli stili da corpus hanno già i loro colori: il "Color" vale solo per Functional.
  const functional = style === 'functional';
  const options = () => ({ key, mode, length, style, spice: functional ? spice : 0, seed: newSeed() });

  // "Skip": nuova progressione; evita di riproporre subito la stessa sequenza di accordi.
  function generate() {
    let next = generateRandomProgression(options());
    for (let i = 0; next && current && symbolsOf(next) === symbolsOf(current) && i < 10; i++) {
      next = generateRandomProgression(options());
    }
    if (!next) return;
    const accepted = next;
    setHistory(prev => [...prev.slice(-19), accepted]);
    setStatus('');
  }

  function back() {
    setHistory(prev => prev.slice(0, -1));
    setStatus('');
  }

  // Stesso scheletro funzionale, nuovo colore cromatico.
  function vary() {
    if (!current) return;
    const varied = recolorRandomProgression(current, spice, newSeed());
    setHistory(prev => [...prev.slice(0, -1), varied]);
  }

  function use() {
    if (!current) return;
    saveComposition({
      title: `Random ${current.key} ${current.template.mode} · ${current.template.feel}`,
      tonic: current.key, mode: current.template.mode ?? mode, bpm: 100, meter: '4/4',
      chords: current.chords.map(c => c.symbol), sections: [],
    });
    setStatus('Progression saved in My compositions.');
  }

  return (
    <section style={{ background: '#161b22', border: '1px solid #30363d', borderRadius: 10, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <h3 style={{ margin: '0 0 4px', fontSize: 17, color: '#e6edf3' }}>🎲 Random Progression</h3>
        <p style={{ margin: 0, fontSize: 13, color: '#6b7280' }}>
          Pick a key, a style and how many chords. {STYLE_OPTIONS.find(o => o.value === style)?.hint} Every
          proposal loops back to I. Like it? Use it. Don&apos;t? Skip.
        </p>
      </div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, color: '#8b949e' }}>
        <label>Key{' '}
          <select aria-label="Random progression key" value={key} onChange={e => setKey(e.target.value)} style={selectStyle}>
            {KEYS.map(k => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
        <label>Mode{' '}
          <select aria-label="Random progression mode" value={mode} onChange={e => setMode(e.target.value as RandomMode)} style={selectStyle}>
            <option value="major">Major</option>
            <option value="minor">Minor</option>
          </select>
        </label>
        <label>Style{' '}
          <select aria-label="Random progression style" value={style} onChange={e => setStyle(e.target.value as RandomStyle)} style={selectStyle}>
            {STYLE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label>Chords{' '}
          <select aria-label="Number of chords" value={length} onChange={e => setLength(Number(e.target.value))} style={selectStyle}>
            {RANDOM_LENGTHS.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        {functional && (
          <label>Color{' '}
            <select aria-label="Chromatic color" value={spice} onChange={e => setSpice(Number(e.target.value))} style={selectStyle}>
              {SPICE_LEVELS.map(s => <option key={s.value} value={s.value}>{s.emoji} {s.label}</option>)}
            </select>
          </label>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button onClick={generate} style={buttonStyle('#7c3aed', true)}>{current ? '⏭ Skip' : '🎲 Generate'}</button>
        <button onClick={back} disabled={history.length < 2} style={{ ...buttonStyle('#8b949e'), opacity: history.length < 2 ? 0.4 : 1 }}>← Previous</button>
        <button onClick={use} disabled={!current} style={{ ...buttonStyle('#10b981'), opacity: current ? 1 : 0.4 }}>✓ Use it</button>
        {status && <span role="status" style={{ fontSize: 12, color: '#6ee7b7' }}>{status}</span>}
      </div>

      {current && <ProgressionDetail progression={current} onRegenerate={vary} withExtensions={withExtensions} />}
    </section>
  );
}
