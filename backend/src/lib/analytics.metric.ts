/** Date-only report boundaries are inclusive SAST calendar days. */
export function parseSastDateRange(fromValue: string, toValue: string) {
  const validDate = (value: string) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  if (!validDate(fromValue) || !validDate(toValue)) return null;
  const from = new Date(`${fromValue}T00:00:00+02:00`);
  const endOfTo = new Date(`${toValue}T00:00:00+02:00`);
  if (endOfTo < from || endOfTo.getTime() - from.getTime() >= 366 * 86_400_000) return null;
  return { from, to: new Date(endOfTo.getTime() + 86_400_000), fromValue, toValue };
}

export function sumCompletedSavedPrices(rows: Array<{ status: string; priceAtBooking: { toString(): string } | null }>) {
  return rows.reduce((sum, row) => row.status === "COMPLETED" && row.priceAtBooking !== null
    ? sum + Number(row.priceAtBooking.toString()) : sum, 0);
}

export function countCancellationsByActor(rows: Array<{ cancelledBy: string | null }>) {
  const counts = { customer: 0, staff: 0, owner: 0, provider: 0, system: 0, unknown: 0 };
  for (const { cancelledBy } of rows) {
    if (cancelledBy === "CUSTOMER") counts.customer += 1;
    else if (cancelledBy === "STAFF") counts.staff += 1;
    else if (cancelledBy === "OWNER") counts.owner += 1;
    else if (cancelledBy === "PROVIDER") counts.provider += 1;
    else if (cancelledBy === "SYSTEM") counts.system += 1;
    else counts.unknown += 1;
  }
  return counts;
}

export function calculatePercentChange(current: number, previous: number) {
  return previous === 0 ? null : Math.round(((current - previous) / previous) * 100);
}

export function calculateNoShowRate(completed: number, noShows: number) {
  const denominator = completed + noShows;
  return denominator ? Math.round((noShows / denominator) * 1000) / 10 : null;
}

export function calculateCancellationRate(cancellations: number, totalAppointments: number) {
  return totalAppointments ? Math.round((cancellations / totalAppointments) * 1000) / 10 : null;
}

export function savedAppointmentMinutes(row: { scheduledStart: Date; scheduledEnd: Date | null }, range?: { from: Date; to: Date }) {
  if (!row.scheduledEnd) return 0;
  const start = range ? Math.max(+row.scheduledStart, +range.from) : +row.scheduledStart;
  const end = range ? Math.min(+row.scheduledEnd, +range.to) : +row.scheduledEnd;
  return Math.max(0, (end - start) / 60_000);
}
