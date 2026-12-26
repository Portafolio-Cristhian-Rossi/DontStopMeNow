import { describe, expect, it } from 'vitest';
import { togglePicked } from '../src/core/picked.ts';

describe('togglePicked', () => {
  it('agrega al final lo que no estaba', () => {
    expect(togglePicked(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
  });

  it('quita lo que ya estaba, sin cambiar el orden del resto', () => {
    expect(togglePicked(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
    expect(togglePicked(['a'], 'a')).toEqual([]);
  });
});
