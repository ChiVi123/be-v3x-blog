import { describe, expect, it } from 'bun:test';
import { buildPostSearchText, normalizeSearchText } from './search-text';

describe('normalizeSearchText', () => {
  it('removes Vietnamese diacritics and lowercases', () => {
    expect(normalizeSearchText('Hà Nội')).toBe('ha noi');
    expect(normalizeSearchText('im lặng')).toBe('im lang');
    expect(normalizeSearchText('Bút Chì')).toBe('but chi');
  });

  it('maps đ and Đ to d', () => {
    expect(normalizeSearchText('Đường đi')).toBe('duong di');
  });

  it('handles text typed with combining marks (NFD) the same as precomposed (NFC)', () => {
    const nfc = 'Việt'.normalize('NFC');
    const nfd = 'Việt'.normalize('NFD');
    expect(normalizeSearchText(nfc)).toBe('viet');
    expect(normalizeSearchText(nfd)).toBe('viet');
  });

  it('collapses whitespace and trims', () => {
    expect(normalizeSearchText('  sách   hay \n lắm  ')).toBe('sach hay lam');
  });

  it('keeps already-plain text unchanged', () => {
    expect(normalizeSearchText('sach')).toBe('sach');
  });
});

describe('buildPostSearchText', () => {
  it('joins title and content in normalized form', () => {
    expect(buildPostSearchText('Hà Nội', 'Mùa thu đến')).toBe('ha noi mua thu den');
  });
});
