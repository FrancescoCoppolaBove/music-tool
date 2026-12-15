import { useEffect, useRef, useState } from 'react';
import { playChordSequence, voiceChord, audioPlayer, type SequenceHandle } from '@shared/utils/chordAudio';
import type { GeneratedProgression, ResolvedChord, Technique } from '../types/progression.types';
import { generateVoicings } from '@features/chord-voicings/services/voicingGenerator';
import type { ParsedChord } from '@features/chord-voicings/types/chord.types';
import { addBerkleeExtensions } from '../services/progressionGenerator';

// ─── Voicing helper ───────────────────────────────────────────────────────────

function getVoicedNotes(chord: ResolvedChord, style: string): string[] {
  if (style === 'auto') return voiceChord(chord.notes.slice(0, 5));
  const parsed: ParsedChord = {
    root: chord.root,
    chordType: chord.quality,
    displayName: chord.symbol,
    notes: chord.notes,
  };
  const voicings = generateVoicings(parsed);
  const match = voicings.find(v => v.style === style);
  if (!match || match.notes.length === 0) return voiceChord(chord.notes.slice(0, 5));
  // Cap octave at 4 — spread/quartal/upperStructure can push notes to octave 5-6,
  // causing 4×-8× pitch shifting which sounds extremely high in the audio player.
  return match.notes.map(n => `${n.note}${Math.min(n.octave, 4)}`);
}

const VOICING_OPTIONS = [
  { value: 'auto',           label: 'Auto' },
  { value: 'closed',         label: 'Closed' },
  { value: 'drop2',          label: 'Drop 2' },
  { value: 'drop3',          label: 'Drop 3' },
  { value: 'shell',          label: 'Shell' },
  { value: 'rootless',       label: 'Rootless' },
  { value: 'open',           label: 'Open' },
  { value: 'spread',         label: 'Spread' },
  { value: 'quartal',        label: 'Quartal' },
  { value: 'upperStructure', label: 'Upper Str.' },
] as const;

// ─── Scale recommendations ────────────────────────────────────────────────────

interface ScaleSuggestion {
  name: string;
  isPrimary: boolean;
}

/**
 * Maps chord quality → ordered list of applicable scales.
 * Based on jazz chord-scale theory (Berklee / George Russell Lydian Chromatic Concept)
 * enriched with modern jazz / fusion practice.
 *
 * Order: primary (most idiomatic) first, then alternatives from inside-out.
 */
