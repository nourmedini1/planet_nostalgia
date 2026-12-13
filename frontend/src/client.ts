import JazzmineClient from "@jazzmine-ui/sdk";

export async function api<T = any>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch("/api/v1" + path, {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(
      data.error?.message ||
        (typeof data.detail === "string"
          ? data.detail
          : "The request could not be completed."),
    );
  return data;
}

export const sdk = new JazzmineClient(window.location.origin + "/api/v1/sdk", {
  autoDiscoverEndpoints: false,
  retries: 0,
  timeoutMs: 180000,
  fetchImpl: (input, init) => fetch(input, { ...init, credentials: "include" }),
});

export function safeUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export type Show = {
  id: string;
  title: string;
  first_air_date?: string;
  descriptions: Record<string, string>;
  genres: string[];
  images: { url: string; kind: string }[];
  sources: { id: string; provider: string; url: string; attribution: string }[];
};
export type Quiz = {
  id: string;
  status: string;
  answered: number;
  total: number;
  score: number;
  question?: { id: string; question: string; options: string[] };
  last_feedback?: { correct: boolean; explanation: string; source: string };
};
