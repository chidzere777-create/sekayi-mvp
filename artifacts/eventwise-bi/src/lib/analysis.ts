import { format } from "date-fns";
import type {
  Aggregation,
  EventImpact,
  ForecastResult,
  Granularity,
  HistoricalEvent,
  SeriesPoint,
} from "./types";

export function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/[$,\s]/g, "").replace(/%$/, "");
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function toDate(value: unknown): Date | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  if (typeof value === "number" && value > 20000 && value < 100000) {
    const date = new Date(Date.UTC(1899, 11, 30) + value * 86400000);
    return Number.isFinite(date.getTime()) ? date : null;
  }
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.trim();
  const isoDate = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (isoDate) {
    const date = new Date(
      Number(isoDate[1]),
      Number(isoDate[2]) - 1,
      Number(isoDate[3]),
    );
    return Number.isFinite(date.getTime()) ? date : null;
  }
  const parsed = new Date(text);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function periodStart(date: Date, granularity: Granularity): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  if (granularity === "month") return new Date(result.getFullYear(), result.getMonth(), 1);
  const daysFromMonday = (result.getDay() + 6) % 7;
  result.setDate(result.getDate() - daysFromMonday);
  return result;
}

export function aggregateRows(
  rows: Record<string, unknown>[],
  dateColumn: string,
  metricColumn: string,
  granularity: Granularity,
  aggregation: Aggregation,
): SeriesPoint[] {
  const buckets = new Map<string, number[]>();

  for (const row of rows) {
    const date = toDate(row[dateColumn]);
    const value = toNumber(row[metricColumn]);
    if (!date || value === null) continue;
    const start = periodStart(date, granularity);
    const key = format(start, "yyyy-MM-dd");
    const values = buckets.get(key) ?? [];
    values.push(value);
    buckets.set(key, values);
  }

  return [...buckets.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, values]) => ({
      date,
      value:
        aggregation === "sum"
          ? values.reduce((total, value) => total + value, 0)
          : values.reduce((total, value) => total + value, 0) / values.length,
      label: format(new Date(`${date}T12:00:00`), granularity === "month" ? "MMM yy" : "MMM d"),
    }));
}

export function mapEvents(
  rows: Record<string, unknown>[],
  dateColumn: string,
  titleColumn: string,
  categoryColumn?: string,
  notesColumn?: string,
): HistoricalEvent[] {
  return rows.flatMap((row, index) => {
    const date = toDate(row[dateColumn]);
    const title = String(row[titleColumn] ?? "").trim();
    if (!date || !title) return [];
    const category = categoryColumn ? String(row[categoryColumn] ?? "").trim() : "";
    const notes = notesColumn ? String(row[notesColumn] ?? "").trim() : "";
    return [{
      id: `${date.toISOString()}-${index}`,
      date: format(date, "yyyy-MM-dd"),
      title,
      ...(category ? { category } : {}),
      ...(notes ? { notes } : {}),
    }];
  }).sort((left, right) => left.date.localeCompare(right.date));
}

function addPeriods(date: Date, count: number, granularity: Granularity): Date {
  const next = new Date(date);
  if (granularity === "month") next.setMonth(next.getMonth() + count);
  else next.setDate(next.getDate() + count * 7);
  return next;
}

export function forecastSeries(
  series: SeriesPoint[],
  horizon: number,
  granularity: Granularity,
): ForecastResult {
  if (series.length < 2) {
    return { points: [], confidence: "low", mape: null, trendPerPeriod: 0 };
  }

  const values = series.map((point) => point.value);
  const initialTrend = (values.at(-1)! - values[0]!) / Math.max(values.length - 1, 1);
  let level = values[0]!;
  let trend = initialTrend;
  const alpha = 0.45;
  const beta = 0.25;
  const errors: number[] = [];

  for (let index = 1; index < values.length; index += 1) {
    const actual = values[index]!;
    const predicted = level + trend;
    errors.push(actual - predicted);
    const previousLevel = level;
    level = alpha * actual + (1 - alpha) * (level + trend);
    trend = beta * (level - previousLevel) + (1 - beta) * trend;
  }

  const absolutePercentErrors = values.slice(1).flatMap((actual, index) => {
    if (Math.abs(actual) < 0.000001) return [];
    return [Math.abs(errors[index]! / actual) * 100];
  });
  const mape = absolutePercentErrors.length
    ? absolutePercentErrors.reduce((total, value) => total + value, 0) /
      absolutePercentErrors.length
    : null;
  const errorScale = errors.length
    ? Math.sqrt(errors.reduce((total, error) => total + error * error, 0) / errors.length)
    : 0;
  const confidence: ForecastResult["confidence"] =
    values.length >= 18 && (mape === null || mape <= 25)
      ? "higher"
      : values.length >= 8
        ? "moderate"
        : "low";
  const lastDate = toDate(series.at(-1)?.date) ?? new Date();

  const points = Array.from({ length: Math.max(1, Math.min(horizon, 24)) }, (_, index) => {
    const step = index + 1;
    const futureDate = addPeriods(lastDate, step, granularity);
    const forecast = level + step * trend;
    const band = errorScale * 1.28 * Math.sqrt(step);
    return {
      date: format(futureDate, "yyyy-MM-dd"),
      label: format(futureDate, granularity === "month" ? "MMM yy" : "MMM d"),
      forecast,
      lower: forecast - band,
      upper: forecast + band,
    };
  });

  return { points, confidence, mape, trendPerPeriod: trend };
}

export function compareEventWindows(
  series: SeriesPoint[],
  events: HistoricalEvent[],
  windowPeriods = 3,
): EventImpact[] {
  if (!series.length) return [];
  return events.flatMap((event) => {
    const eventTime = toDate(event.date)?.getTime();
    if (eventTime === undefined) return [];
    let nearest = 0;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < series.length; index += 1) {
      const pointTime = toDate(series[index]?.date)?.getTime();
      if (pointTime === undefined) continue;
      const distance = Math.abs(pointTime - eventTime);
      if (distance < nearestDistance) {
        nearest = index;
        nearestDistance = distance;
      }
    }
    const before = series
      .slice(Math.max(0, nearest - windowPeriods), nearest)
      .map((point) => point.value);
    const after = series
      .slice(nearest + 1, nearest + 1 + windowPeriods)
      .map((point) => point.value);
    if (!before.length || !after.length) return [];
    const beforeAverage = before.reduce((total, value) => total + value, 0) / before.length;
    const afterAverage = after.reduce((total, value) => total + value, 0) / after.length;
    return [{
      event,
      beforeAverage,
      afterAverage,
      change: afterAverage - beforeAverage,
      changePercent:
        Math.abs(beforeAverage) < 0.000001
          ? null
          : ((afterAverage - beforeAverage) / Math.abs(beforeAverage)) * 100,
      beforeCount: before.length,
      afterCount: after.length,
    }];
  });
}
