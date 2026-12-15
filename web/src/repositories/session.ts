export type OwnerSession = {
  account: string;
  csrf_token: string;
  expires_at: string;
};

export const loginPath = "/api/v1/auth/login";

const options = {
  credentials: "same-origin",
  cache: "no-store",
  redirect: "error",
} as const;

export async function readSession(
  signal: AbortSignal,
): Promise<OwnerSession | null> {
  const response = await fetch("/api/v1/session", {
    ...options,
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (response.status === 401) return null;
  if (
    !response.ok ||
    !response.headers.get("content-type")?.includes("application/json")
  )
    throw new Error("Private authentication unavailable");
  const data = (await response.json()) as Partial<OwnerSession>;
  if (
    typeof data?.account !== "string" ||
    !data.account ||
    typeof data.csrf_token !== "string" ||
    !/^[a-f0-9]{64}$/.test(data.csrf_token) ||
    typeof data.expires_at !== "string" ||
    !Number.isFinite(Date.parse(data.expires_at))
  )
    throw new Error("Private authentication response is invalid");
  return data as OwnerSession;
}

export async function endSession(csrf: string): Promise<void> {
  const response = await fetch("/api/v1/auth/logout", {
    ...options,
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: { "X-CSRF-Token": csrf },
  });
  if (response.status !== 204 && response.status !== 401)
    throw new Error("Sign-out could not be confirmed");
}
