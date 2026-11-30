import type { DailyCount } from '@nestjs-template/types';

/** YYYY-MM-DD of `date` in `timeZone`. */
export function dayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** `days` consecutive days ending today, filled with 0 where the query returned nothing. */
export function fillDays(rows: { day: string; count: number }[], days: number, now: Date, timeZone: string): DailyCount[] {
  const counts = new Map(rows.map((row) => [row.day, row.count]));
  const result: DailyCount[] = [];
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = dayKey(new Date(now.getTime() - offset * 86_400_000), timeZone);
    result.push({ date, count: counts.get(date) ?? 0 });
  }
  return result;
}

/** Safe file name part: "Gid kursi!" -> "gid-kursi". */
export function slugifyFileName(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'export';
}
