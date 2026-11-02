import Papa from "papaparse";
import type { DataRow } from "./types";

export type ImportedTable = {
  name: string;
  columns: string[];
  rows: DataRow[];
};

const MAX_FILE_SIZE = 15 * 1024 * 1024;

export async function importTable(file: File): Promise<ImportedTable> {
  if (file.size > MAX_FILE_SIZE) {
    throw new Error("Files must be 15 MB or smaller for local browser analysis.");
  }

  let columns: string[] = [];
  let rows: DataRow[] = [];

  if (/\.csv$/i.test(file.name) || file.type.includes("csv")) {
    const text = await file.text();
    const parsed = Papa.parse<DataRow>(text, {
      header: true,
      dynamicTyping: true,
      skipEmptyLines: "greedy",
    });
    if (parsed.errors.length) {
      throw new Error(`Could not read CSV: ${parsed.errors[0]?.message ?? "invalid format"}`);
    }
    columns = parsed.meta.fields ?? [];
    rows = parsed.data.filter((row) => Object.values(row).some((value) => value !== ""));
  } else if (/\.(xlsx|xls)$/i.test(file.name)) {
    const XLSX = await import("xlsx");
    const workbook = XLSX.read(await file.arrayBuffer(), { cellDates: true });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0] ?? ""];
    if (!firstSheet) throw new Error("The workbook does not contain a readable sheet.");
    rows = XLSX.utils.sheet_to_json<DataRow>(firstSheet, { defval: "", raw: true });
    columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  } else {
    throw new Error("Choose a CSV or Excel workbook (.xlsx or .xls).");
  }

  if (!columns.length || !rows.length) {
    throw new Error("This file has no data rows with column headers.");
  }
  return { name: file.name, columns, rows };
}

export function isDateColumn(rows: DataRow[], column: string): boolean {
  const sample = rows.slice(0, 20).filter((row) => row[column] !== "");
  return sample.length > 0 && sample.filter((row) => Boolean(toDateValue(row[column]))).length / sample.length >= 0.6;
}

export function isNumericColumn(rows: DataRow[], column: string): boolean {
  const sample = rows.slice(0, 50).filter((row) => row[column] !== "");
  if (!sample.length) return false;
  return sample.filter((row) => {
    const value = row[column];
    if (typeof value === "number") return Number.isFinite(value);
    if (typeof value !== "string") return false;
    return value.trim() !== "" && Number.isFinite(Number(value.trim().replace(/[$,\s%]/g, "")));
  }).length / sample.length >= 0.6;
}

function toDateValue(value: unknown): Date | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  if (typeof value === "number" && value > 20000 && value < 100000) {
    return new Date(Date.UTC(1899, 11, 30) + value * 86400000);
  }
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}
