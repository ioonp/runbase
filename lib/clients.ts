import OpenAI from "openai";

export const NEBIUS_BASE_URL = "https://api.tokenfactory.nebius.com/v1/";
export const LITEAPI_BASE_URL = "https://api.liteapi.travel/v3.0";

export function nebius() {
  return new OpenAI({ baseURL: NEBIUS_BASE_URL, apiKey: process.env.NEBIUS_API_KEY });
}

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
