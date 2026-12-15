// Analisi di un corpus (corpus/*.json): sigle → gradi relativi al centro tonale di
// sezione, poi transizioni tra gradi e moti di fondamentale. Stampa un report Markdown.
//
//   npx tsx scripts/progression-corpus/analyze.ts scripts/progression-corpus/corpus/*.json
//
// Le transizioni restano dentro la sezione (più il ritorno al primo accordo per i vamp
// `loop`): tra sezioni con centri diversi il "grado" non avrebbe senso.
import { readFileSync } from 'node:fs';

export interface CorpusSection { label: string; center: string; mode: 'major' | 'minor'; loop?: boolean; chords: string[] }
// `style` sul brano prevale su quello del file (brani di confine, es. Red Clay nel Real Book).
export interface CorpusSong { title: string; composer: string; album?: string; style?: string; sections: CorpusSection[] }
export interface Corpus { style: string; source: string; notes?: string; songs: CorpusSong[] }

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const DEGREES = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];

export function pitchClass(note: string): number {
  const base = PC[note[0]];
  if (base === undefined) throw new Error(`Bad note: ${note}`);
  return (base + (note.includes('#') ? 1 : 0) - (note.includes('b') ? 1 : 0) + 12) % 12;
}

export interface ParsedSymbol { root: string; quality: string; bass?: string }

export function parseSymbol(symbol: string): ParsedSymbol {
  // "6/9" è una qualità, non uno slash chord.
  const m = symbol.match(/^([A-G][b#]?)(.*?)(?:\/([A-G][b#]?))?$/);
  if (!m) throw new Error(`Bad chord symbol: ${symbol}`);
  return { root: m[1], quality: m[2], bass: m[3] };
}

// Famiglia di qualità: abbastanza fine da distinguere i colori (sus, Δ, power chord),
// abbastanza grossa da far emergere pattern su un corpus piccolo.
export function qualityClass(q: string): string {
  if (q.includes('ø') || /^m7?\(?b5/.test(q)) return 'ø';
  if (/dim|°/.test(q)) return '°';
  if (q.includes('+')) return '+';
  if (q.includes('sus')) return 'sus';
  if (/^m(?!aj)/.test(q)) return 'm';
  if (q.startsWith('maj')) return 'Δ';
  if (q === '5') return '5';
  if (/^(7|9|11|13|alt)/.test(q) && !q.startsWith('add')) return '7';
  return ''; // triade maggiore, add2/add4/add9, 6, 6/9
}

export function degreeLabel(symbol: string, center: string): string {
  const { root, quality, bass } = parseSymbol(symbol);
  const c = pitchClass(center);
  const deg = DEGREES[(pitchClass(root) - c + 12) % 12];
  const slash = bass && pitchClass(bass) !== pitchClass(root) ? `/${DEGREES[(pitchClass(bass) - c + 12) % 12]}` : '';
  return `${deg}${qualityClass(quality)}${slash}`;
}

const MOTION: Record<number, string> = {
  1: 'up m2', 2: 'up M2', 3: 'up m3', 4: 'up M3', 5: 'up 4th (= down 5th)', 6: 'tritone',
  7: 'up 5th (= down 4th)', 8: 'down M3', 9: 'down m3', 10: 'down M2', 11: 'down m2',
};

export function analyze(corpus: Corpus) {
  const bigrams = new Map<string, { count: number; songs: Set<string> }>();
  const motions = new Map<number, number>();
  const classes = new Map<string, number>();
  let chords = 0;
  let slash = 0;
  for (const song of corpus.songs) {
    for (const sec of song.sections) {
      const labels = sec.chords.map(ch => degreeLabel(ch, sec.center));
      chords += sec.chords.length;
      for (const ch of sec.chords) {
        const { quality, bass, root } = parseSymbol(ch);
        const cls = qualityClass(quality) || 'major/add';
        classes.set(cls, (classes.get(cls) ?? 0) + 1);
        if (bass && bass !== root) slash++;
      }
      const pairs: [number, number][] = labels.slice(1).map((_, i) => [i, i + 1]);
      if (sec.loop && labels.length > 1) pairs.push([labels.length - 1, 0]);
      for (const [a, b] of pairs) {
        const key = `${labels[a]} → ${labels[b]}`;
        const entry = bigrams.get(key) ?? { count: 0, songs: new Set<string>() };
        entry.count++;
        entry.songs.add(song.title);
        bigrams.set(key, entry);
        const interval = (pitchClass(parseSymbol(sec.chords[b]).root) - pitchClass(parseSymbol(sec.chords[a]).root) + 12) % 12;
        motions.set(interval, (motions.get(interval) ?? 0) + 1);
      }
    }
  }
  return { bigrams, motions, classes, chords, slash };
}

function report(corpus: Corpus): string {
  const { bigrams, motions, classes, chords, slash } = analyze(corpus);
  const transitions = [...motions.values()].reduce((a, b) => a + b, 0);
  const pct = (n: number, d: number) => `${Math.round((100 * n) / d)}%`;
  const out: string[] = [];
  out.push(`# Corpus "${corpus.style}": ${corpus.songs.length} songs, ${chords} chords, ${transitions} transitions`, '');
  out.push('## Songs by degree', '');
  for (const song of corpus.songs) {
    out.push(`### ${song.title} (${song.composer})`);
    for (const sec of song.sections) {
      out.push(`- **${sec.label}**, center ${sec.center} ${sec.mode}${sec.loop ? ', loop' : ''}: ${sec.chords.map(c => degreeLabel(c, sec.center)).join(' – ')}`);
    }
    out.push('');
  }
  out.push('## Root motion', '', '| Motion | Count | Share |', '|---|---|---|');
  for (const [iv, n] of [...motions].sort((a, b) => b[1] - a[1])) {
    out.push(`| ${iv === 0 ? 'same root (colour change)' : MOTION[iv]} | ${n} | ${pct(n, transitions)} |`);
  }
  out.push('', '## Chord colours', '', '| Class | Count | Share |', '|---|---|---|');
  for (const [cls, n] of [...classes].sort((a, b) => b[1] - a[1])) out.push(`| ${cls} | ${n} | ${pct(n, chords)} |`);
  out.push(`| slash chords (any class) | ${slash} | ${pct(slash, chords)} |`);
  out.push('', '## Most frequent transitions (degree + colour)', '', '| Transition | Count | Songs |', '|---|---|---|');
  for (const [k, v] of [...bigrams].sort((a, b) => b[1].count - a[1].count).slice(0, 30)) {
    out.push(`| ${k} | ${v.count} | ${[...v.songs].join(', ')} |`);
  }
  return out.join('\n');
}

// Più file dello stesso stile vengono uniti in un solo report.
const files = process.argv[1]?.endsWith('analyze.ts') ? process.argv.slice(2) : [];
if (files.length > 0) {
  const corpora = files.map(f => JSON.parse(readFileSync(f, 'utf8')) as Corpus);
  console.log(report({
    style: corpora[0].style,
    source: corpora.map(c => c.source).join('; '),
    songs: corpora.flatMap(c => c.songs),
  }));
}
