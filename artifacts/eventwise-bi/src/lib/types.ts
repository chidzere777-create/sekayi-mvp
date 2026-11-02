export type Granularity = "week" | "month";
export type Aggregation = "sum" | "average";

export type DataRow = Record<string, unknown>;

export type SeriesPoint = {
  date: string;
  value: number;
  label: string;
};

export type ForecastPoint = {
  date: string;
  label: string;
  forecast: number;
  lower: number;
  upper: number;
};

export type HistoricalEvent = {
  id: string;
  date: string;
  title: string;
  category?: string;
  notes?: string;
};

export type EventImpact = {
  event: HistoricalEvent;
  beforeAverage: number;
  afterAverage: number;
  change: number;
  changePercent: number | null;
  beforeCount: number;
  afterCount: number;
};

export type ForecastResult = {
  points: ForecastPoint[];
  confidence: "low" | "moderate" | "higher";
  mape: number | null;
  trendPerPeriod: number;
};
