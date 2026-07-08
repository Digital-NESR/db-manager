import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { requireApiSession } from "@/lib/session";
import { badRequest, serverError } from "@/lib/http";
import { getSchemaExport, type ColumnRow, type ConstraintRow } from "@/lib/queries";
import { databaseExists } from "@/lib/access";
import { InvalidIdentifierError } from "@/lib/sql-safety";

export const runtime = "nodejs";

const COLUMN_HEADERS = [
  "table_schema",
  "table_name",
  "column_name",
  "data_type",
  "character_maximum_length",
  "is_nullable",
  "column_default",
] as const;

const CONSTRAINT_HEADERS = [
  "table_schema",
  "table_name",
  "constraint_name",
  "constraint_type",
  "column_name",
] as const;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(headers: readonly string[], rows: Record<string, unknown>[]): string {
  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => csvCell(row[h])).join(","));
  }
  return lines.join("\r\n");
}

function fileResponse(body: BodyInit, contentType: string, filename: string) {
  return new NextResponse(body, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(req: NextRequest) {
  const denied = await requireApiSession();
  if (denied) return denied;

  const db = (req.nextUrl.searchParams.get("db") ?? "").trim();
  const format = (req.nextUrl.searchParams.get("format") ?? "xlsx").trim();
  if (!db) return badRequest("Query parameter 'db' is required.");

  const stamp = new Date().toISOString().slice(0, 10);

  try {
    if (!(await databaseExists(db))) return badRequest(`Database "${db}" does not exist.`);
    const { columns, constraints } = await getSchemaExport(db);

    if (format === "csv-columns") {
      return fileResponse(
        toCsv(COLUMN_HEADERS, columns as unknown as Record<string, unknown>[]),
        "text/csv; charset=utf-8",
        `${db}_columns_${stamp}.csv`
      );
    }
    if (format === "csv-constraints") {
      return fileResponse(
        toCsv(CONSTRAINT_HEADERS, constraints as unknown as Record<string, unknown>[]),
        "text/csv; charset=utf-8",
        `${db}_constraints_${stamp}.csv`
      );
    }

    // Default: xlsx workbook with two sheets.
    const wb = new ExcelJS.Workbook();
    wb.creator = "NESR Postgres Admin Portal";
    wb.created = new Date();

    const colsSheet = wb.addWorksheet("Columns");
    colsSheet.columns = COLUMN_HEADERS.map((h) => ({ header: h, key: h, width: 22 }));
    colsSheet.getRow(1).font = { bold: true };
    (columns as ColumnRow[]).forEach((r) => colsSheet.addRow(r));

    const consSheet = wb.addWorksheet("Constraints");
    consSheet.columns = CONSTRAINT_HEADERS.map((h) => ({ header: h, key: h, width: 24 }));
    consSheet.getRow(1).font = { bold: true };
    (constraints as ConstraintRow[]).forEach((r) => consSheet.addRow(r));

    const buffer = new Uint8Array(await wb.xlsx.writeBuffer());
    return fileResponse(
      buffer,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      `${db}_schema_${stamp}.xlsx`
    );
  } catch (err) {
    if (err instanceof InvalidIdentifierError) return badRequest(err.message);
    return serverError(err);
  }
}
