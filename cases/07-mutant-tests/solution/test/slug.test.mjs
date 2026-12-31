import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from '../src/slug.mjs';

test('lowercases and folds accents', () => {
  assert.equal(slugify('Café Crème'), 'cafe-creme');
  assert.equal(slugify('ÜBER'), 'uber');
});

test('collapses separators and trims dashes', () => {
  assert.equal(slugify('  Hello,   World!  '), 'hello-world');
  assert.equal(slugify('--a__b--'), 'a-b');
  assert.equal(slugify('a.b/c'), 'a-b-c');
});

test('keeps digits and drops empty results', () => {
  assert.equal(slugify('Item 42'), 'item-42');
  assert.equal(slugify('!!!'), '');
  assert.equal(slugify(''), '');
});
