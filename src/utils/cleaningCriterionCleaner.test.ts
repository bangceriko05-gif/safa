import { describe, expect, test } from 'bun:test';
import { cleaningCriterionCleaner } from './cleaningPoints';

describe('Cleaning criterion attribution', () => {
  test('a criterion checked by abi belongs to abi', () => {
    expect(cleaningCriterionCleaner(true, 'abi')).toBe('abi');
  });
  test('an unchecked criterion has no cleaner', () => {
    expect(cleaningCriterionCleaner(false, 'abi')).toBeNull();
  });
  test('missing identity never invents a cleaner', () => {
    expect(cleaningCriterionCleaner(true, undefined)).toBeNull();
  });
});