const QUALITY_SCALES: Record<string, ScaleSuggestion[]> = {
  // ── Major family ──────────────────────────────────────────────────────────
  'maj':     [
    { name: 'Lydian',             isPrimary: true  },
    { name: 'Ionian (Major)',     isPrimary: false },
    { name: 'Lydian Augmented',  isPrimary: false },
  ],
  'maj7':    [
    { name: 'Lydian',             isPrimary: true  },
    { name: 'Ionian (Major)',     isPrimary: false },
    { name: 'Lydian Augmented',  isPrimary: false },
  ],
  'maj9':    [
    { name: 'Lydian',             isPrimary: true  },
    { name: 'Ionian (Major)',     isPrimary: false },
    { name: 'Lydian Augmented',  isPrimary: false },
  ],
  'maj7#11': [
    { name: 'Lydian',             isPrimary: true  },
    { name: 'Lydian Augmented',  isPrimary: false },
  ],

  // ── Minor family ──────────────────────────────────────────────────────────
  'm7':  [
    { name: 'Dorian',        isPrimary: true  },
    { name: 'Aeolian',       isPrimary: false },
    { name: 'Dorian ♭2',    isPrimary: false },
    { name: 'Phrygian',      isPrimary: false },
  ],
  'm9':  [
    { name: 'Dorian',        isPrimary: true  },
    { name: 'Dorian ♭2',    isPrimary: false },
    { name: 'Aeolian',       isPrimary: false },
  ],
  'm11': [
    { name: 'Dorian',        isPrimary: true  },
    { name: 'Dorian ♭2',    isPrimary: false },
    { name: 'Aeolian',       isPrimary: false },
  ],

  // ── Dominant family ───────────────────────────────────────────────────────
  '7':  [
    { name: 'Lydian Dominant',    isPrimary: true  },
    { name: 'Mixolydian',         isPrimary: false },
    { name: 'Mixolydian ♭6',     isPrimary: false },
    { name: 'Phryg. Dominant',   isPrimary: false },
  ],
  '9':  [
    { name: 'Mixolydian',         isPrimary: true  },
    { name: 'Lydian Dominant',    isPrimary: false },
    { name: 'Mixolydian ♭6',     isPrimary: false },
  ],
  '13': [
    { name: 'Mixolydian',         isPrimary: true  },
    { name: 'Lydian Dominant',    isPrimary: false },
    { name: 'Mixolydian ♭6',     isPrimary: false },
  ],

  // ── Altered dominant ──────────────────────────────────────────────────────
  '7alt': [
    { name: 'Altered',          isPrimary: true  },
    { name: 'HW Diminished',    isPrimary: false },
    { name: 'Whole Tone',       isPrimary: false },
  ],
  '7b9': [
    { name: 'HW Diminished',    isPrimary: true  },
    { name: 'Phryg. Dominant',  isPrimary: false },
    { name: 'Altered',          isPrimary: false },
  ],

  // ── Suspended ────────────────────────────────────────────────────────────
  '7sus4': [
    { name: 'Mixolydian',     isPrimary: true  },
    { name: 'Dorian',         isPrimary: false },
    { name: 'Aeolian',        isPrimary: false },
  ],
  'sus2': [
    { name: 'Mixolydian',     isPrimary: true  },
    { name: 'Lydian',         isPrimary: false },
    { name: 'Ionian (Major)', isPrimary: false },
  ],

  // ── Diminished & Half-dim ─────────────────────────────────────────────────
  'dim7': [
    { name: 'HW Diminished',    isPrimary: true  },
    { name: 'WH Diminished',    isPrimary: false },
  ],
  'm7b5': [
    { name: 'Locrian ♯2',      isPrimary: true  },
    { name: 'Locrian',          isPrimary: false },
    { name: 'HW Diminished',    isPrimary: false },
  ],

  // ── Quartal & other colours ───────────────────────────────────────────────
  'quartal': [
    { name: 'Dorian',        isPrimary: true  },
    { name: 'Mixolydian',    isPrimary: false },
    { name: 'Phrygian',      isPrimary: false },
  ],

  // ── Berklee extended qualities ────────────────────────────────────────────
  'maj9#11': [
    { name: 'Lydian',             isPrimary: true  },
    { name: 'Lydian Augmented',  isPrimary: false },
  ],
  'm11b5':  [
    { name: 'Locrian ♯2',      isPrimary: true  },
    { name: 'Locrian',          isPrimary: false },
    { name: 'HW Diminished',    isPrimary: false },
  ],
  '9sus4': [
    { name: 'Mixolydian',     isPrimary: true  },
    { name: 'Dorian',         isPrimary: false },
    { name: 'Aeolian',        isPrimary: false },
  ],
  '6/9': [
    { name: 'Lydian',             isPrimary: true  },
    { name: 'Ionian (Major)',     isPrimary: false },
  ],
};

function getScalesForQuality(quality: string): ScaleSuggestion[] {
  return QUALITY_SCALES[quality] ?? [{ name: 'Dorian / Mixolydian', isPrimary: true }];
}

// ─── Colour maps ─────────────────────────────────────────────────────────────

const TECHNIQUE_COLORS: Record<Technique, string> = {
  diatonic: '#3b82f6',
  modal_interchange: '#8b5cf6',
  secondary_dominant: '#f59e0b',
  tritone_sub: '#ef4444',
  backdoor: '#f97316',
  chromatic: '#ec4899',
  quartal: '#06b6d4',
  sus: '#10b981',
  modulation: '#6366f1',
  altered_dominant: '#dc2626',
  dim_pedal: '#7c3aed',
  float_chord: '#14b8a6',
  minor_to_major: '#d97706',
  blues: '#2563eb',
  gospel: '#7c3aed',
  bossa_nova: '#059669',
  flamenco: '#dc2626',
  color: '#eab308',
  subv_correlate: '#f97316',
};

const FUNCTION_COLORS: Record<string, string> = {
  Tonic: '#10b981',
  Subdominant: '#3b82f6',
  Dominant: '#ef4444',
  Color: '#8b5cf6',
};

// ─── Props ───────────────────────────────────────────────────────────────────

