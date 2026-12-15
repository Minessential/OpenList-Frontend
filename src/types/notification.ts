export type NotificationEvent =
  "task.succeeded" | "task.failed" | "storage.failed" | "storage.recovered"

export interface NotificationConfig {
  needs_reset?: boolean
  version: number
  enabled: boolean
  provider: "apprise"
  apprise: { endpoint: string; has_urls: boolean; has_bearer_token: boolean }
  events: Record<NotificationEvent, boolean>
  task_types: string[]
  timeout_seconds: number
  max_retries: number
  dedup_window_seconds: number
}

export interface NotificationDraft {
  resetInvalid?: boolean
  config: NotificationConfig
  urls: string
  token: string
  clearUrls: boolean
  clearToken: boolean
}

export interface NotificationPayload extends Omit<
  NotificationConfig,
  "apprise" | "needs_reset"
> {
  reset_invalid?: boolean
  apprise: { endpoint: string; urls?: string[]; bearer_token?: string }
}

export interface NotificationTestResult {
  id: string
  status: "queued" | "sending" | "succeeded" | "failed"
  error_code?: string
}
