import { useMemo, useRef, useState } from 'react';
import { Link, Route, Router as WouterRouter, Switch, useLocation } from 'wouter';
import { Area, AreaChart, CartesianGrid, ComposedChart, Line, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, BarChart3, CalendarDays, Check, ChevronDown, CircleHelp, Database, FileSpreadsheet, Info, Layers3, LineChart, Moon, Plus, RefreshCw, ShieldCheck, Sun, Trash2, Upload, X } from 'lucide-react';
import { importTable, isDateColumn, isNumericColumn, type ImportedTable } from '@/lib/importFile';
import { aggregateRows, compareEventWindows, forecastSeries, mapEvents, toDate, toNumber } from '@/lib/analysis';
import { createDemoDataset } from '@/lib/demo';
import type { Aggregation, EventImpact, ForecastResult, Granularity, HistoricalEvent, SeriesPoint } from '@/lib/types';
import { ErrorBoundary } from '@/components/error-boundary';
import NotFound from '@/pages/not-found';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ReactNode } from 'react';

const queryClient = new QueryClient();
const CHART_COLORS = { actual: '#236c60', forecast: '#d68145', event: '#b45b43' };
const formatMetric = (value: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value);
const compact = (value: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);

type SourceMode = 'demo' | 'upload' | 'empty';

