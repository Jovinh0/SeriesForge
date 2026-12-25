import type {
  EvaluateResponse,
  SeriesState,
  ValidatePickRequest,
  ValidatePickResponse,
} from "./types";

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/$/, "");

class ApiError extends Error {
  status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiError(
      `Could not reach the SeriesForge API at ${API_BASE_URL}. Start the FastAPI server or check VITE_API_BASE_URL.`,
    );
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body && typeof body.detail === "string" ? body.detail : null;
    throw new ApiError(detail ?? `SeriesForge API request failed (${response.status}).`, response.status);
  }
  return body as T;
}

export function getSample(): Promise<SeriesState> {
  return request<SeriesState>("/api/sample");
}

export function evaluatePlans(planA: SeriesState, planB: SeriesState): Promise<EvaluateResponse> {
  return request<EvaluateResponse>("/api/evaluate", {
    method: "POST",
    body: JSON.stringify({ plan_a: planA, plan_b: planB }),
  });
}

export function validatePick(payload: ValidatePickRequest): Promise<ValidatePickResponse> {
  return request<ValidatePickResponse>("/api/validate-pick", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export { API_BASE_URL, ApiError };
