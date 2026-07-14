export const API_BASE_URL = (import.meta.env.VITE_API_URL ?? "http://127.0.0.1:4100").replace(/\/$/, "");

export interface ApiHealth {
  readonly status: "ok";
  readonly service: string;
  readonly timestamp: string;
}

export async function fetchApiHealth(
  baseUrl = API_BASE_URL,
  fetchImplementation: typeof fetch = fetch,
): Promise<ApiHealth> {
  const response = await fetchImplementation(`${baseUrl}/health/ready`, {
    method: "GET",
    headers: { accept: "application/json" },
    credentials: "omit",
  });

  if (!response.ok) throw new Error(`API readiness returned ${response.status}`);
  const payload: unknown = await response.json();

  if (!isApiHealth(payload)) throw new Error("API readiness returned an invalid payload");
  return payload;
}

function isApiHealth(value: unknown): value is ApiHealth {
  return typeof value === "object"
    && value !== null
    && "status" in value
    && value.status === "ok"
    && "service" in value
    && typeof value.service === "string"
    && "timestamp" in value
    && typeof value.timestamp === "string";
}
