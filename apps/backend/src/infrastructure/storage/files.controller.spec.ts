import { isServedKey } from './files.controller';

const STORE = '00000000-0000-4000-8000-000000000001';
const FILE = '00000000-0000-4000-8000-0000000000aa';

describe('isServedKey', () => {
  it('serves product photos and the store logo', () => {
    expect(isServedKey(`stores/${STORE}/photos/${FILE}.jpg`)).toBe(true);
    expect(isServedKey(`stores/${STORE}/logo/${FILE}.png`)).toBe(true);
    expect(isServedKey(`stores/${STORE}/logo/${FILE}.webp`)).toBe(true);
  });

  it('refuses any other key', () => {
    expect(isServedKey(`stores/${STORE}/logo/${FILE}.gif`)).toBe(false);
    expect(isServedKey(`stores/${STORE}/other/${FILE}.png`)).toBe(false);
    expect(isServedKey(`stores/${STORE}/logo/../photos/${FILE}.png`)).toBe(false);
    expect(isServedKey(`stores/not-a-uuid/logo/${FILE}.png`)).toBe(false);
  });
});
