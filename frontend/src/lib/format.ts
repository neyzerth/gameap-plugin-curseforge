// Display formatting helpers, matching the panel's conventions.

export function formatNumber(num: number | undefined | null): string {
  if (!num) {
    return "0";
  }
  if (num >= 1_000_000) {
    return (num / 1_000_000).toFixed(1) + "M";
  }
  if (num >= 1_000) {
    return (num / 1_000).toFixed(1) + "K";
  }
  return num.toString();
}

export function formatBytes(bytes: number | undefined | null): string {
  if (!bytes) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 && unit > 0 ? 1 : 0)} ${units[unit]}`;
}

// Locale date (no time), from an ISO string or unix-seconds number.
export function formatDate(input: string | number | undefined | null): string {
  if (!input) {
    return "";
  }
  const ms = typeof input === "number" ? input * 1000 : Date.parse(input);
  if (isNaN(ms)) {
    return "";
  }
  return new Date(ms).toLocaleDateString();
}

const REL = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const DIVISIONS: Array<{ amount: number; unit: Intl.RelativeTimeFormatUnit }> = [
  { amount: 60, unit: "seconds" },
  { amount: 60, unit: "minutes" },
  { amount: 24, unit: "hours" },
  { amount: 7, unit: "days" },
  { amount: 4.34524, unit: "weeks" },
  { amount: 12, unit: "months" },
  { amount: Number.POSITIVE_INFINITY, unit: "years" },
];

// Relative time from an ISO string or a unix-seconds number.
export function timeAgo(input: string | number | undefined | null): string {
  if (!input) {
    return "";
  }
  const ms = typeof input === "number" ? input * 1000 : Date.parse(input);
  if (isNaN(ms)) {
    return "";
  }
  let duration = (ms - Date.now()) / 1000;
  for (const division of DIVISIONS) {
    if (Math.abs(duration) < division.amount) {
      return REL.format(Math.round(duration), division.unit);
    }
    duration /= division.amount;
  }
  return "";
}
