import { format, subMonths } from "date-fns";
import type { HistoricalEvent, SeriesPoint } from "./types";

export function createDemoDataset(): {
  series: SeriesPoint[];
  events: HistoricalEvent[];
} {
  const today = new Date();
  const series = Array.from({ length: 24 }, (_, index) => {
    const date = subMonths(today, 23 - index);
    const seasonal = Math.sin((date.getMonth() / 12) * Math.PI * 2 - 1.2) * 1400;
    const eventDip = index === 8 ? -1900 : index === 17 ? 1250 : 0;
    const value = Math.round(11800 + index * 260 + seasonal + eventDip);
    return {
      date: format(date, "yyyy-MM-01"),
      value,
      label: format(date, "MMM yy"),
    };
  });

  const events: HistoricalEvent[] = [
    {
      id: "demo-market-expansion",
      date: series[5]!.date,
      title: "Expanded into a new region",
      category: "Operations",
    },
    {
      id: "demo-supply-delay",
      date: series[8]!.date,
      title: "Supplier delivery delays",
      category: "Supply",
    },
    {
      id: "demo-campaign",
      date: series[13]!.date,
      title: "Seasonal campaign launch",
      category: "Marketing",
    },
    {
      id: "demo-product-launch",
      date: series[17]!.date,
      title: "New product line launched",
      category: "Product",
    },
  ];

  return { series, events };
}
