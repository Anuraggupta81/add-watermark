export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function apiError(status: number, error: string, code: string): Response {
  return Response.json({ error, code }, { status });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    return apiError(error.status, error.message, error.code);
  }
  if (error instanceof SyntaxError) {
    return apiError(400, "The request body is not valid JSON.", "INVALID_JSON");
  }
  if (error && typeof error === "object" && "issues" in error) {
    return apiError(400, "Some submitted values are invalid.", "INVALID_INPUT");
  }
  console.error("API request failed", error);
  return apiError(500, "The request could not be completed. Try again.", "SERVER_ERROR");
}

export async function handle(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    return errorResponse(error);
  }
}

// Parses an optional JSON body. Returns undefined when the body is empty.
export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return undefined;
  return JSON.parse(text);
}
