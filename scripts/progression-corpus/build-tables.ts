// Corpus (corpus/*.json) → tabelle di transizione usate dal generatore casuale.
// Scrive src/features/chord-progression/data/corpusTables.ts (file generato, versionato).
//
//   npm run corpus:build
//
// Stato = grado + colore (+ basso dello slash) relativo al centro della sezione, come
// in analyze.ts. Ogni brano pesa 1/√(sue transizioni): né i vamp brevi né le forme
// lunghe dominano le tabelle.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { degreeLabel, parseSymbol, type Corpus } from './analyze';

export const STYLES = ['jazz', 'fusion'] as const;
export type CorpusStyle = typeof STYLES[number];
type Mode = 'major' | 'minor';

interface Table {
  starts: Record<string, number>;
  next: Record<string, Record<string, number>>;
  qualities: Record<string, [display: string, formula: string, weight: number][]>;
}

export interface CorpusTables {
  songs: Record<CorpusStyle, number>;
  tables: Record<CorpusStyle, Record<Mode, Table>>;
  trigrams: Record<CorpusStyle, Record<string, string[]>>;
}

// Qualità scritta nel corpus → chiave di CHORD_FORMULAS (per note, voicing e scale).
// La sigla mostrata resta quella originale.
export function formulaFor(quality: string): string {
  const q = quality.replace(/[()]/g, '');
  if (q === '') return 'maj';
  if (q.includes('ø') || /^m7?b5/.test(q)) return 'm7b5';
  if (/^(dim|°)/.test(q)) return q.includes('7') ? 'dim7' : 'dim';
  if (/^m(?!aj)/.test(q)) {
    if (q.includes('maj7')) return 'mMaj7';
    if (q.startsWith('m6/9')) return 'm6/9';
    if (q.startsWith('m6')) return 'm6';
    if (q.includes('13')) return 'm13';
    if (q.includes('11') || q.includes('add4')) return 'm11';
    if (q.includes('9')) return q.startsWith('madd') ? 'madd9' : 'm9';
    return q.includes('7') ? 'm7' : 'm';
  }
  if (q.startsWith('maj')) {
    if (q.includes('#5')) return 'augMaj7';
    if (q.includes('9') && q.includes('#11')) return 'maj9#11';
    if (q.includes('#11') || q.includes('b5')) return 'maj7#11';
    if (q.includes('13')) return 'maj13';
    return q.includes('9') ? 'maj9' : 'maj7';
  }
  if (q.includes('sus')) return /7|9|13/.test(q) ? '7sus4' : 'sus4';
  if (q.startsWith('+')) return q.includes('7') ? '7#5' : 'aug';
  if (q.startsWith('6/9')) return '6/9';
  if (q.startsWith('6')) return '6';
  if (q === '5') return '5';
  if (q.startsWith('add4')) return 'maj';
  if (/^(2|add)/.test(q)) return 'add9';
  if (q.includes('alt')) return '7alt';
  if (q.includes('#5') && q.includes('#9')) return '7#5#9';
  if (q.includes('b5') && q.includes('b9')) return '7b5b9';
  if (q.includes('#9')) return '7#9';
  if (q.includes('b9')) return '7b9';
  if (q.includes('#11')) return q.startsWith('9') ? '9#11' : '7#11';
  if (q.includes('b5')) return '7b5';
  if (q.includes('#5')) return '7#5';
  if (q.startsWith('13')) return '13';
  if (q.startsWith('11')) return '11';
  if (q.startsWith('9')) return '9';
  return '7';
}

const round = (n: number) => Math.round(n * 1000) / 1000;

function add(map: Record<string, number>, key: string, w: number) {
  map[key] = round((map[key] ?? 0) + w);
}

