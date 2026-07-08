/**
 * Shared, client-safe types (no server-only imports). These mirror the JSON
 * shapes returned by the API routes.
 */

export type StatementStatus = "success" | "failure" | "tolerated";

export interface StatementResultView {
  sql: string;
  target: string;
  status: StatementStatus;
  error?: string;
  note?: string;
}

export interface PlanStatementView {
  sql: string;
  target: string;
  destructive: boolean;
  note: string | null;
}

export interface PlanView {
  statements: PlanStatementView[];
  destructiveCount: number;
  warnings: string[];
  action: string;
}

export interface ConnectionStringsView {
  uri: string;
  keyword: string;
  database: string;
}

export interface ActionResponse {
  ok: boolean;
  success?: boolean;
  summary?: string;
  results?: StatementResultView[];
  connectionStrings?: ConnectionStringsView;
  plan?: PlanView;
  error?: string;
}
