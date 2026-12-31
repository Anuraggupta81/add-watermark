// Supabase (PostgREST) access from the server, using the service role key.
// The key is a server-only secret; it is never sent to clients.
import { ApiError } from "./http";

type Method = "GET" | "POST" | "PATCH" | "DELETE";

function env(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

export function storageConfigured(): boolean {
  return !!env("SUPABASE_URL") && !!env("SUPABASE_SERVICE_KEY");
}

async function request<T>(
  method: Method,
  table: string,
  options: { query?: URLSearchParams; body?: unknown; prefer?: string } = {},
): Promise<T[]> {
  const base = env("SUPABASE_URL");
  const key = env("SUPABASE_SERVICE_KEY");
  if (!base || !key) {
    throw new ApiError(503, "STORAGE_NOT_CONFIGURED", "Storage is not configured.");
  }
  const url = new URL(`/rest/v1/${table}`, base);
  if (options.query) url.search = options.query.toString();
  const headers: Record<string, string> = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    Accept: "application/json",
  };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.prefer) headers.Prefer = options.prefer;

  const response = await fetch(url, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (!response.ok) {
    throw new Error(`Supabase ${method} ${table} failed with ${response.status}: ${await response.text()}`);
  }
  const text = await response.text();
  return text ? ((JSON.parse(text) as unknown) as T[]) : [];
}

export function select<T>(table: string, query: URLSearchParams): Promise<T[]> {
  return request<T>("GET", table, { query });
}

export function insert<T>(table: string, body: unknown, query?: URLSearchParams): Promise<T[]> {
  return request<T>("POST", table, { body, query, prefer: "return=representation" });
}

export function upsert<T>(table: string, body: unknown, onConflict: string): Promise<T[]> {
  const query = new URLSearchParams({ on_conflict: onConflict });
  return request<T>("POST", table, {
    body,
    query,
    prefer: "resolution=merge-duplicates,return=representation",
  });
}

export function update<T>(table: string, filter: URLSearchParams, body: unknown): Promise<T[]> {
  return request<T>("PATCH", table, { query: filter, body, prefer: "return=representation" });
}

export function remove(table: string, filter: URLSearchParams): Promise<unknown[]> {
  return request<unknown>("DELETE", table, { query: filter, prefer: "return=minimal" });
}
