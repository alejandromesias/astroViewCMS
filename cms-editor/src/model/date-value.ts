// The date rule of a date field (PHASE-3-DESIGN 5.2; WORKPLAN 3.4a readiness answers). A date keeps the form of the value
// it replaces: date-only stays date-only; a date-time keeps its zone (`Z` stays `Z`, an offset stays an offset) and its
// fraction (milliseconds are kept or omitted as before). A new or empty value takes the schema's form: `format: date-time`
// gives an ISO string with `Z`, anything else gives the date only. Pure.

/** A date value that parses, and the parts the rule keeps. */
interface DateShape {
  readonly day: string;
  /** The time of a date-time (`HH:mm` or `HH:mm:ss`); undefined for a date-only value. */
  readonly time: string | undefined;
  /** The fraction of seconds, with its dot (`.123`); undefined when there is none. */
  readonly fraction: string | undefined;
  /** The zone (`Z`, `+02:00`); undefined when the value has none. */
  readonly zone: string | undefined;
}

const DATE_ONLY = /^(\d{4}-\d{2}-\d{2})$/;
const DATE_TIME =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/;
/** What a date input holds: the date, and a time when the input is a date-time. */
const INPUT = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}(?::\d{2})?))?$/;

/** The parts of a stored value, or undefined when it is not a date this rule reads. */
function shapeOf(value: unknown): DateShape | undefined {
  if (typeof value !== 'string') return undefined;
  const dateTime = DATE_TIME.exec(value);
  if (dateTime !== null) {
    const [, day, time, fraction, zone] = dateTime;
    return {
      day: day ?? '',
      time,
      fraction,
      zone,
    };
  }
  const dateOnly = DATE_ONLY.exec(value);
  return dateOnly === null
    ? undefined
    : {
        day: dateOnly[1] ?? '',
        time: undefined,
        fraction: undefined,
        zone: undefined,
      };
}

/** The input type and the text a date input shows for a value. The form of the value decides the input; an empty value
 *  takes the form the schema asks for (`dateTime`). */
export function dateInputOf(
  value: unknown,
  dateTime: boolean,
): { readonly type: 'date' | 'datetime-local'; readonly input: string } {
  const shape = shapeOf(value);
  if (shape === undefined)
    return { type: dateTime ? 'datetime-local' : 'date', input: '' };
  if (shape.time === undefined) return { type: 'date', input: shape.day };
  return { type: 'datetime-local', input: `${shape.day}T${shape.time}` };
}

/** The value a date input's text stands for, in the form the stored value had. An empty text is null (a cleared date).
 *  Undefined when the text is not a date: the caller keeps the value it had. */
export function dateValueOf(
  input: string,
  current: unknown,
  dateTime: boolean,
): string | null | undefined {
  if (input === '') return null;
  const parts = INPUT.exec(input);
  if (parts === null) return undefined;
  const [, day, time] = parts;
  if (day === undefined) return undefined;
  const shape = shapeOf(current);
  if (shape !== undefined && shape.time === undefined) return day;
  if (shape !== undefined && shape.time !== undefined) {
    // A browser drops zero seconds from a date-time input, so the input may lack them that the value had.
    const seconds = shape.time.length === 8 || shape.fraction !== undefined;
    const at = withSeconds(time ?? shape.time, seconds);
    return `${day}T${at}${shape.fraction ?? ''}${shape.zone ?? ''}`;
  }
  if (!dateTime) return day;
  return instantOf(day, time ?? '00:00');
}

/** `HH:mm` with `:00` added when the value needs seconds (it had them, or a fraction is written after them). */
function withSeconds(time: string, needed: boolean): string {
  return needed && time.length === 5 ? `${time}:00` : time;
}

/** The ISO string of a local date and time, with `Z`. Undefined when the local time does not exist. */
function instantOf(day: string, time: string): string | undefined {
  const instant = new Date(`${day}T${time}`);
  return Number.isNaN(instant.getTime()) ? undefined : instant.toISOString();
}
