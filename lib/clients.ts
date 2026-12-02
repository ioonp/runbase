export const LITEAPI_BASE_URL = "https://api.liteapi.travel/v3.0";

export async function lite<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(LITEAPI_BASE_URL + path, {
    ...init,
    headers: {
      "X-API-Key": process.env.LITEAPI_KEY ?? "",
      accept: "application/json",
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`LiteAPI ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text) as T;
}