function AppHome() {
  const demo = useMemo(() => createDemoDataset(), []);
  const [sourceMode, setSourceMode] = useState<SourceMode>('demo');
  const [businessTable, setBusinessTable] = useState<ImportedTable | null>(null);
  const [eventsTable, setEventsTable] = useState<ImportedTable | null>(null);
  const [eventsCleared, setEventsCleared] = useState(false);
  const [dateColumn, setDateColumn] = useState('');
  const [metricColumn, setMetricColumn] = useState('');
  const [eventDateColumn, setEventDateColumn] = useState('');
  const [eventTitleColumn, setEventTitleColumn] = useState('');
  const [eventCategoryColumn, setEventCategoryColumn] = useState('');
  const [eventNotesColumn, setEventNotesColumn] = useState('');
  const [granularity, setGranularity] = useState<Granularity>('month');
  const [aggregation, setAggregation] = useState<Aggregation>('sum');
  const [horizon, setHorizon] = useState(6);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'business' | 'events' | null>(null);
  const [dark, setDark] = useState(false);
  const businessInput = useRef<HTMLInputElement>(null);
  const eventsInput = useRef<HTMLInputElement>(null);

  const series: SeriesPoint[] = useMemo(() => {
    if (sourceMode === 'demo') return demo.series;
    if (!businessTable || !dateColumn || !metricColumn) return [];
    return aggregateRows(businessTable.rows, dateColumn, metricColumn, granularity, aggregation);
  }, [sourceMode, demo, businessTable, dateColumn, metricColumn, granularity, aggregation]);

  const events: HistoricalEvent[] = useMemo(() => {
    if (eventsTable && eventDateColumn && eventTitleColumn) {
      return mapEvents(eventsTable.rows, eventDateColumn, eventTitleColumn, eventCategoryColumn || undefined, eventNotesColumn || undefined);
    }
    return sourceMode === 'demo' && !eventsTable && !eventsCleared ? demo.events : [];
  }, [eventsTable, eventDateColumn, eventTitleColumn, eventCategoryColumn, eventNotesColumn, sourceMode, demo, eventsCleared]);
  const forecast: ForecastResult = useMemo(() => forecastSeries(series, horizon, granularity), [series, horizon, granularity]);
  const impacts: EventImpact[] = useMemo(() => compareEventWindows(series, events), [series, events]);
  const current = series.at(-1);
  const previous = series.at(-2);
  const change = current && previous ? current.value - previous.value : null;
  const changePct = change !== null && previous?.value ? (change / Math.abs(previous.value)) * 100 : null;
  const validCount = businessTable && dateColumn && metricColumn
    ? businessTable.rows.filter(row => toDate(row[dateColumn]) !== null && toNumber(row[metricColumn]) !== null).length
    : series.length;
  const coveragePct = businessTable?.rows.length ? Math.round(validCount / businessTable.rows.length * 100) : 100;
  const chartRows = useMemo(() => [
    ...series.map(point => ({ ...point, actual: point.value, forecast: null as number | null, floor: null as number | null, band: null as number | null })),
    ...forecast.points.map(point => ({ ...point, value: point.forecast, actual: null as number | null, forecast: point.forecast, floor: point.lower, band: point.upper - point.lower })),
  ], [series, forecast]);
  const eventMarkers = useMemo(() => events.flatMap(event => {
    if (!series.length) return [];
    const eventDate = toDate(event.date)?.getTime();
    if (eventDate === undefined) return [];
    const nearest = series.reduce((best, point) => Math.abs((toDate(point.date)?.getTime() ?? 0) - eventDate) < Math.abs((toDate(best.date)?.getTime() ?? 0) - eventDate) ? point : best, series[0]!);
    return [{ event, point: nearest }];
  }), [events, series]);

  async function handleFile(file: File | undefined, kind: 'business' | 'events') {
    if (!file) return;
    setError('');
    setBusy(kind);
    try {
      const table = await importTable(file);
      if (kind === 'business') {
        const foundDate = table.columns.find(column => isDateColumn(table.rows, column)) ?? '';
        const foundMetric = table.columns.find(column => column !== foundDate && isNumericColumn(table.rows, column)) ?? '';
        setBusinessTable(table);
        setDateColumn(foundDate);
        setMetricColumn(foundMetric);
        setSourceMode('upload');
      } else {
        const foundDate = table.columns.find(column => isDateColumn(table.rows, column)) ?? '';
        const title = table.columns.find(column => column !== foundDate && !isNumericColumn(table.rows, column)) ?? '';
        setEventsTable(table);
        setEventsCleared(false);
        setEventDateColumn(foundDate);
        setEventTitleColumn(table.columns.find(column => /title|event|name/i.test(column)) ?? title);
        setEventCategoryColumn(table.columns.find(column => /category|type/i.test(column)) ?? '');
        setEventNotesColumn(table.columns.find(column => /notes|description|detail/i.test(column)) ?? '');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The file could not be read. Try another CSV or Excel file.');
    } finally {
      setBusy(null);
      if (kind === 'business' && businessInput.current) businessInput.current.value = '';
      if (kind === 'events' && eventsInput.current) eventsInput.current.value = '';
    }
  }

  function clearBusiness() {
    setBusinessTable(null);
    setDateColumn('');
    setMetricColumn('');
    setSourceMode('empty');
    setError('');
  }
  function loadDemo() {
    setBusinessTable(null);
    setEventsTable(null);
    setEventsCleared(false);
    setSourceMode('demo');
    setError('');
  }
  function clearEvents() {
    setEventsTable(null);
    setEventsCleared(true);
    setEventDateColumn('');
    setEventTitleColumn('');
    setEventCategoryColumn('');
    setEventNotesColumn('');
  }

  const rowMin = chartRows.length ? Math.min(...chartRows.map(row => Number(row.floor ?? row.actual ?? row.value))) : 0;
  const rowMax = chartRows.length ? Math.max(...chartRows.map(row => Number('upper' in row ? row.upper : row.actual ?? row.value))) : 0;
  const padding = (rowMax - rowMin) * 0.15 || Math.max(Math.abs(rowMax) * 0.08, 1);

  return (
    <div className={`ew-shell ${dark ? 'dark' : ''}`}>
      <div className="min-h-[100dvh] lg:grid lg:grid-cols-[238px_minmax(0,1fr)]">
        <aside className="border-b lg:border-b-0 lg:border-r" style={{ background: 'hsl(var(--sidebar))', borderColor: 'hsl(var(--sidebar-border))' }}>
          <div className="flex items-center justify-between px-5 py-5 lg:block lg:px-6 lg:py-7">
            <Link href="/" className="flex items-center gap-3 text-inherit no-underline" data-testid="link-brand">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Layers3 size={18} /></span>
              <span><span className="block font-semibold tracking-tight">Orivanta</span><span className="ew-label !text-[9px]">Business intelligence</span></span>
            </Link>
            <button className="rounded-lg p-2 text-muted-foreground hover:bg-black/5 lg:hidden" aria-label="Toggle color theme" onClick={() => setDark(value => !value)} data-testid="button-theme-mobile">{dark ? <Sun size={17} /> : <Moon size={17} />}</button>
          </div>
          <nav className="flex gap-1 overflow-x-auto px-4 pb-4 lg:block lg:px-3" aria-label="Workspace navigation">
            <div className="mb-2 hidden px-3 pt-5 ew-label lg:block">Workspace</div>
            <a href="#overview" className="flex shrink-0 items-center gap-3 rounded-lg bg-primary/10 px-3 py-2.5 text-sm font-semibold text-primary no-underline"><BarChart3 size={16} />Performance overview</a>
            <a href="#data" className="flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-muted-foreground no-underline hover:bg-black/5"><Database size={16} />Data &amp; sources</a>
            <a href="#events" className="flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-muted-foreground no-underline hover:bg-black/5"><CalendarDays size={16} />Historical events</a>
          </nav>
          <div className="hidden px-5 pb-6 pt-8 lg:block">
            <div className="rounded-xl border border-sidebar-border bg-card/70 p-4">
              <div className="mb-2 flex items-center gap-2 text-primary"><ShieldCheck size={15} /><span className="ew-label !text-primary">Private by design</span></div>
              <p className="m-0 text-xs leading-5 text-muted-foreground">Files stay in this browser tab. Nothing is uploaded or saved automatically.</p>
            </div>
          </div>
        </aside>

        <main className="min-w-0 px-4 pb-12 pt-6 sm:px-7 lg:px-10 lg:pt-9">
          <div className="mx-auto max-w-[1450px]">
            <header id="overview" className="mb-7 flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="mb-2 flex items-center gap-2 ew-label"><span className="h-1.5 w-1.5 rounded-full bg-primary" />Operator workspace <span className="text-border">/</span> Overview</div>
                <h1 className="m-0 font-serif text-3xl font-medium tracking-tight sm:text-[38px]">See the shape of your business.</h1>
                <p className="mb-0 mt-2 max-w-2xl text-sm text-muted-foreground">Read your performance alongside the moments that may have moved it.</p>
              </div>
              <div className="hidden items-center gap-2 sm:flex">
                <span className="rounded-full border border-border bg-card px-3 py-2 text-xs text-muted-foreground"><span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-primary" />Browser-only analysis</span>
                <button className="rounded-lg border border-border bg-card p-2.5 text-muted-foreground hover:text-foreground" aria-label="Toggle color theme" onClick={() => setDark(value => !value)} data-testid="button-theme">{dark ? <Sun size={17} /> : <Moon size={17} />}</button>
              </div>
            </header>

            <section id="data" className="ew-panel mb-5 p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary"><FileSpreadsheet size={19} /></div>
                  <div><h2 className="m-0 text-sm font-semibold">Your business data</h2><p className="mb-0 mt-1 text-xs text-muted-foreground">Import a table, or explore with the clearly marked synthetic dataset.</p></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {sourceMode !== 'demo' && <button className="ew-button ew-button-quiet" onClick={loadDemo} data-testid="button-load-demo"><RefreshCw size={14} />Use synthetic demo</button>}
                  <button className="ew-button ew-button-primary" onClick={() => businessInput.current?.click()} disabled={busy === 'business'} data-testid="button-upload-business"><Upload size={15} />{busy === 'business' ? 'Reading file…' : businessTable ? 'Replace data file' : 'Upload data file'}</button>
                  {sourceMode === 'upload' && <button className="rounded-lg border border-border bg-card p-2.5 text-muted-foreground hover:text-destructive" aria-label="Clear business data" onClick={clearBusiness} data-testid="button-clear-business"><Trash2 size={16} /></button>}
                </div>
              </div>
              <input ref={businessInput} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={event => void handleFile(event.target.files?.[0], 'business')} data-testid="input-business-file" />
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${sourceMode === 'demo' ? 'bg-amber-100 text-amber-900' : sourceMode === 'upload' ? 'bg-primary/10 text-primary' : 'bg-secondary text-muted-foreground'}`} data-testid="status-source">
                  {sourceMode === 'demo' ? <><Info size={12} />Synthetic demo data</> : sourceMode === 'upload' ? <><Check size={12} />Uploaded · browser only</> : <><Info size={12} />No business file loaded</>}
                </span>
                {sourceMode === 'demo' && <span className="text-xs text-muted-foreground">Illustrative sample created locally. Not your business data.</span>}
                {businessTable && <span className="text-xs text-muted-foreground" data-testid="text-business-filename">{businessTable.name} · {businessTable.rows.length.toLocaleString()} rows · {businessTable.columns.length} columns</span>}
                {!businessTable && sourceMode === 'empty' && <span className="text-xs text-muted-foreground">Upload CSV, XLSX, or XLS · maximum 15 MB</span>}
              </div>
              {businessTable && <div className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4">
                <Mapping label="Date column" value={dateColumn} columns={businessTable.columns} onChange={setDateColumn} testId="select-date-column" />
                <Mapping label="Metric column" value={metricColumn} columns={businessTable.columns} onChange={setMetricColumn} testId="select-metric-column" />
                <Mapping label="Time bucket" value={granularity} columns={['week', 'month']} onChange={value => setGranularity(value as Granularity)} display={value => value === 'week' ? 'Weekly' : 'Monthly'} testId="select-granularity" />
                <Mapping label="Aggregation" value={aggregation} columns={['sum', 'average']} onChange={value => setAggregation(value as Aggregation)} display={value => value === 'sum' ? 'Sum' : 'Average'} testId="select-aggregation" />
              </div>}
              {error && <div role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" data-testid="status-upload-error"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><span>{error}</span><button aria-label="Dismiss error" className="ml-auto" onClick={() => setError('')}><X size={15} /></button></div>}
            </section>

            {sourceMode === 'upload' && businessTable && (!dateColumn || !metricColumn) &&
              <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><AlertTriangle size={17} className="mt-0.5 shrink-0" /><div><strong>Map the fields to begin.</strong><span className="ml-1">Choose a date column and a numeric metric. The preview updates in this browser as you change the mapping.</span></div></div>}

            {!series.length && <div className="ew-panel mb-5 flex min-h-[250px] flex-col items-center justify-center px-6 text-center" data-testid="empty-analysis">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-primary"><LineChart size={22} /></div>
              <h2 className="m-0 font-serif text-xl">Your analysis starts with a good date and metric.</h2>
              <p className="mb-4 mt-2 max-w-md text-sm text-muted-foreground">Upload your business file and map its columns, or load synthetic demo data to see how the workspace works.</p>
              <div className="flex gap-2"><button className="ew-button ew-button-primary" onClick={() => businessInput.current?.click()}><Upload size={14} />Upload a file</button><button className="ew-button ew-button-quiet" onClick={loadDemo}>Explore synthetic demo</button></div>
            </div>}

            {series.length > 0 && <>
              <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard label="Latest period" value={formatMetric(current!.value)} note={current!.label} accent="green" />
                <MetricCard label="Change from prior period" value={change === null ? '—' : `${change >= 0 ? '+' : '−'}${formatMetric(Math.abs(change))}`} note={changePct === null ? 'Need two periods to compare' : `${changePct >= 0 ? '+' : ''}${changePct.toFixed(1)}% · ${previous!.label}`} accent={change !== null && change >= 0 ? 'green' : 'orange'} />
                <MetricCard label="Forecast confidence" value={forecast.confidence[0]!.toUpperCase() + forecast.confidence.slice(1)} note={series.length < 8 ? 'Short history · interpret cautiously' : forecast.mape === null ? `${series.length} observed periods` : `Backtest MAPE ${forecast.mape.toFixed(1)}%`} accent="ink" />
                <MetricCard label="Historical events" value={events.length.toString()} note={impacts.length ? `${impacts.length} with comparable windows` : 'No comparable before/after windows'} accent="amber" />
              </div>

              <section className="ew-panel mb-5 overflow-hidden ew-rise" style={{ animationDelay: '60ms' }}>
                <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-1 pt-5 sm:px-6">
                  <div><div className="flex items-center gap-2"><h2 className="m-0 font-serif text-xl font-medium">Performance &amp; outlook</h2><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${sourceMode === 'demo' ? 'bg-amber-100 text-amber-900' : 'bg-primary/10 text-primary'}`}>{sourceMode === 'demo' ? 'SYNTHETIC DEMO' : 'OBSERVED + FORECAST'}</span></div><p className="mb-0 mt-1 text-xs text-muted-foreground">{businessTable ? `${metricColumn} · ${aggregation} by ${granularity}` : 'Monthly business metric · illustrative synthetic series'}</p></div>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">Forecast
                    <span className="relative"><select className="ew-input !h-9 !w-[115px] appearance-none pr-8" value={horizon} onChange={event => setHorizon(Number(event.target.value))} aria-label="Forecast horizon" data-testid="select-horizon">{[3, 6, 9, 12, 18, 24].map(value => <option key={value} value={value}>{value} periods</option>)}</select><ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-3 text-muted-foreground" /></span>
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 pb-1 pt-3 text-[11px] text-muted-foreground sm:px-6">
                  <LegendDot color={CHART_COLORS.actual} label="Observed history" /><LegendDot color={CHART_COLORS.forecast} label="Forecast" /><LegendDot color="#e8bc9d" label="Forecast interval" />
                  {events.length > 0 && <LegendDot color={CHART_COLORS.event} label="Historical event" />}
                </div>
                <div className="h-[310px] w-full px-1 pb-2 pt-4 sm:h-[370px] sm:px-4" data-testid="chart-performance">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartRows} margin={{ top: 18, right: 18, bottom: 3, left: 2 }}>
                      <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 5" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} minTickGap={18} />
                      <YAxis domain={[Math.floor(rowMin - padding), Math.ceil(rowMax + padding)]} tickFormatter={compact} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} width={50} />
                      <Tooltip content={<ChartTooltip />} cursor={{ stroke: 'hsl(var(--border))', strokeDasharray: '3 3' }} />
                      <Area dataKey="floor" stackId="interval" stroke="none" fill="transparent" isAnimationActive={false} />
                      <Area dataKey="band" stackId="interval" name="Forecast interval" stroke="none" fill="#e8bc9d" fillOpacity={0.4} isAnimationActive={false} />
                      <Line dataKey="actual" name="Observed history" type="monotone" stroke={CHART_COLORS.actual} strokeWidth={2.5} dot={false} connectNulls={false} isAnimationActive={false} activeDot={{ r: 4, fill: CHART_COLORS.actual, stroke: '#fff', strokeWidth: 2 }} />
                      <Line dataKey="forecast" name="Forecast" type="monotone" stroke={CHART_COLORS.forecast} strokeWidth={2.5} strokeDasharray="6 4" dot={false} connectNulls={false} isAnimationActive={false} />
                      {eventMarkers.map(({ event, point }) => <ReferenceDot key={event.id} x={point.label} y={point.value} r={4.5} fill={CHART_COLORS.event} stroke="hsl(var(--card))" strokeWidth={2} isFront label={{ value: event.title, position: 'top', fill: CHART_COLORS.event, fontSize: 10 }} />)}
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex flex-wrap items-start gap-2 border-t border-border bg-secondary/40 px-5 py-3 text-xs leading-5 text-muted-foreground sm:px-6">
                  <Info size={14} className="mt-0.5 shrink-0 text-primary" /><span>Forecasts extend the observed pattern; the shaded interval communicates uncertainty, not a guaranteed range. Forecasts are not observed results.</span>
                </div>
              </section>

              <section id="events" className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(300px,.8fr)]">
                <div className="ew-panel overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
                    <div><div className="flex items-center gap-2"><CalendarDays size={16} className="text-primary" /><h2 className="m-0 text-sm font-semibold">Events &amp; performance shifts</h2></div><p className="mb-0 mt-1 text-xs text-muted-foreground">Nearby periods before and after each event; correlation is not causation.</p></div>
                    <div className="flex gap-2">
                      <button className="ew-button ew-button-quiet !px-3 !py-2" onClick={() => eventsInput.current?.click()} disabled={busy === 'events'} data-testid="button-upload-events"><Plus size={14} />{eventsTable ? 'Replace events' : 'Add events'}</button>
                      {eventsTable && <button className="rounded-lg border border-border bg-card p-2 text-muted-foreground hover:text-destructive" aria-label="Clear events file" onClick={clearEvents} data-testid="button-clear-events"><Trash2 size={15} /></button>}
                    </div>
                    <input ref={eventsInput} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={event => void handleFile(event.target.files?.[0], 'events')} data-testid="input-events-file" />
                  </div>
                  {eventsTable && <div className="grid grid-cols-2 gap-3 border-b border-border bg-secondary/30 p-4 md:grid-cols-4">
                    <Mapping label="Date" value={eventDateColumn} columns={eventsTable.columns} onChange={setEventDateColumn} testId="select-event-date" />
                    <Mapping label="Title" value={eventTitleColumn} columns={eventsTable.columns} onChange={setEventTitleColumn} testId="select-event-title" />
                    <Mapping label="Category · optional" value={eventCategoryColumn} columns={['', ...eventsTable.columns]} onChange={setEventCategoryColumn} display={value => value || 'None'} testId="select-event-category" />
                    <Mapping label="Notes · optional" value={eventNotesColumn} columns={['', ...eventsTable.columns]} onChange={setEventNotesColumn} display={value => value || 'None'} testId="select-event-notes" />
                  </div>}
                  {events.length > 0 ? <div className="divide-y divide-border">
                    {events.map((event, index) => {
                      const impact = impacts.find(item => item.event.id === event.id);
                      return <div key={event.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1.1fr)_minmax(150px,.8fr)_auto] sm:px-6" data-testid={`row-event-${event.id}`}>
                        <div className="min-w-0"><div className="flex items-center gap-2"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: CHART_COLORS.event }} /><p className="m-0 truncate text-sm font-semibold">{event.title}</p></div><div className="ml-4 mt-1 flex flex-wrap gap-x-2 text-xs text-muted-foreground"><span>{formatDate(event.date)}</span>{event.category && <><span>·</span><span>{event.category}</span></>}</div>{event.notes && <p className="mb-0 ml-4 mt-1 line-clamp-1 text-xs text-muted-foreground">{event.notes}</p>}</div>
                        <div className="hidden sm:block">{impact ? <div className="text-xs"><span className="text-muted-foreground">After vs. before </span><span className={`font-semibold ${impact.change >= 0 ? 'text-primary' : 'text-destructive'}`}>{impact.changePercent === null ? '—' : `${impact.changePercent >= 0 ? '+' : ''}${impact.changePercent.toFixed(1)}%`}</span><div className="mt-1 text-[10px] text-muted-foreground">{impact.beforeCount} prior / {impact.afterCount} following periods</div></div> : <span className="text-xs text-muted-foreground">Insufficient adjacent data</span>}</div>
                        <span className="rounded-md bg-secondary px-2 py-1 font-mono text-[10px] text-muted-foreground sm:hidden">{impact?.changePercent === null || !impact ? '—' : `${impact.changePercent >= 0 ? '+' : ''}${impact.changePercent.toFixed(1)}%`}</span>
                        <span className="hidden font-mono text-[10px] text-muted-foreground md:block">{String(index + 1).padStart(2, '0')}</span>
                      </div>;
                    })}
                  </div> : <div className="flex flex-col items-center px-6 py-8 text-center"><CalendarDays size={20} className="mb-2 text-muted-foreground" /><p className="m-0 text-sm font-medium">No historical events added</p><p className="mb-3 mt-1 max-w-sm text-xs text-muted-foreground">Bring in dated context like campaigns, local disruptions, or product launches. Optional CSV and Excel files are analyzed locally.</p><button className="ew-button ew-button-quiet !px-3 !py-2" onClick={() => eventsInput.current?.click()}><Plus size={13} />Add event file</button></div>}
                  <div className="border-t border-border bg-amber-50/60 px-5 py-3 text-xs leading-5 text-amber-950 sm:px-6"><strong>Interpret with care.</strong> A change near an event is an observed association only. Other factors, timing and small samples may explain the difference; this comparison does not establish causation.</div>
                </div>

                <aside className="space-y-5">
                  <div className="ew-panel p-5">
                    <div className="mb-4 flex items-center gap-2"><ShieldCheck size={16} className="text-primary" /><h2 className="m-0 text-sm font-semibold">Data quality &amp; confidence</h2></div>
                    <div className="mb-4 rounded-lg bg-secondary/70 p-3">
                      <div className="flex items-center justify-between text-xs"><span className="text-muted-foreground">Rows usable for analysis</span><span className="font-mono font-medium text-foreground">{validCount.toLocaleString()}{businessTable ? ` / ${businessTable.rows.length.toLocaleString()}` : ` / ${series.length}`}</span></div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${coveragePct}%` }} /></div>
                      {businessTable && <p className="mb-0 mt-2 text-[11px] text-muted-foreground">{coveragePct}% have a readable mapped date and numeric value.</p>}
                    </div>
                    <div className="space-y-3">
                      <QualityRow title="History length" detail={`${series.length} observed ${granularity === 'month' ? 'months' : 'weeks'}`} state={series.length >= 18 ? 'good' : series.length >= 8 ? 'caution' : 'low'} />
                      <QualityRow title="Forecast reliability" detail={forecast.confidence === 'higher' ? 'Higher · long history and backtest fit' : forecast.confidence === 'moderate' ? 'Moderate · use as directional context' : 'Low · limited history or weak fit'} state={forecast.confidence === 'higher' ? 'good' : forecast.confidence === 'moderate' ? 'caution' : 'low'} />
                      <QualityRow title="Event comparisons" detail={impacts.length ? `${impacts.length} event${impacts.length === 1 ? '' : 's'} with nearby periods` : 'No complete windows to compare'} state={impacts.length ? 'good' : 'caution'} />
                    </div>
                  </div>
                  <div className="rounded-2xl border border-border bg-[#e9eee7] p-5 dark:bg-secondary/40">
                    <div className="mb-2 flex items-center gap-2 text-primary"><CircleHelp size={15} /><span className="ew-label !text-primary">How to read this</span></div>
                    <p className="mb-2 text-sm font-semibold">History is evidence. Forecast is a model.</p>
                    <p className="m-0 text-xs leading-5 text-muted-foreground">Solid line = values calculated from your file. Dashed line = a statistical projection. The shaded band widens with uncertainty. None of this replaces operational judgment.</p>
                  </div>
                </aside>
              </section>
              <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-[11px] text-muted-foreground"><span>All calculations run in this browser. Uploaded files are not transmitted or automatically saved.</span><span className="font-mono">ORIVANTA · LOCAL ANALYSIS</span></footer>
            </>}
          </div>
        </main>
      </div>
    </div>
  );
}

function Mapping({ label, value, columns, onChange, display, testId }: { label: string; value: string; columns: string[]; onChange: (value: string) => void; display?: (value: string) => string; testId: string }) {
  return <label className="block min-w-0"><span className="mb-1.5 block text-[11px] font-medium text-muted-foreground">{label}</span><span className="relative block"><select className="ew-input appearance-none pr-8" value={value} onChange={event => onChange(event.target.value)} data-testid={testId}>{columns.map(column => <option key={column || '__none'} value={column}>{display ? display(column) : column || 'Choose a column'}</option>)}</select><ChevronDown size={13} className="pointer-events-none absolute right-3 top-3.5 text-muted-foreground" /></span></label>;
}

function MetricCard({ label, value, note, accent }: { label: string; value: string; note: string; accent: 'green' | 'orange' | 'ink' | 'amber' }) {
  const color = accent === 'green' ? 'text-primary' : accent === 'orange' ? 'text-[#b66a36]' : accent === 'amber' ? 'text-[#9a7130]' : 'text-foreground';
  return <div className="ew-panel ew-rise p-4 sm:p-5" data-testid={`metric-${label.toLowerCase().replaceAll(' ', '-')}`}><div className="flex items-center justify-between"><span className="ew-label !text-[9px]">{label}</span>{accent === 'green' ? <ArrowUpRight size={15} className="text-primary" /> : accent === 'orange' ? <ArrowDownRight size={15} className="text-[#b66a36]" /> : <span className="h-1.5 w-1.5 rounded-full bg-secondary" />}</div><div className={`mt-3 font-serif text-2xl tracking-tight ${color}`}>{value}</div><div className="mt-1 text-xs text-muted-foreground">{note}</div></div>;
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return <span className="inline-flex items-center gap-2"><i className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />{label}</span>;
}

function QualityRow({ title, detail, state }: { title: string; detail: string; state: 'good' | 'caution' | 'low' }) {
  return <div className="flex items-start gap-2.5"><span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${state === 'good' ? 'bg-primary' : state === 'caution' ? 'bg-[#cf9747]' : 'bg-destructive'}`} /><div><p className="m-0 text-xs font-semibold">{title}</p><p className="mb-0 mt-0.5 text-[11px] leading-4 text-muted-foreground">{detail}</p></div></div>;
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ dataKey?: string; value?: number; name?: string }>; label?: string }) {
  if (!active || !payload?.length) return null;
  const entries = payload.filter(entry => entry.value !== undefined && entry.dataKey !== 'floor' && entry.dataKey !== 'band');
  if (!entries.length) return null;
  return <div className="min-w-[150px] rounded-lg border border-border bg-card px-3 py-2.5 text-xs text-foreground"><div className="mb-2 font-semibold">{label}</div>{entries.map((entry, index) => <div key={`${entry.dataKey}-${index}`} className="flex justify-between gap-5 py-0.5"><span className="text-muted-foreground">{entry.name}</span><span className="font-mono">{formatMetric(Number(entry.value))}</span></div>)}</div>;
}

function formatDate(value: string) {
  const date = toDate(value);
  return date ? new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(date) : value;
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function Router() {
  return <RoutedErrorBoundary><Switch><Route path="/" component={AppHome} /><Route component={NotFound} /></Switch></RoutedErrorBoundary>;
}

function App() {
  return <QueryClientProvider client={queryClient}><TooltipProvider><WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}><Router /></WouterRouter><Toaster /></TooltipProvider></QueryClientProvider>;
}

export default App;