export function buildTables(corpora: Corpus[]): CorpusTables {
  const empty = (): Table => ({ starts: {}, next: {}, qualities: {} });
  const out: CorpusTables = {
    songs: { jazz: 0, fusion: 0 },
    tables: { jazz: { major: empty(), minor: empty() }, fusion: { major: empty(), minor: empty() } },
    trigrams: { jazz: {}, fusion: {} },
  };
  const qualityWeights = new Map<Table, Map<string, Map<string, number>>>();

  for (const corpus of corpora) {
    for (const song of corpus.songs) {
      const style = (song.style ?? corpus.style) as CorpusStyle;
      if (!STYLES.includes(style)) throw new Error(`${song.title}: unknown style "${style}"`);
      out.songs[style]++;
      const n = song.sections.reduce((s, sec) => s + sec.chords.length - 1 + (sec.loop ? 1 : 0), 0);
      const w = 1 / Math.sqrt(Math.max(1, n));

      for (const sec of song.sections) {
        const table = out.tables[style][sec.mode];
        const states = sec.chords.map(c => degreeLabel(c, sec.center));
        add(table.starts, states[0], w);

        const qmap = qualityWeights.get(table) ?? new Map<string, Map<string, number>>();
        qualityWeights.set(table, qmap);
        sec.chords.forEach((c, i) => {
          const display = parseSymbol(c).quality;
          const perState = qmap.get(states[i]) ?? new Map<string, number>();
          qmap.set(states[i], perState);
          const key = `${display}|${formulaFor(display)}`;
          perState.set(key, (perState.get(key) ?? 0) + w);
        });

        // Lo stesso grado con un colore diverso (Im7 → Im6) non è una transizione.
        const walk = states.filter((s, i) => i === 0 || s !== states[i - 1]);
        const loops = sec.loop && walk.length > 1 && walk[walk.length - 1] !== walk[0];
        // Per un vamp aggiungo il ritorno all'inizio (e il secondo accordo, per i trigrammi).
        const cycle = loops ? [...walk, walk[0], walk[1]] : walk;
        const pairCount = loops ? walk.length : walk.length - 1;
        for (let i = 0; i < pairCount; i++) {
          table.next[cycle[i]] ??= {};
          add(table.next[cycle[i]], cycle[i + 1], w);
        }
        for (let i = 0; i + 2 < cycle.length; i++) {
          const titles = (out.trigrams[style][cycle.slice(i, i + 3).join(' ')] ??= []);
          if (!titles.includes(song.title)) titles.push(song.title);
        }
      }
    }
  }

  for (const [table, qmap] of qualityWeights) {
    for (const [state, perState] of qmap) {
      table.qualities[state] = [...perState].map(([k, wt]) => {
        const [display, formula] = k.split('|');
        return [display, formula, round(wt)];
      });
    }
  }
  return out;
}

export function loadCorpora(dir = new URL('./corpus/', import.meta.url)): Corpus[] {
  return readdirSync(dir).filter(f => f.endsWith('.json')).sort()
    .map(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as Corpus);
}

export function renderModule(tables: CorpusTables): string {
  return `// Generated by scripts/progression-corpus/build-tables.ts from scripts/progression-corpus/corpus/*.json.
// Do not edit by hand: change the corpus and run \`npm run corpus:build\`.

export type CorpusStyle = 'jazz' | 'fusion';

export interface CorpusTable {
  /** Section-opening states → weight. */
  starts: Record<string, number>;
  /** State → next state → weight. A state is degree + colour (+ "/bass degree"), e.g. "bVIIsus/bVI". */
  next: Record<string, Record<string, number>>;
  /** State → [written quality, CHORD_FORMULAS key, weight]. */
  qualities: Record<string, [string, string, number][]>;
}

export interface CorpusTables {
  songs: Record<CorpusStyle, number>;
  tables: Record<CorpusStyle, Record<'major' | 'minor', CorpusTable>>;
  /** "IIm V7 IΔ" → songs that contain that degree sequence. */
  trigrams: Record<CorpusStyle, Record<string, string[]>>;
}

export const CORPUS_TABLES: CorpusTables = ${JSON.stringify(tables)};
`;
}

export const GENERATED_PATH = new URL('../../src/features/chord-progression/data/corpusTables.ts', import.meta.url);

if (process.argv.includes('--write')) {
  writeFileSync(GENERATED_PATH, renderModule(buildTables(loadCorpora())));
  console.log(`Wrote ${GENERATED_PATH.pathname}`);
}
