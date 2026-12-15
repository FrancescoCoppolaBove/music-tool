import { getChordNotes, noteToSemitone, spellDegree } from '@shared/utils/musicTheory';
import type { GeneratedProgression, ProgressionChord, ResolvedChord } from '../types/progression.types';
import { CORPUS_TABLES, type CorpusStyle, type CorpusTable } from '../data/corpusTables';
import { resolveChord } from './progressionGenerator';
import { applyTransforms, mulberry32, type Rng } from './transformEngine';

// ─── Generatore casuale di progressioni funzionali ───────────────────────────
//
// Scheletro diatonico costruito come cammino tra le regioni Tonica / Sottodominante /
// Dominante, sul percorso standard T → SD → D → T (Ramos, Mapping Tonal Harmony,
// MTH 9–18). Famiglie funzionali in maggiore da Berklee Harmony 1 (p. 41) e
// Mulholland & Hojnacki, Berklee Book of Jazz Harmony (pp. 7–8); in minore da
// Mulholland cap. 4 (p. 98). I pesi seguono la gerarchia dei moti di fondamentale:
// giù di 5ª il più forte, poi giù di 4ª, terze discendenti più comuni delle
// ascendenti, moto per grado sempre con cambio di funzione (Berklee H1 pp. 37–38;
// Mulholland pp. 9–13). Il colore cromatico (dominanti secondarie, SubV,
// interscambio modale…) arriva poi dal motore di trasformazioni, dosato da `spice`.

export type RandomMode = 'major' | 'minor';

// 'functional' = tabelle scritte a mano qui sotto; gli altri stili imparano le
// transizioni dai corpus di brani (scripts/progression-corpus → data/corpusTables.ts).
export type RandomStyle = 'functional' | CorpusStyle;

type Fn = 'Tonic' | 'Subdominant' | 'Dominant';

interface DegreeDef {
  quality: string;
  fn: Fn;
  next: Record<string, number>; // grado successivo → peso
}

const MAJOR: Record<string, DegreeDef> = {
  I:   { quality: 'maj7', fn: 'Tonic',       next: { IV: 3, II: 3, VI: 3, V: 2, III: 1 } },
  // II-7 → I è la cadenza plagale; II-7 → VII-7b5 è una coppia "debole" (Mulholland pp. 11, 19).
  II:  { quality: 'm7',   fn: 'Subdominant', next: { V: 6, IV: 1, I: 1 } },
  // IIIm è ambiguo T/D (Ramos MTH 18): qui fa da sostituto di tonica che scende di 5ª a VIm.
  III: { quality: 'm7',   fn: 'Tonic',       next: { VI: 5, IV: 2, II: 1 } },
  IV:  { quality: 'maj7', fn: 'Subdominant', next: { V: 4, II: 2, I: 1, VII: 1, III: 1 } },
  // Risoluzioni d'inganno su VI-7 e III-7 (Berklee H1 p. 43; Mulholland pp. 10–11).
  V:   { quality: '7',    fn: 'Dominant',    next: { I: 6, VI: 2, III: 1 } },
  VI:  { quality: 'm7',   fn: 'Tonic',       next: { II: 5, IV: 3, V: 1 } },
  // Dominante per Berklee H1 (p. 41), ma quasi assente nel jazz (Mulholland p. 8):
  // ci si arriva solo da IV, giù di 5ª nel ciclo diatonico.
  VII: { quality: 'm7b5', fn: 'Dominant',    next: { I: 3, III: 2 } },
};

// Minore "complesso": eolio + V7 dalla minore armonica (Mulholland p. 98). Niente VII°7:
// in minore si usa raramente al posto di V7, più che altro come accordo perno (p. 96).
// bVII7 sta nella regione di dominante e risolve su bIII o, d'inganno, su Im (Ramos MTH 18);
// Mulholland (p. 97) lo considera piuttosto una cadenza sottodominante (IV-7 bVII7 I-).
const MINOR: Record<string, DegreeDef> = {
  I:    { quality: 'm7',   fn: 'Tonic',       next: { IV: 3, bVI: 3, II: 2, bVII: 2, V: 2, bIII: 2 } },
  II:   { quality: 'm7b5', fn: 'Subdominant', next: { V: 6 } },
  bIII: { quality: 'maj7', fn: 'Tonic',       next: { bVI: 3, IV: 2, II: 2 } },
  IV:   { quality: 'm7',   fn: 'Subdominant', next: { V: 4, bVII: 3, II: 1, I: 1 } },
  V:    { quality: '7',    fn: 'Dominant',    next: { I: 6, bVI: 2 } },
  bVI:  { quality: 'maj7', fn: 'Subdominant', next: { II: 3, bVII: 3, V: 2, IV: 1 } },
  bVII: { quality: '7',    fn: 'Dominant',    next: { bIII: 4, I: 3 } },
};

