/**
 * Toolbar badge text. Chrome shows roughly four characters, so the format
 * shortens as the day grows: "45m" → "2:05" → "11h".
 */

export function badgeText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return '';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 10) return `${hours}h`;
  return `${hours}:${String(minutes % 60).padStart(2, '0')}`;
}
