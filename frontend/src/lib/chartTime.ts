// lightweight-charts v4 displays UTC timestamps directly; shift UTC epoch seconds
// by the America/New_York offset for each timestamp so the axis reflects ET.
const etFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

export function toEtChartTime(epochSec: number): number {
  const parts = etFormatter.formatToParts(new Date(epochSec * 1000));
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== "literal") {
      map[p.type] = Number(p.value);
    }
  }
  const h = map.hour === 24 ? 0 : map.hour;
  return Math.floor(Date.UTC(map.year, map.month - 1, map.day, h, map.minute, map.second) / 1000);
}
