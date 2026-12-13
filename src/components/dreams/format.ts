export function words(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ");
}

export function stamp(date: Date, timeZone = "UTC") {
  return new Intl.DateTimeFormat("en-US", {
    timeZone, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(date);
}

export function dollars(micros: number) {
  return (micros / 1_000_000).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 6 });
}

export function pageNumber(value?: string) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n < 100000 ? n : 1;
}
