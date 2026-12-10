import { addDays, installmentDueDate, installmentOptions, isPastGrace, splitInstallments } from './installments.utils';

describe('installments utils', () => {
  it('splits a price into whole so\'m, the first month takes the remainder', () => {
    expect(splitInstallments(1500000, 3)).toEqual([500000, 500000, 500000]);
    expect(splitInstallments(1000000, 3)).toEqual([333334, 333333, 333333]);
    expect(splitInstallments(100.5, 2)).toEqual([50.5, 50]);
    expect(splitInstallments(1000000, 3).reduce((a, b) => a + b, 0)).toBe(1000000);
    expect(splitInstallments(500, 1)).toEqual([500]);
  });

  it('rejects a bad month count', () => {
    expect(() => splitInstallments(100, 0)).toThrow();
    expect(() => splitInstallments(100, 1.5)).toThrow();
  });

  it('builds sorted options, none for a free course', () => {
    expect(installmentOptions(1200000, [6, 3])).toEqual([
      { months: 3, first_amount: 400000, monthly_amount: 400000, total: 1200000 },
      { months: 6, first_amount: 200000, monthly_amount: 200000, total: 1200000 },
    ]);
    expect(installmentOptions(0, [3])).toEqual([]);
  });

  it('puts every month on the same day, moving the 31st to the last day of shorter months', () => {
    const start = new Date('2026-01-31T09:00:00.000Z');
    expect(installmentDueDate(start, 1).toISOString()).toBe('2026-01-31T09:00:00.000Z');
    expect(installmentDueDate(start, 2).toISOString()).toBe('2026-02-28T09:00:00.000Z');
    expect(installmentDueDate(start, 3).toISOString()).toBe('2026-03-31T09:00:00.000Z');
    expect(installmentDueDate(new Date('2026-11-15T00:00:00.000Z'), 3).toISOString()).toBe('2027-01-15T00:00:00.000Z');
  });

  it('checks the grace days', () => {
    const due = new Date('2026-12-01T00:00:00.000Z');
    expect(isPastGrace(due, 3, addDays(due, 2))).toBe(false);
    expect(isPastGrace(due, 3, addDays(due, 4))).toBe(true);
    expect(isPastGrace(due, 0, addDays(due, 0.01))).toBe(true);
  });
});
