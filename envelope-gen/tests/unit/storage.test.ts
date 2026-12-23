import { describe, expect, it, vi } from 'vitest';
import { lsGet, lsSet } from '../../src/lib/storage';

describe('storage', () => {
  it('keeps working when localStorage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    });
    expect(lsGet('x')).toBeNull();
    expect(() => lsSet('x', '1')).not.toThrow();
    vi.unstubAllGlobals();
  });
});
