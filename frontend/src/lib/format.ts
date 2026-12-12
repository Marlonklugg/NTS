export function fmtPrice(val: number | null | undefined, forceDecimals?: number): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const dec = forceDecimals !== undefined ? forceDecimals : Math.abs(val) >= 1 ? 2 : 4;
  return val.toFixed(dec);
}

export function fmtPct(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const sign = val > 0 ? "+" : "";
  return `${sign}${val.toFixed(decimals)}%`;
}

export function fmtCompact(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  return `${sign}${Math.round(abs).toLocaleString("en-US")}`;
}

export function fmtDollar(val: number | null | undefined, signed = false): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const sign = val < 0 ? "-" : signed && val > 0 ? "+" : "";
  return `${sign}$${Math.abs(val).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function fmtTimeShort(tsMs: number | null | undefined): string {
  if (!tsMs) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(tsMs));
}

export function fmtTimeMs(tsMs: number | null | undefined): string {
  if (!tsMs) return "—";
  const d = new Date(tsMs);
  const et = fmtTimeShort(tsMs);
  const ms = String(d.getMilliseconds()).padStart(3, "0");
  return `${et}.${ms}`;
}

export function fmtTimeHM(tsMs: number | null | undefined): string {
  if (!tsMs) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(tsMs));
}

export function fmtCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}
