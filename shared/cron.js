// Five-field cron in local time: minute hour day-of-month month day-of-week.
const FIELDS = [['minute', 0, 59], ['hour', 0, 23], ['day', 1, 31], ['month', 1, 12], ['weekday', 0, 7]];

export function parseCron(expr) {
  const parts = String(expr).trim().split(/\s+/);
  if (parts.length !== 5) throw new Error('A schedule has five fields: minute, hour, day, month, weekday.');
  const sets = parts.map((part, i) => {
    const [name, min, max] = FIELDS[i];
    const out = new Set();
    for (const piece of part.split(',')) {
      const m = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(piece);
      const from = m?.[1] ? +m[1] : min;
      const to = m?.[2] ? +m[2] : m?.[1] && !m[3] ? from : max;
      const step = m?.[3] ? +m[3] : 1;
      if (!m || from < min || to > max || from > to || !step) throw new Error(`“${piece}” is not a valid ${name}.`);
      for (let v = from; v <= to; v += step) out.add(name === 'weekday' ? v % 7 : v);
    }
    return out;
  });
  // As in standard cron, day and weekday are alternatives when both are restricted.
  return { sets, eitherDay: parts[2] !== '*' && parts[4] !== '*' };
}

/** The next matching time after `from` (ms), or null if there is none within four years. */
export function nextTime(expr, from = Date.now()) {
  const { sets: [minute, hour, day, month, weekday], eitherDay } = parseCron(expr);
  const t = new Date(from);
  t.setSeconds(0, 0);
  t.setMinutes(t.getMinutes() + 1);
  const end = from + 4 * 366 * 864e5;
  while (t.getTime() < end) {
    const d = day.has(t.getDate()), w = weekday.has(t.getDay());
    if (!month.has(t.getMonth() + 1) || !(eitherDay ? d || w : d && w)) { t.setDate(t.getDate() + 1); t.setHours(0, 0, 0, 0); }
    else if (!hour.has(t.getHours())) t.setHours(t.getHours() + 1, 0, 0, 0);
    else if (!minute.has(t.getMinutes())) t.setMinutes(t.getMinutes() + 1);
    else return t.getTime();
  }
  return null;
}
