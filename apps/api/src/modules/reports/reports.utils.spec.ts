import { dayKey, fillDays, slugifyFileName } from './reports.utils';

describe('reports utils', () => {
  it('builds day keys in the given time zone', () => {
    expect(dayKey(new Date('2026-01-01T20:00:00.000Z'), 'Asia/Tashkent')).toBe('2026-01-02');
    expect(dayKey(new Date('2026-01-01T20:00:00.000Z'), 'UTC')).toBe('2026-01-01');
  });

  it('fills missing days with zero, oldest first', () => {
    const now = new Date('2026-01-10T06:00:00.000Z');
    expect(fillDays([{ day: '2026-01-09', count: 3 }], 3, now, 'UTC')).toEqual([
      { date: '2026-01-08', count: 0 },
      { date: '2026-01-09', count: 3 },
      { date: '2026-01-10', count: 0 },
    ]);
  });

  it('slugifies file names', () => {
    expect(slugifyFileName('Gid kursi! 2026')).toBe('gid-kursi-2026');
    expect(slugifyFileName('Ўзбек')).toBe('export');
  });
});
