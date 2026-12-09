/** Appels à la couche serveur (la seule adresse que le navigateur joigne). */

export interface ApiResult<T> {
  status: number;
  data: T;
}

export async function callApi<T>(
  method: "GET" | "PUT" | "POST",
  url: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<ApiResult<T>> {
  const response = await fetch(url, {
    method,
    headers: {
      Accept: "application/json",
      "X-Requested-With": "dossiers",
      ...(body !== undefined ? { "Content-Type": "application/json; charset=utf-8" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
    credentials: "same-origin",
    signal,
  });
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // corps absent : seul le statut compte
  }
  return { status: response.status, data: data as T };
}
