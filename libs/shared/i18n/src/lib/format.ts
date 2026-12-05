/** Alle Zeiten zeigt Missal in der Zeitzone der Schulen an. */
export const TIME_ZONE = 'Europe/Berlin';

export type DateStyle = 'date' | 'dateTime' | 'time';

const parts = new Intl.DateTimeFormat('de-DE', {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * Formatiert ein Datum einheitlich als `TT.MM.JJJJ` bzw. `TT.MM.JJJJ, HH:mm`
 * (24 Stunden, Europe/Berlin) – in beiden Sprachen gleich, unabhängig von der
 * Zeitzone des Geräts oder Servers.
 */
export function formatDate(
  value: Date | string | number,
  style: DateStyle = 'date',
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const p = Object.fromEntries(
    parts.formatToParts(date).map((x) => [x.type, x.value]),
  );
  const day = `${p['day']}.${p['month']}.${p['year']}`;
  const time = `${p['hour']}:${p['minute']}`;
  if (style === 'date') return day;
  if (style === 'time') return time;
  return `${day}, ${time}`;
}
