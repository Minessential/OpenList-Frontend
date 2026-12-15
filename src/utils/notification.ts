import type {
  NotificationConfig,
  NotificationDraft,
  NotificationPayload,
  NotificationTestResult,
} from "../types/notification.ts"

export const notificationTaskTypes = [
  "upload",
  "copy",
  "move",
  "offline_download",
  "server_download",
  "offline_download_transfer",
  "decompress",
  "decompress_upload",
  "seed_generate",
  "seed_save",
] as const
export const notificationEvents = [
  "task.succeeded",
  "task.failed",
  "storage.failed",
  "storage.recovered",
] as const

export const notificationDraft = (
  config: NotificationConfig,
): NotificationDraft => ({
  config: {
    ...structuredClone(config),
    events: { ...config.events },
    task_types: [...(config.task_types || [])],
  },
  urls: "",
  token: "",
  clearUrls: false,
  clearToken: false,
})

export const notificationPayload = (
  draft: NotificationDraft,
): NotificationPayload => {
  const { apprise, needs_reset, ...settings } = draft.config
  const payload: NotificationPayload = {
    ...settings,
    events: { ...settings.events },
    task_types: [...settings.task_types],
    apprise: { endpoint: apprise.endpoint.trim() },
  }
  if (draft.clearUrls) payload.apprise.urls = []
  else if (draft.urls.trim())
    payload.apprise.urls = draft.urls.trim().split(/\s+/)
  if (draft.clearToken) payload.apprise.bearer_token = ""
  else if (draft.token) payload.apprise.bearer_token = draft.token
  if (needs_reset && draft.resetInvalid) payload.reset_invalid = true
  return payload
}

export const notificationValidation = (
  draft: NotificationDraft,
  complete = false,
): string | undefined => {
  if (draft.config.needs_reset && !draft.resetInvalid) return "reset_required"
  const p = notificationPayload(draft)
  if (
    !Number.isInteger(p.timeout_seconds) ||
    p.timeout_seconds < 1 ||
    p.timeout_seconds > 60 ||
    !Number.isInteger(p.max_retries) ||
    p.max_retries < 0 ||
    p.max_retries > 3 ||
    !Number.isInteger(p.dedup_window_seconds) ||
    p.dedup_window_seconds < 10 ||
    p.dedup_window_seconds > 86400
  )
    return "invalid_limits"
  if (p.apprise.endpoint) {
    try {
      const u = new URL(p.apprise.endpoint)
      if (
        !["http:", "https:"].includes(u.protocol) ||
        u.username ||
        u.password ||
        u.search ||
        u.hash ||
        p.apprise.endpoint.includes("?") ||
        p.apprise.endpoint.includes("#") ||
        !u.pathname.endsWith("/notify/")
      )
        return "invalid_endpoint"
    } catch {
      return "invalid_endpoint"
    }
  }
  const hasUrls = p.apprise.urls
    ? p.apprise.urls.length > 0
    : draft.config.apprise.has_urls
  if ((p.enabled || complete) && (!p.apprise.endpoint || !hasUrls))
    return "incomplete_channel"
  if (/[\r\n]/.test(draft.token)) return "invalid_token"
  return undefined
}

export const notificationTestPending = (result?: NotificationTestResult) =>
  result?.status === "queued" || result?.status === "sending"

// Deliberately separate from the generic request logger: request bodies contain secrets.
export const notificationClient = (
  baseURL: string,
  token: () => string,
  fetcher: typeof fetch = fetch,
) => {
  const request = async <T>(
    path: string,
    signal: AbortSignal,
    payload?: unknown,
  ): Promise<T> => {
    try {
      const response = await fetcher(
        `${baseURL}/api/admin/notification/${path}`,
        {
          method: payload === undefined ? "GET" : "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: token(),
          },
          body: payload === undefined ? undefined : JSON.stringify(payload),
          signal,
          redirect: "error",
        },
      )
      const body = await response.json()
      if (!response.ok || body?.code !== 200) {
        const code = Number(body?.code || response.status)
        throw new Error(
          code === 401 || code === 403
            ? "unauthorized"
            : code === 404
              ? "test_expired"
              : code === 429
                ? "rate_limited"
                : code === 503
                  ? "busy"
                  : "request_failed",
        )
      }
      return body.data as T
    } catch (error) {
      if (signal.aborted) throw new Error("request_canceled")
      const safeCodes = [
        "unauthorized",
        "test_expired",
        "rate_limited",
        "busy",
        "request_failed",
      ]
      throw new Error(
        error instanceof Error && safeCodes.includes(error.message)
          ? error.message
          : "request_failed",
      )
    }
  }
  return {
    load: (s: AbortSignal) => request<NotificationConfig>("config", s),
    save: (p: NotificationPayload, s: AbortSignal) =>
      request<NotificationConfig>("config", s, p),
    test: (s: AbortSignal) => request<NotificationTestResult>("test", s, {}),
    status: (id: string, s: AbortSignal) =>
      request<NotificationTestResult>(`test?id=${encodeURIComponent(id)}`, s),
  }
}
