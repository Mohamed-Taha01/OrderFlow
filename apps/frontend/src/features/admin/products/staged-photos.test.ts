import { describe, expect, it } from 'vitest';
import { matchColor, productColorList, rejectPhoto } from './staged-photos';

describe('rejectPhoto', () => {
  it('takes JPEG, PNG, and WebP up to 5 MB', () => {
    expect(rejectPhoto({ type: 'image/png', size: 1000 })).toBeNull();
    expect(rejectPhoto({ type: 'image/gif', size: 1000 })).toBe('wrongType');
    expect(rejectPhoto({ type: 'image/jpeg', size: 5 * 1024 * 1024 + 1 })).toBe(
      'tooLarge',
    );
  });
});

describe('productColorList and matchColor', () => {
  const colors = productColorList([
    { color: 'Black' },
    { color: null },
    { color: 'black' },
    { color: 'White' },
  ]);

  it('lists each color once, as first written', () => {
    expect(colors).toEqual(['Black', 'White']);
  });

  it('finds a color ignoring case, and keeps null for a general photo', () => {
    expect(matchColor(colors, 'BLACK')).toBe('Black');
    expect(matchColor(colors, null)).toBeNull();
    expect(matchColor(colors, 'Red')).toBeUndefined();
  });
});
