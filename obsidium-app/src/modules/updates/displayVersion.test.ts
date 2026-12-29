import { describe, expect, it } from 'vitest';
import { displayVersion } from './displayVersion';

describe('displayVersion', () => {
  it.each([
    ['0.50.0', '0.50'],
    ['0.51.0', '0.51'],
    ['1.0.0', '1.00'],
    ['1.1.0', '1.01'],
    ['0.5.49', '0.49'],
    ['0.5.1', '0.01'],
    ['1.1.0-rc.1', '1.01-rc.1'],
    ['1.1.2', '1.1.2'],
    ['unknown', 'unknown'],
    ['', ''],
  ])('formats %s as %s', (version, expected) => {
    expect(displayVersion(version)).toBe(expected);
  });
});