const TABLES: Record<RandomMode, Record<string, DegreeDef>> = { major: MAJOR, minor: MINOR };

export const RANDOM_LENGTHS = [2, 3, 4, 5, 6, 7, 8];

const SHORT_FN: Record<Fn, string> = { Tonic: 'T', Subdominant: 'SD', Dominant: 'D' };

function pick(weights: Record<string, number>, rng: Rng): string {
  const entries = Object.entries(weights);
  let r = rng() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [degree, w] of entries) {
    r -= w;
    if (r < 0) return degree;
  }
  return entries[entries.length - 1][0];
}

// Cammino dalla tonica; l'ultimo accordo deve poter tornare su I, così il loop chiude
// con una cadenza (autentica, plagale o backdoor).
function walk(table: Record<string, DegreeDef>, length: number, rng: Rng): string[] {
  for (let attempt = 0; attempt < 200; attempt++) {
    const path = ['I'];
    while (path.length < length) path.push(pick(table[path[path.length - 1]].next, rng));
    if (table[path[path.length - 1]].next.I) return path;
  }
  // Fallback sempre valido: I, poi SD alternati, chiusura su V.
  return [...Array.from({ length: length - 1 }, (_, i) => (i === 0 ? 'I' : i % 2 ? 'IV' : 'II')), 'V'];
}

export interface RandomProgressionOptions {
  key: string;
  mode: RandomMode;
  length: number;
  spice: number;
  seed: number;
  style?: RandomStyle;
}

export function generateRandomProgression(opts: RandomProgressionOptions): GeneratedProgression | null {
  const { key, mode, spice, seed, style = 'functional' } = opts;
  if (noteToSemitone(key) < 0) return null;
  const length = Math.max(2, Math.min(8, Math.round(opts.length)));
  if (style !== 'functional') return corpusProgression(key, mode, length, style, seed);
  const table = TABLES[mode];
  const rng = mulberry32(seed);

  const skeleton: ProgressionChord[] = walk(table, length, rng).map(degree => ({
    degree,
    quality: table[degree].quality,
    function: table[degree].fn,
  }));
  const baseChords = skeleton.map(c => resolveChord(key, c, mode));
  const path = skeleton.map(c => SHORT_FN[c.function as Fn]).join(' → ');

  return recolorRandomProgression({
    id: `random-${seed}`,
    template: {
      id: 'random',
      name: 'Random functional progression',
      chords: skeleton,
      style: 'classic',
      techniques: ['diatonic'],
      description: `Functional path: ${path} → back to I`,
      artists: ['Berklee Harmony', 'Mulholland & Hojnacki', 'A. J. Ramos'],
      feel: skeleton.map(c => c.degree).join(' – '),
      lengths: [length],
      mode,
    },
    key,
    chords: baseChords,
    baseChords,
    seed,
    appliedTransforms: [],
    description: `Functional path: ${path}`,
  }, spice, seed + 1);
}

// Colore cromatico sopra lo scheletro (solo sostituzioni/decorazioni, così il numero
// di accordi resta quello richiesto). Usato anche da "Varia" con un seed nuovo.
export function recolorRandomProgression(prog: GeneratedProgression, spice: number, seed: number): GeneratedProgression {
  const mode = prog.template.mode === 'minor' ? 'minor' : 'major';
  const { chords, applied } = applyTransforms(prog.baseChords, prog.key, mode, { spice, allowed: [], seed, keepLength: true });
  return { ...prog, chords, seed, appliedTransforms: applied };
}

// ─── Stili da corpus (jazz / fusion) ─────────────────────────────────────────
//
// Catena di Markov di ordine 1 sugli stati del corpus (grado + colore + basso):
// parte da un accordo di tonica che apre una sezione e, come lo stile funzionale,
// accetta solo cammini il cui ultimo accordo nel corpus va verso I (il loop chiude).

const CORPUS_LABEL: Record<CorpusStyle, string> = {
  jazz: 'Real Book',
  fusion: 'Snarky Puppy · Yellowjackets',
};

