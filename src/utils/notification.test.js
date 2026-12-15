import test from "node:test"
import assert from "node:assert/strict"
import {
  notificationDraft,
  notificationPayload,
  notificationValidation,
  notificationClient,
  notificationTestPending,
} from "./notification.ts"

const config = () => ({
  version: 1,
  enabled: false,
  provider: "apprise",
  apprise: {
    endpoint: "https://example.test/proxy/notify/",
    has_urls: true,
    has_bearer_token: true,
  },
  events: {
    "task.succeeded": false,
    "task.failed": true,
    "storage.failed": true,
    "storage.recovered": true,
  },
  task_types: ["server_download"],
  timeout_seconds: 10,
  max_retries: 2,
  dedup_window_seconds: 300,
})

test("invalid saved configuration requires explicit replacement", () => {
  const draft = notificationDraft({ ...config(), needs_reset: true })
  assert.equal(notificationValidation(draft), "reset_required")
  assert.equal(notificationPayload(draft).reset_invalid, undefined)
  assert.equal(notificationPayload(draft).needs_reset, undefined)
  draft.resetInvalid = true
  assert.equal(notificationValidation(draft), undefined)
  assert.equal(notificationPayload(draft).reset_invalid, true)
})

test("secret omission, replacement and explicit clearing", () => {
  const draft = notificationDraft(config())
  assert.deepEqual(notificationPayload(draft).apprise, {
    endpoint: config().apprise.endpoint,
  })
  draft.urls = "tgram://first discord://second"
  draft.token = "new-token"
  assert.deepEqual(notificationPayload(draft).apprise.urls, [
    "tgram://first",
    "discord://second",
  ])
  assert.equal(notificationPayload(draft).apprise.bearer_token, "new-token")
  draft.clearUrls = true
  draft.clearToken = true
  assert.deepEqual(notificationPayload(draft).apprise, {
    endpoint: config().apprise.endpoint,
    urls: [],
    bearer_token: "",
  })
  assert.equal(notificationValidation(draft, true), "incomplete_channel")
})

test("draft validation rejects credential URLs and unsafe numeric bounds", () => {
  for (const endpoint of [
    "https://user:secret@host/notify/",
    "https://host/notify/?token=x",
    "https://host/notify/#x",
    "https://host/notify/?",
    "file:///notify/",
    "not-a-url",
  ]) {
    const draft = notificationDraft(config())
    draft.config.apprise.endpoint = endpoint
    assert.equal(notificationValidation(draft), "invalid_endpoint")
  }
  const draft = notificationDraft(config())
  draft.config.max_retries = 4
  assert.equal(notificationValidation(draft), "invalid_limits")
  draft.config.max_retries = 2
  draft.config.apprise.endpoint = ""
  assert.equal(notificationValidation(draft), undefined)
  assert.equal(notificationValidation(draft, true), "incomplete_channel")
})

test("saved config snapshots remain independent", () => {
  const saved = config()
  const draft = notificationDraft(saved)
  draft.config.task_types.push("copy")
  draft.config.events["task.failed"] = false
  assert.deepEqual(saved.task_types, ["server_download"])
  assert.equal(saved.events["task.failed"], true)
  assert.equal(notificationTestPending({ status: "queued" }), true)
  assert.equal(notificationTestPending({ status: "failed" }), false)
})

test("client preserves authorization and never exposes upstream errors", async () => {
  let captured
  const client = notificationClient(
    "/prefix",
    () => "admin-token",
    async (url, init) => {
      captured = { url, init }
      return new Response(JSON.stringify({ code: 200, data: config() }))
    },
  )
  await client.save(
    notificationPayload(notificationDraft(config())),
    new AbortController().signal,
  )
  assert.equal(captured.url, "/prefix/api/admin/notification/config")
  assert.equal(captured.init.headers.Authorization, "admin-token")
  assert.equal(captured.init.redirect, "error")
  const broken = notificationClient(
    "",
    () => "",
    async () => {
      throw new Error("secret-token-raw-request")
    },
  )
  await assert.rejects(broken.load(new AbortController().signal), {
    message: "request_failed",
  })
})