interface ProgressionDisplayProps {
  results: GeneratedProgression[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRegenerate: (id: string) => void;
  withExtensions?: boolean;
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function ProgressionDisplay({ results, selectedId, onSelect, onRegenerate, withExtensions = false }: ProgressionDisplayProps) {
  if (results.length === 0) return (
    <div style={{ textAlign: 'center', padding: 40, color: '#4b5563' }}>
      <div style={{ fontSize: 30, marginBottom: 8 }}>🎵</div>
      No progressions match the current filters. Try different length or techniques.
    </div>
  );

  const selected = results.find(r => r.id === selectedId) ?? results[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Selected progression — detail view */}
      {selected && <ProgressionDetail progression={selected} onRegenerate={onRegenerate} withExtensions={withExtensions} />}

      {/* List of all results */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ fontSize: 13, color: '#6b7280', marginBottom: 4 }}>
          All matching progressions — click to select:
        </div>
        {results.map(r => {
          const isActive = r.id === (selectedId ?? results[0]?.id);
          const listChords = withExtensions ? addBerkleeExtensions(r.chords) : r.chords;
          return (
            <button
              key={r.id}
              onClick={() => onSelect(r.id)}
              style={{
                display: 'flex', alignItems: 'center', gap: 12,
                padding: '10px 14px', textAlign: 'left',
                background: isActive ? '#1c2128' : '#0d1117',
                border: `1px solid ${isActive ? '#7c3aed' : '#30363d'}`,
                borderRadius: 8, cursor: 'pointer',
              }}
            >
              <div style={{ flex: 1, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {listChords.map((c, i) => (
                  <span key={i} style={{
                    fontFamily: 'monospace', fontSize: 14,
                    color: isActive ? '#e6edf3' : '#8b949e', fontWeight: isActive ? 600 : 400,
                  }}>
                    {c.symbol}
                    {i < listChords.length - 1 && (
                      <span style={{ color: '#30363d', margin: '0 4px' }}>→</span>
                    )}
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                <span style={{
                  fontSize: 10, padding: '1px 6px',
                  background: r.template.style === 'classic' ? '#1d4ed820' : '#7c3aed20',
                  border: `1px solid ${r.template.style === 'classic' ? '#3b82f6' : '#7c3aed'}`,
                  borderRadius: 3, color: r.template.style === 'classic' ? '#93c5fd' : '#c4b5fd',
                }}>
                  {r.template.style}
                </span>
              </div>
              <span style={{ fontSize: 11, color: '#4b5563', flexShrink: 0, maxWidth: 180, textAlign: 'right' }}>
                {r.template.name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Detail panel ─────────────────────────────────────────────────────────────

export function ProgressionDetail({ progression, onRegenerate, withExtensions = false }: {
  progression: GeneratedProgression;
  onRegenerate: (id: string) => void;
  withExtensions?: boolean;
}) {
  const { template, chords, baseChords, key, appliedTransforms } = progression;
  const [showEnriched, setShowEnriched] = useState(true);
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);
  const [bpm, setBpm] = useState(90);
  const [chordVoicingStyles, setChordVoicingStyles] = useState<Record<number, string>>({});
  const handleRef = useRef<SequenceHandle | null>(null);

  useEffect(() => () => handleRef.current?.stop(), []);
  useEffect(() => { handleRef.current?.stop(); }, [progression.id, progression.seed, showEnriched, withExtensions]);
  useEffect(() => { void audioPlayer.preloadAllNotes(); }, []);
  useEffect(() => { setChordVoicingStyles({}); }, [progression.id, showEnriched, withExtensions]);

  const isPlaying = playingIndex !== null;

  const hasTransforms = appliedTransforms.length > 0;
  const rawDisplayChords = hasTransforms && !showEnriched ? baseChords : chords;
  const displayChords = withExtensions ? addBerkleeExtensions(rawDisplayChords) : rawDisplayChords;

  function togglePlay() {
    if (isPlaying) {
      handleRef.current?.stop();
      return;
    }
    void audioPlayer.initAudioContext();
    const voicedChords = displayChords.map((c, i) => ({
      notes: getVoicedNotes(c, chordVoicingStyles[i] ?? 'auto'),
    }));
    handleRef.current = playChordSequence(
      voicedChords,
      bpm,
      i => setPlayingIndex(i),
      () => setPlayingIndex(null),
      true,
    );
  }

  const uniqueTechniques = Array.from(new Set(
    displayChords.flatMap(c => c.techniqueLabel ? [c.techniqueLabel] : [])
  ));

  return (
    <div style={{
      background: '#161b22', border: '1px solid #7c3aed40',
      borderRadius: 12, padding: '20px 20px',
    }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Key of {key} · {displayChords.length} chords · {template.style}</div>
          <h3 style={{ margin: 0, fontSize: 20, color: '#e6edf3' }}>{template.name}</h3>
          <div style={{ fontSize: 13, color: '#8b949e', marginTop: 4 }}>{template.description}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4 }}>Inspired by</div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {template.artists.slice(0, 4).map(a => (
              <span key={a} style={{
                padding: '1px 7px', background: '#1c2128', border: '1px solid #30363d',
                borderRadius: 12, fontSize: 11, color: '#8b949e',
              }}>{a}</span>
            ))}
          </div>
        </div>
      </div>

      {/* Feel + controlli variante */}
      <div style={{ marginBottom: 16, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{
          padding: '3px 10px', background: '#7c3aed20', border: '1px solid #7c3aed',
          borderRadius: 6, fontSize: 12, color: '#c4b5fd', fontStyle: 'italic',
        }}>
          🎭 {template.feel}
        </span>

        {withExtensions && (
          <span style={{
            padding: '3px 10px', background: '#eab30820', border: '1px solid #eab308',
            borderRadius: 6, fontSize: 12, color: '#fcd34d', fontWeight: 600,
          }}>
            ✦ ext.
          </span>
        )}

        {hasTransforms && (
          <>
            <div style={{ display: 'flex', border: '1px solid #30363d', borderRadius: 6, overflow: 'hidden' }}>
              {(['Base', 'Arricchita'] as const).map(lbl => {
                const isOn = (lbl === 'Arricchita') === showEnriched;
                return (
                  <button
                    key={lbl}
                    onClick={() => setShowEnriched(lbl === 'Arricchita')}
                    style={{
                      padding: '4px 12px', fontSize: 12, cursor: 'pointer', border: 'none',
                      background: isOn ? '#7c3aed' : '#0d1117',
                      color: isOn ? '#fff' : '#6b7280', fontWeight: isOn ? 700 : 400,
                    }}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>
            <button
              onClick={() => onRegenerate(progression.id)}
              title="Rigenera le trasformazioni con un nuovo seed"
              style={{
                padding: '4px 12px', fontSize: 12, cursor: 'pointer',
                background: '#0d1117', border: '1px solid #30363d',
                borderRadius: 6, color: '#8b949e',
              }}
            >
              ↻ Varia
            </button>
          </>
        )}
        <button
          onClick={togglePlay}
          style={{
            padding: '4px 14px', fontSize: 13, cursor: 'pointer', fontWeight: 700,
            background: isPlaying ? '#dc2626' : '#10b98130',
            border: `1px solid ${isPlaying ? '#ef4444' : '#10b981'}`,
            borderRadius: 6, color: isPlaying ? '#fff' : '#6ee7b7',
          }}
        >
          {isPlaying ? '⏹ Stop' : '▶ Play'}
        </button>
        <label style={{ fontSize: 11, color: '#6b7280', display: 'flex', alignItems: 'center', gap: 4 }}>
          BPM
          <input
            type="number" min={40} max={200} value={bpm}
            onChange={e => setBpm(Number(e.target.value) || 90)}
            style={{
              width: 54, padding: '3px 6px', background: '#0d1117',
              border: '1px solid #30363d', borderRadius: 4, color: '#e6edf3', fontSize: 12,
            }}
          />
        </label>
      </div>

      {/* Chord blocks */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
        {displayChords.map((chord, i) => (
          <ChordBlock
            key={`${progression.seed}-${showEnriched}-${i}`}
            chord={chord} index={i + 1} total={displayChords.length}
            playing={playingIndex === i}
            voicingStyle={chordVoicingStyles[i] ?? 'auto'}
            onVoicingChange={style => setChordVoicingStyles(prev => ({ ...prev, [i]: style }))}
          />
        ))}
      </div>

      {/* Mosse applicate dal motore */}
      {hasTransforms && showEnriched && (
        <div style={{ borderTop: '1px solid #30363d', paddingTop: 12, marginBottom: 12 }}>
          <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 8 }}>🌶 Mosse del motore:</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {appliedTransforms.map((t, i) => (
              <span key={i} title={t.explain} style={{
                padding: '3px 10px', background: '#dc262615', border: '1px solid #ef444455',
                borderRadius: 5, fontSize: 12, color: '#fca5a5', cursor: 'help',
              }}>
                {t.label}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Techniques used */}
      {uniqueTechniques.length > 0 && (
        <div style={{ borderTop: '1px solid #30363d', paddingTop: 12 }}>
          <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 8 }}>Techniques used in this progression:</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {uniqueTechniques.map(t => (
              <span key={t} style={{
                padding: '3px 10px', background: '#1c2128', border: '1px solid #30363d',
                borderRadius: 5, fontSize: 12, color: '#8b949e',
              }}>
                {t}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ── Scale suggestions ──────────────────────────────────────────────── */}
      <ScaleMap chords={displayChords} />

      {/* Chord tones */}
      <div style={{ borderTop: '1px solid #30363d', paddingTop: 12, marginTop: 12 }}>
        <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 8 }}>Chord tones:</div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {displayChords.map((chord, i) => (
            <div key={i} style={{ minWidth: 80 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#e6edf3', fontFamily: 'monospace', marginBottom: 4 }}>
                {chord.symbol}
              </div>
              <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                {chord.notes.slice(0, 6).map((n, j) => (
                  <span key={j} style={{
                    padding: '1px 5px', background: '#1c2128', borderRadius: 3,
                    fontSize: 10, color: '#8b949e', fontFamily: 'monospace',
                  }}>{n}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Scale map ────────────────────────────────────────────────────────────────

function ScaleMap({ chords }: { chords: ResolvedChord[] }) {
  return (
    <div style={{ borderTop: '1px solid #30363d', paddingTop: 14, marginTop: 12 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: '#8b949e' }}>🎹 Scale suggestions</span>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            fontSize: 10, color: '#c4b5fd',
          }}>
            <span style={{ fontSize: 10 }}>★</span> primary
          </span>
          <span style={{ fontSize: 10, color: '#6b7280' }}>· alternatives</span>
        </div>
      </div>

      {/* Per-chord columns */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        {chords.map((chord, i) => {
          const scales = getScalesForQuality(chord.quality);
          const primary = scales.find(s => s.isPrimary);
          const alts = scales.filter(s => !s.isPrimary);

          return (
            <div key={i} style={{
              flex: '1 1 110px', minWidth: 100, maxWidth: 180,
              background: '#0d1117', border: '1px solid #21262d',
              borderRadius: 8, padding: '10px 10px 8px',
            }}>
              {/* Chord symbol */}
              <div style={{
                fontFamily: 'monospace', fontSize: 14, fontWeight: 700,
                color: '#e6edf3', marginBottom: 8,
                paddingBottom: 6, borderBottom: '1px solid #21262d',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              }}>
                <span>{chord.symbol}</span>
                <span style={{
                  fontSize: 9, fontFamily: 'sans-serif', fontWeight: 600,
                  color: '#4b5563', background: '#1c2128',
                  border: '1px solid #30363d', borderRadius: 10,
                  padding: '1px 5px',
                }}>
                  {scales.length} scale{scales.length !== 1 ? 's' : ''}
                </span>
              </div>

              {/* Primary scale */}
              {primary && (
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 4,
                  padding: '4px 7px', borderRadius: 5, marginBottom: 4,
                  background: '#7c3aed18', border: '1px solid #7c3aed33',
                }}>
                  <span style={{ fontSize: 9, color: '#a78bfa' }}>★</span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: '#c4b5fd', lineHeight: 1.3 }}>
                    {primary.name}
                  </span>
                </div>
              )}

              {/* Alternatives */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {alts.map((scale, j) => (
                  <div key={j} style={{
                    padding: '3px 7px', borderRadius: 5,
                    background: '#1c2128', border: '1px solid #30363d',
                  }}>
                    <span style={{ fontSize: 10, color: '#6b7280', lineHeight: 1.3 }}>
                      {scale.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Chord block ──────────────────────────────────────────────────────────────

function ChordBlock({ chord, index, total, playing = false, voicingStyle = 'auto', onVoicingChange }: {
  chord: ResolvedChord; index: number; total: number; playing?: boolean;
  voicingStyle?: string; onVoicingChange?: (style: string) => void;
}) {
  const techniqueColor = chord.technique ? TECHNIQUE_COLORS[chord.technique] : undefined;
  const functionColor = FUNCTION_COLORS[chord.function] ?? '#6b7280';
  const scales = getScalesForQuality(chord.quality);
  const primaryScale = scales.find(s => s.isPrimary);
  const isTransformed = !!chord.inserted || !!chord.transformOf;

  return (
    <div
      title={chord.transformExplain}
      style={{
        flex: '1 1 100px', minWidth: 90, maxWidth: 160,
        background: chord.inserted ? '#0d111780' : '#0d1117',
        border: playing
          ? '2px solid #10b981'
          : `1px ${chord.inserted ? 'dashed' : 'solid'} ${techniqueColor ?? '#30363d'}`,
        boxShadow: playing ? '0 0 12px #10b98155' : undefined,
        borderRadius: 10, padding: '12px 12px 10px',
        position: 'relative', display: 'flex', flexDirection: 'column', gap: 6,
      }}
    >
      {/* Index */}
      <div style={{ position: 'absolute', top: 6, left: 9, fontSize: 10, color: '#4b5563' }}>
        {index}/{total}
      </div>

      {/* Badge trasformazione */}
      {isTransformed && chord.transformLabel && (
        <div style={{
          position: 'absolute', top: 4, right: 6,
          fontSize: 9, fontWeight: 700, color: techniqueColor ?? '#fca5a5',
          background: '#161b22', border: `1px solid ${techniqueColor ?? '#ef4444'}55`,
          borderRadius: 8, padding: '1px 6px',
        }}>
          {chord.inserted ? `+ ${chord.transformLabel}` : chord.transformLabel}
        </div>
      )}

      {/* Degree */}
      <div style={{ fontSize: 11, color: '#6b7280', marginTop: 10 }}>{chord.degree}</div>

      {/* Chord symbol */}
      <div style={{ fontSize: 20, fontWeight: 700, color: '#e6edf3', fontFamily: 'monospace', lineHeight: 1 }}>
        {chord.symbol}
      </div>

      {/* Era... (per sostituzioni) */}
      {chord.transformOf && (
        <div style={{ fontSize: 10, color: '#6b7280', textDecoration: 'line-through' }}>
          era {chord.transformOf}
        </div>
      )}

      {/* Harmonic function badge */}
      <div style={{
        fontSize: 10, fontWeight: 600, color: functionColor,
        padding: '1px 5px', background: `${functionColor}20`, borderRadius: 3,
        display: 'inline-block', width: 'fit-content',
      }}>
        {chord.function}
      </div>

      {/* Technique annotation */}
      {chord.annotation && (
        <div style={{ fontSize: 10, color: techniqueColor ?? '#6b7280', lineHeight: 1.4, marginTop: 2 }}>
          {chord.annotation}
        </div>
      )}

      {/* ── Scale hint ── */}
      <div style={{
        marginTop: 4, paddingTop: 6, borderTop: '1px solid #21262d',
      }}>
        <div style={{ fontSize: 9, color: '#4b5563', letterSpacing: '0.06em', marginBottom: 2, textTransform: 'uppercase' }}>
          Scale
        </div>
        {primaryScale && (
          <div style={{ fontSize: 10, fontWeight: 600, color: '#a78bfa', lineHeight: 1.3, marginBottom: 2 }}>
            ★ {primaryScale.name}
          </div>
        )}
        {scales.length > 1 && (
          <div style={{
            display: 'inline-block', fontSize: 9, color: '#4b5563',
            background: '#1c2128', border: '1px solid #30363d',
            borderRadius: 8, padding: '1px 5px',
          }}>
            +{scales.length - 1} more
          </div>
        )}
      </div>

      {/* Voicing selector */}
      <div style={{ marginTop: 4, paddingTop: 6, borderTop: '1px solid #21262d' }}>
        <div style={{
          fontSize: 9, color: voicingStyle !== 'auto' ? '#a78bfa' : '#4b5563',
          letterSpacing: '0.06em', marginBottom: 3, textTransform: 'uppercase' as const,
        }}>
          Voicing
        </div>
        <select
          value={voicingStyle}
          onChange={e => { e.stopPropagation(); onVoicingChange?.(e.target.value); }}
          onClick={e => e.stopPropagation()}
          style={{
            width: '100%', background: '#0d1117',
            border: '1px solid #30363d', borderRadius: 3,
            color: '#c4b5fd', fontSize: 10, padding: '2px 4px', cursor: 'pointer',
          }}
        >
          {VOICING_OPTIONS.map(o => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>

      {/* Arrow to next */}
      {index < total && (
        <div style={{
          position: 'absolute', right: -14, top: '50%', transform: 'translateY(-50%)',
          fontSize: 14, color: '#30363d', zIndex: 2,
        }}>→</div>
      )}
    </div>
  );
}
