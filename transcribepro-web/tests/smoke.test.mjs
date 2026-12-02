import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cn } from '../src/lib/utils.js';

test('cn joins truthy classes', () => {
  assert.equal(cn('a', false, 'b', undefined, 'c'), 'a b c');
});

test('cn handles empty input', () => {
  assert.equal(cn(), '');
});
