export class OAuthError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "OAuthError";
    this.code = code;
    this.status = status;
  }
}

const noStore = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

export function oauthJson(
  data: Record<string, unknown>,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...noStore,
      ...headers,
    },
  });
}

export function oauthCorsJson(
  data: Record<string, unknown>,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...noStore,
      ...cors,
      ...headers,
    },
  });
}

export function oauthError(
  error: string,
  description: string,
  status = 400,
  headers: Record<string, string> = {},
): Response {
  return oauthCorsJson(
    { error, error_description: description },
    status,
    headers,
  );
}

export function oauthOptions(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      ...cors,
      ...noStore,
    },
  });
}

export function oauthCorsEmpty(status = 200): Response {
  return new Response(null, {
    status,
    headers: {
      ...cors,
      ...noStore,
    },
  });
}

function firstValue(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export async function readOAuthParams(
  request: Request,
): Promise<Record<string, string>> {
  const contentType = request.headers.get("content-type") ?? "";
  const values: Record<string, string> = {};

  if (contentType.includes("application/json")) {
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new OAuthError("invalid_request", "Expected a JSON object.");
    }
    for (const [key, value] of Object.entries(body)) {
      if (typeof value === "string") values[key] = value;
      else if (typeof value === "number" || typeof value === "boolean") {
        values[key] = String(value);
      } else {
        throw new OAuthError("invalid_request", `Invalid value for ${key}.`);
      }
    }
    return values;
  }

  const form = await request.formData().catch(() => null);
  if (!form) {
    throw new OAuthError("invalid_request", "Expected form data.");
  }
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") values[key] = value;
  }
  return values;
}

export function queryParams(url: URL): Record<string, string | string[]> {
  const values: Record<string, string | string[]> = {};
  for (const key of new Set(url.searchParams.keys())) {
    const all = url.searchParams.getAll(key);
    values[key] = all.length > 1 ? all : (all[0] ?? "");
  }
  return values;
}

export function firstParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string | null {
  return firstValue(params[key]);
}
