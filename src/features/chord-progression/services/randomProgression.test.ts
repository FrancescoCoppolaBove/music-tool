import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spellDegree, spellInKey } from '@shared/utils/musicTheory';
import { generateRandomProgression, matchingSongs, RANDOM_LENGTHS } from './randomProgression';

const CLOSES_TO_I = { major: ['V', 'VII', 'IV', 'II'], minor: ['V', 'IV', 'bVII'] };

for (const mode of ['major', 'minor'] as const) {
  test(`${mode}: requested length, starts on I, loops back to I`, () => {
    for (const length of RANDOM_LENGTHS) {
      for (let seed = 1; seed <= 200; seed++) {
        const p = generateRandomProgression({ key: 'C', mode, length, spice: 0, seed });
        assert.ok(p);
        const degrees = p.baseChords.map(c => c.degree);
        assert.equal(degrees.length, length);
        assert.equal(degrees[0], 'I');
        assert.ok(CLOSES_TO_I[mode].includes(degrees[length - 1]), `${degrees.join(' ')} must lead back to I`);
        for (let i = 1; i < length; i++) assert.notEqual(degrees[i], degrees[i - 1], 'no repeated chord');
      }
    }
  });
}

test('same seed is deterministic, spice 0 leaves the skeleton untouched', () => {
  const a = generateRandomProgression({ key: 'Eb', mode: 'minor', length: 6, spice: 0, seed: 42 });
  const b = generateRandomProgression({ key: 'Eb', mode: 'minor', length: 6, spice: 0, seed: 42 });
  assert.deepEqual(a?.chords.map(c => c.symbol), b?.chords.map(c => c.symbol));
  assert.deepEqual(a?.chords, a?.baseChords);
  assert.equal(a?.baseChords[0].symbol, 'Ebm7');
});

test('resolves diatonic qualities in the key', () => {
  const symbols = new Set<string>();
  for (let seed = 1; seed <= 300; seed++) {
    generateRandomProgression({ key: 'C', mode: 'major', length: 8, spice: 0, seed })?.baseChords.forEach(c => symbols.add(c.symbol));
  }
  assert.deepEqual([...symbols].sort(), ['Am7', 'Bm7b5', 'Cmaj7', 'Dm7', 'Em7', 'Fmaj7', 'G7']);
});

test('invalid key returns null', () => {
  assert.equal(generateRandomProgression({ key: 'H', mode: 'major', length: 4, spice: 1, seed: 1 }), null);
});

test('color never changes the number of chords', () => {
  for (const mode of ['major', 'minor'] as const) {
    for (let seed = 1; seed <= 300; seed++) {
      const p = generateRandomProgression({ key: 'F', mode, length: 5, spice: 3, seed });
      assert.equal(p?.chords.length, 5);
    }
  }
});

for (const style of ['jazz', 'fusion'] as const) {
  for (const mode of ['major', 'minor'] as const) {
    test(`${style} ${mode}: requested length, starts on a tonic chord, slash bass plays first`, () => {
      for (let seed = 1; seed <= 150; seed++) {
        const p = generateRandomProgression({ key: 'E', mode, length: 6, spice: 3, seed, style });
        assert.ok(p);
        assert.equal(p.chords.length, 6);
        assert.match(p.chords[0].degree, /^I(?![IV])/);
        assert.deepEqual(p.chords, p.baseChords, 'corpus styles are not recoloured');
        for (const c of p.chords) {
          const bass = c.symbol.match(/\/([A-G][b#]?)$/)?.[1];
          if (bass && !c.symbol.endsWith('6/9')) assert.equal(c.notes[0], bass, c.symbol);
        }
      }
    });
  }
}

test('corpus spelling follows the key and the degree', () => {
  const symbols = new Set<string>();
  for (let seed = 1; seed <= 200; seed++) {
    generateRandomProgression({ key: 'E', mode: 'major', length: 8, spice: 0, seed, style: 'jazz' })?.chords.forEach(c => symbols.add(c.root));
  }
  assert.ok(symbols.has('C#') && !symbols.has('Db'), [...symbols].join(' '));
});

test('matchingSongs finds the corpus songs that share a degree sequence', () => {
  assert.ok(matchingSongs('jazz', ['IIm', 'V7', 'IΔ']).length > 0);
  assert.ok(matchingSongs('fusion', ['Isus', 'bVIIsus/bVI', 'bVII']).includes('Lingus'));
});

test('degrees are spelled with the letter of the key', () => {
  assert.equal(spellDegree('E', 'III'), 'G#');
  assert.equal(spellDegree('Eb', 'bVI'), 'Cb');
  assert.equal(spellDegree('C', 'bVI'), 'Ab');
  assert.equal(spellDegree('C#', 'VII'), 'B#');
  assert.equal(spellDegree('Gb', 'bIII'), 'A'); // Bbb → enarmonico semplice
  assert.equal(spellInKey('E', 6), 'F#'); // V/V in E
  assert.equal(spellInKey('C', 6), 'F#'); // #IV
  assert.equal(spellInKey('E', 0), 'C'); // bVI in E
  // In Eb minore nessuna fondamentale va in diesis o diventa B (il bVI è Cb).
  for (let seed = 1; seed <= 100; seed++) {
    const p = generateRandomProgression({ key: 'Eb', mode: 'minor', length: 8, spice: 2, seed });
    assert.ok(p?.chords.every(c => !c.root.includes('#') && c.root !== 'B'), p?.chords.map(c => c.symbol).join(' '));
  }
});
