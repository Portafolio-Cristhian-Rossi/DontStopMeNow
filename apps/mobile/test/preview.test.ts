import { describe, expect, it } from 'vitest';
import { PREVIEW_MS, previewStartMs } from '../src/core/preview.ts';

describe('vista previa', () => {
  it('en canciones largas arranca pasada la intro; en las cortas, desde el principio', () => {
    expect(previewStartMs(240_000)).toBe(30_000);
    expect(previewStartMs(90_000)).toBe(0);
    expect(previewStartMs(0)).toBe(0);
    expect(PREVIEW_MS).toBe(30_000);
  });
});
