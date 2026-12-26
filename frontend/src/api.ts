export type Role = "father" | "mother";
export type Status = "pending" | "confirmed" | "disputed";

export interface Member {
  id: number;
  username: string;
  name: string;
  role: Role;
}

export interface Family {
  id: number;
  name: string;
}

export interface User extends Member {
  role_label: string;
  family: Family | null;
  phone: string;
}

export interface Deposit {
  id: string;
  amount: string;
  date: string;
  description: string;
  status: Status;
  status_label: string;
  recorded_by: Member;
  confirmed_by: Member | null;
  confirmed_at: string | null;
  dispute_reason: string;
  duplicate_of: string | null;
  created_at: string;
  updated_at: string;
  can_confirm: boolean;
  can_dispute: boolean;
  can_edit: boolean;
}

export interface Page<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface DashboardData {
  today: string;
  month: string;
  totals: {
    month_deposited: string;
    month_confirmed: string;
    month_pending: string;
    month_count: number;
    total_confirmed: string;
    total_pending: string;
    total_disputed: string;
    total_recorded: string;
    count: number;
    count_pending: number;
    count_confirmed: number;
    count_disputed: number;
  };
  recent: Deposit[];
  pending_queue: Deposit[];
  monthly_chart: { month: string; label: string; deposited: string; confirmed: string; count: number }[];
}

export interface SummaryRow {
  period_start: string;
  label: string;
  deposited: string;
  confirmed: string;
  pending: string;
  disputed: string;
  count: number;
}

export interface SummaryData {
  period: string;
  rows: SummaryRow[];
  totals: { deposited: string; confirmed: string; pending: string; count: number };
}

export interface AuditEntry {
  id: number;
  deposit_id: string | null;
  actor: Member;
  action: string;
  action_label: string;
  changes: Record<string, unknown>;
  created_at: string;
}

export type Query = Record<string, string | number | boolean | undefined | null>;

const CSRF_COOKIE = "familyledger_csrftoken";
const API_BASE_KEY = "familyledger_api_base";
const TOKEN_KEY = "familyledger_token";

export function defaultApiBase(): string {
  return import.meta.env.VITE_API_BASE || "/api";
}

export function getApiBase(): string {
  return (localStorage.getItem(API_BASE_KEY) || defaultApiBase()).replace(/\/+$/, "");
}

export function setApiBase(value: string): void {
  const cleaned = value.trim().replace(/\/+$/, "");
  if (cleaned && cleaned !== defaultApiBase()) localStorage.setItem(API_BASE_KEY, cleaned);
  else localStorage.removeItem(API_BASE_KEY);
}

/** True when the app talks to a separate server (Android APK / remote API). */
export function isRemoteApi(): boolean {
  return /^https?:\/\//i.test(getApiBase());
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(value: string): void {
  localStorage.setItem(TOKEN_KEY, value);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(status: number, data: unknown) {
    super(`Request failed with status ${status}`);
    this.status = status;
    this.data = data;
  }
}

export function query(params: Query): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

async function request<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = options.method ?? "GET";
  const base = getApiBase();
  const remote = /^https?:\/\//i.test(base);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (remote) {
    const token = getToken();
    if (token) headers.Authorization = `Token ${token}`;
  } else if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    const token = getCookie(CSRF_COOKIE);
    if (token) headers["X-CSRFToken"] = token;
  }
  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body,
    credentials: remote ? "omit" : "same-origin",
  });
  if (response.status === 204) return undefined as T;
  const type = response.headers.get("content-type") ?? "";
  const data: unknown = type.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) throw new ApiError(response.status, data);
  return data as T;
}

export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    const data = error.data as Record<string, unknown> | string | undefined;
    if (typeof data === "string" && data) return data;
    if (data && typeof data === "object") {
      if (typeof data.message === "string") return data.message;
      if (typeof data.detail === "string") return data.detail;
      const first = Object.entries(data).find(([, value]) => value);
      if (first) {
        const [field, value] = first;
        const text = Array.isArray(value) ? value.join(" ") : String(value);
        return field === "non_field_errors" || field === "detail" ? text : `${field}: ${text}`;
      }
    }
    if (error.status === 429) return "Too many attempts. Please wait a minute and try again.";
    return "Something went wrong. Please try again.";
  }
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Please try again.";
}

export function duplicateListFromError(error: unknown): Deposit[] {
  if (error instanceof ApiError && error.status === 409) {
    const data = error.data as { duplicates?: Deposit[] };
    return data.duplicates ?? [];
  }
  return [];
}

export type LoginResult = User & { token?: string };

export const api = {
  csrf: () => request<void>("/auth/csrf/"),
  login: (username: string, password: string) =>
    request<LoginResult>(isRemoteApi() ? "/auth/token/" : "/auth/login/", {
      method: "POST",
      body: { username, password },
    }),
  logout: () => request<void>("/auth/logout/", { method: "POST" }),
  me: () => request<User>("/auth/me/"),
  changePassword: (current_password: string, new_password: string) =>
    request<{ detail: string }>("/auth/password/", {
      method: "POST",
      body: { current_password, new_password },
    }),
  members: () => request<Member[]>("/members/"),
  dashboard: () => request<DashboardData>("/dashboard/"),
  summary: (params: Query) => request<SummaryData>(`/reports/summary/${query(params)}`),
  deposits: (params: Query) => request<Page<Deposit>>(`/deposits/${query(params)}`),
  deposit: (id: string) => request<Deposit>(`/deposits/${id}/`),
  createDeposit: (payload: { amount: string; date: string; description?: string; acknowledge_duplicate?: boolean }) =>
    request<Deposit>("/deposits/", { method: "POST", body: payload }),
  updateDeposit: (id: string, payload: { amount?: string; date?: string; description?: string }) =>
    request<Deposit>(`/deposits/${id}/`, { method: "PATCH", body: payload }),
  confirmDeposit: (id: string) => request<Deposit>(`/deposits/${id}/confirm/`, { method: "POST" }),
  disputeDeposit: (id: string, reason: string) =>
    request<Deposit>(`/deposits/${id}/dispute/`, { method: "POST", body: { reason } }),
  flagDuplicate: (id: string, duplicateOf: string | null) =>
    request<Deposit>(`/deposits/${id}/duplicate/`, { method: "POST", body: { duplicate_of: duplicateOf } }),
  checkDuplicates: (amount: string, date: string, exclude?: string) =>
    request<{ count: number; results: Deposit[] }>(`/deposits/duplicates/${query({ amount, date, exclude })}`),
  audit: (depositId: string) => request<Page<AuditEntry>>(`/audit/${query({ deposit: depositId, page_size: 50 })}`),
  exportUrl: (kind: "pdf" | "excel", params: Query) => {
    const base = getApiBase();
    const auth: Query = {};
    if (/^https?:\/\//i.test(base)) {
      const token = getToken();
      if (token) auth.api_token = token;
    }
    return `${base}/reports/export/${kind}/${query({ ...params, ...auth })}`;
  },
};

export function money(value: string | number, withCurrency = true): string {
  const number = typeof value === "string" ? Number.parseFloat(value) : value;
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(number) ? number : 0);
  return withCurrency ? `${formatted} ETB` : formatted;
}

export function shortDate(iso: string): string {
  const date = new Date(`${iso}T12:00:00`);
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function dayLabel(iso: string): string {
  const date = new Date(`${iso}T12:00:00`);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return shortDate(iso);
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function timeOnly(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export function todayISO(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  return new Date(now.getTime() - offset * 60_000).toISOString().slice(0, 10);
}
