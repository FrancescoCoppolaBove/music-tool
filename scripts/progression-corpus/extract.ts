// Bozza delle sigle accordali da una parte (Keyboard/Guitar) dei songbook ufficiali
// Snarky Puppy, scritti con il font jazz di Finale. Il risultato è una BOZZA: va
// verificata a mano sulle pagine prima di entrare nel corpus (corpus/*.json).
//
//   npx tsx scripts/progression-corpus/extract.ts "<path>/Lingus - Keyboard.pdf"
//
// Richiede `pdftotext` (poppler, Homebrew).
import { execFileSync } from 'node:child_process';

// Glifi del font jazz → sigla testuale (verificati sulle pagine renderizzate).
const GLYPHS: [RegExp, string][] = [
  [/„ˆˆ/g, 'add'],
  [/¨/g, 'b'],
  [/©/g, '#'],
  [/‹/g, 'm'],
  [/“/g, 'sus'],
  [/\^/g, 'maj'],
  [/%/g, '6/9'],
  [/½/g, 'alt'],
  [/º/g, 'ø'],
];

const CHORD = /^[A-G][b#]?(?:m|maj|sus|add|ø|\+|alt|\d|\(|\)|#|b)*(?:6\/9)?(?:alt)?(?:\([#b]\d+\)?)?(?:\/[A-G][b#]?)?$/;
const SECTION = /^\[([A-Z])\]$|^(Coda|CODA|Breakdown|Intro)$/;

export function decodeToken(raw: string): string | null {
  // Rimuove i residui di notazione attaccati al simbolo (punti di staccato, teste di nota…).
  let t = raw.replace(/^[.\s]+/, '').replace(/[.œùJ™˙r]+$/u, '');
  for (const [re, s] of GLYPHS) t = t.replace(re, s);
  return CHORD.test(t) ? t : null;
}

export interface DraftSection { section: string; chords: string[] }

export function extractDraft(pdf: string): DraftSection[] {
  const text = execFileSync('pdftotext', ['-layout', pdf, '-'], { encoding: 'utf8' });
  const sections: DraftSection[] = [{ section: 'start', chords: [] }];
  for (const line of text.split('\n')) {
    if (/Copyright|ASCAP|SESAC/.test(line)) continue;
    for (const raw of line.trim().split(/\s+/)) {
      const sec = raw.match(SECTION);
      if (sec) { sections.push({ section: sec[1] ?? sec[2], chords: [] }); continue; }
      const chord = decodeToken(raw);
      if (chord) sections[sections.length - 1].chords.push(chord);
    }
  }
  return sections.filter(s => s.chords.length > 0);
}

if (process.argv[2]) {
  for (const s of extractDraft(process.argv[2])) console.log(`[${s.section}] ${s.chords.join(' ')}`);
}
