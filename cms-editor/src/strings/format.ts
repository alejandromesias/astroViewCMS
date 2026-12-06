// Numbers and times for the texts, through Intl (PHASE-3-DESIGN 5.1). Pure: the locale and the time zone are arguments.

/** A number in the locale's form: `1234` is `1,234` in English. */
export function numberOf(value: number, locale = 'en'): string {
  return new Intl.NumberFormat(locale).format(value);
}

/** The time of an ISO date in the locale's form. A text that is not a date is returned as it is. */
export function timeOf(iso: string, timeZone?: string, locale = 'en'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    ...(timeZone === undefined ? {} : { timeZone }),
  }).format(date);
}
