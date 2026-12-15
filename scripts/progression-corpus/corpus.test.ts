import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { decodeToken } from './extract';
import { analyze, degreeLabel, parseSymbol, type Corpus } from './analyze';

test('decodes the Finale jazz-font glyphs found in the Snarky Puppy parts', () => {
  assert.equal(decodeToken('E7“'), 'E7sus');
  assert.equal(decodeToken('C^7.'), 'Cmaj7');
  assert.equal(decodeToken('D%.'), 'D6/9');
  assert.equal(decodeToken('A7„ˆˆ4'), 'A7add4');
  assert.equal(decodeToken('D¨7½.'), 'Db7alt');
  assert.equal(decodeToken('D¨^7(#11)'), 'Dbmaj7(#11)');
  assert.equal(decodeToken('A^9/C©'), 'Amaj9/C#');
  assert.equal(decodeToken('E‹6'), 'Em6');
  assert.equal(decodeToken('Copyright'), null);
  assert.equal(decodeToken('Drums/Perc'), null);
});

test('degree labels are relative to the section center', () => {
  assert.equal(degreeLabel('Dsus/C', 'E'), 'bVIIsus/bVI');
  assert.equal(degreeLabel('Fmaj7(#11)', 'E'), 'bIIΔ');
  assert.equal(degreeLabel('Cm/Eb', 'C'), 'Im/bIII');
  assert.equal(degreeLabel('D6/9', 'E'), 'bVII');
  assert.equal(degreeLabel('G13(#9)', 'C'), 'V7');
  assert.deepEqual(parseSymbol('D6/9'), { root: 'D', quality: '6/9', bass: undefined });
});

test('every corpus file parses and every symbol resolves', () => {
  const dir = new URL('./corpus/', import.meta.url);
  for (const file of readdirSync(dir).filter(f => f.endsWith('.json'))) {
    const corpus = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as Corpus;
    for (const song of corpus.songs) {
      for (const sec of song.sections) {
        assert.ok(sec.chords.length > 0, `${song.title} ${sec.label} is empty`);
        for (const ch of sec.chords) assert.doesNotThrow(() => degreeLabel(ch, sec.center), `${song.title}: ${ch}`);
      }
    }
    assert.ok(analyze(corpus).bigrams.size > 0);
  }
});

test('generated corpus tables are up to date and use known chord formulas', async () => {
  const { buildTables, loadCorpora, renderModule, GENERATED_PATH, formulaFor } = await import('./build-tables');
  const { CHORD_FORMULAS } = await import('../../src/shared/utils/musicTheory');
  const tables = buildTables(loadCorpora());
  assert.equal(readFileSync(GENERATED_PATH, 'utf8'), renderModule(tables), 'run `npm run corpus:build`');
  for (const style of Object.values(tables.tables)) {
    for (const table of Object.values(style)) {
      for (const qualities of Object.values(table.qualities)) {
        for (const [written, formula] of qualities) assert.ok(CHORD_FORMULAS[formula], `${written} → ${formula}`);
      }
    }
  }
  assert.equal(formulaFor('maj7(#11)'), 'maj7#11');
  assert.equal(formulaFor('13sus'), '7sus4');
  assert.equal(formulaFor('m7(add4)'), 'm11');
  assert.equal(formulaFor('7#5(#9)'), '7#5#9');
  assert.equal(formulaFor('2sus4'), 'sus4');
});
