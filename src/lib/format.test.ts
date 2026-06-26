import { formatFte, formatMoney, formatPct } from './format';

describe('format', () => {
  it('formats whole euros with a € symbol and no decimals', () => {
    const out = formatMoney(500000);
    expect(out).toContain('€');
    expect(out).toContain('500,000');
    expect(out).not.toContain('.00');
  });

  it('rounds money to whole euros', () => {
    expect(formatMoney(500000.6)).toBe(formatMoney(500001));
  });

  it('formats FTE to 2 decimals', () => {
    expect(formatFte(2.5)).toBe('2.50');
    expect(formatFte(1)).toBe('1.00');
  });

  it('formats percent as integer', () => {
    expect(formatPct(50)).toBe('50%');
    expect(formatPct(49.6)).toBe('50%');
  });
});