const STATE = /^([b#]?(?:VII|VI|V|IV|III|II|I))(.*?)(?:\/([b#]?(?:VII|VI|V|IV|III|II|I)))?$/;

function parseState(state: string): { degree: string; colour: string; bass?: string } {
  const m = state.match(STATE);
  return m ? { degree: m[1], colour: m[2], bass: m[3] } : { degree: 'I', colour: '' };
}

function functionOf(degree: string, colour: string): string {
  if (colour === '7' || colour === '°' || degree === 'V' || degree === 'VII') return 'Dominant';
  if (['I', 'III', 'VI', 'bIII'].includes(degree)) return 'Tonic';
  if (['II', 'IV', 'bII', 'bVI', 'bVII'].includes(degree)) return 'Subdominant';
  return 'Color';
}

function without(weights: Record<string, number>, state: string): Record<string, number> {
  return Object.fromEntries(Object.entries(weights).filter(([s]) => s !== state));
}

function corpusWalk(table: CorpusTable, length: number, rng: Rng): string[] {
  const tonic = Object.fromEntries(Object.entries(table.starts).filter(([s]) => parseState(s).degree === 'I'));
  const starts = Object.keys(tonic).length > 0 ? tonic : table.starts;
  let path: string[] = [];
  for (let attempt = 0; attempt < 300; attempt++) {
    path = [pick(starts, rng)];
    while (path.length < length) {
      const prev = path[path.length - 1];
      const next = without(table.next[prev] ?? {}, prev);
      // Vicolo cieco nel corpus: si riparte da un inizio di sezione.
      path.push(pick(Object.keys(next).length > 0 ? next : without(table.starts, prev), rng));
    }
    const exits = Object.keys(table.next[path[path.length - 1]] ?? {});
    if (exits.some(s => s === path[0] || parseState(s).degree === 'I')) return path;
  }
  return path;
}

function resolveState(key: string, state: string, table: CorpusTable, rng: Rng): ResolvedChord {
  const { degree, colour, bass } = parseState(state);
  const options = table.qualities[state] ?? [['', 'maj', 1]];
  const [written, formula] = options[Number(pick(Object.fromEntries(options.map((o, i) => [i, o[2]])), rng))];
  const root = spellDegree(key, degree);
  const bassNote = bass ? spellDegree(key, bass) : undefined;
  const notes = getChordNotes(root, formula);
  return {
    degree: state,
    root,
    quality: formula,
    symbol: `${root}${written}${bassNote ? `/${bassNote}` : ''}`,
    // Il primo elemento è il basso nella riproduzione (voiceChord).
    notes: bassNote ? [bassNote, ...notes.filter(n => noteToSemitone(n) !== noteToSemitone(bassNote))] : notes,
    function: functionOf(degree, colour),
  };
}

// Brani del corpus che contengono le stesse sequenze di tre gradi (loop compreso).
export function matchingSongs(style: CorpusStyle, states: string[]): string[] {
  const cycle = states.length > 1 ? [...states, states[0], states[1]] : states;
  const counts = new Map<string, number>();
  for (let i = 0; i + 2 < cycle.length; i++) {
    for (const title of CORPUS_TABLES.trigrams[style][cycle.slice(i, i + 3).join(' ')] ?? []) {
      counts.set(title, (counts.get(title) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([title]) => title);
}

function corpusProgression(key: string, mode: RandomMode, length: number, style: CorpusStyle, seed: number): GeneratedProgression {
  const table = CORPUS_TABLES.tables[style][mode];
  const rng = mulberry32(seed);
  const states = corpusWalk(table, length, rng);
  const chords = states.map(s => resolveState(key, s, table, rng));
  const songs = matchingSongs(style, states);
  const source = `${CORPUS_TABLES.songs[style]} ${CORPUS_LABEL[style]} tunes`;

  return {
    id: `random-${style}-${seed}`,
    template: {
      id: `random-${style}`,
      name: `Random ${style} progression`,
      chords: chords.map(c => ({ degree: c.degree, quality: c.quality, function: c.function })),
      style: style === 'jazz' ? 'classic' : 'modern',
      techniques: [],
      description: songs.length > 0
        ? `Chord moves learned from ${source}; this sequence also appears in the songs on the right.`
        : `Chord moves learned from ${source}, combined into a sequence none of them uses.`,
      artists: songs.length > 0 ? songs : [CORPUS_LABEL[style]],
      feel: states.join(' – '),
      lengths: [length],
      mode,
    },
    key,
    chords,
    baseChords: chords,
    seed,
    appliedTransforms: [],
    description: `Chord moves learned from ${source}`,
  };
}
