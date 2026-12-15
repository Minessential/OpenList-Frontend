import {
  Box,
  Button,
  Checkbox,
  FormControl,
  FormHelperText,
  FormLabel,
  Heading,
  HStack,
  Input,
  SimpleGrid,
  Switch,
  Text,
  VStack,
} from "@hope-ui/solid"
import {
  For,
  Show,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js"
import { useManageTitle, useT } from "~/hooks"
import { api } from "~/utils/config"
import {
  notificationClient,
  notificationDraft,
  notificationEvents,
  notificationPayload,
  notificationTaskTypes,
  notificationTestPending,
  notificationValidation,
} from "~/utils/notification"
import type {
  NotificationConfig,
  NotificationDraft,
  NotificationTestResult,
} from "~/types/notification"

const Notifications = () => {
  const t = useT()
  useManageTitle("manage.sidemenu.notifications")
  const text = (key: string, fallback: string) =>
    t(`settings.notifications.${key}`, undefined, fallback)
  const client = notificationClient(
    api,
    () => localStorage.getItem("token") || "",
  )
  const controller = new AbortController()
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const [draft, setDraft] = createSignal<NotificationDraft>()
  const [saved, setSaved] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [notice, setNotice] = createSignal("")
  const [failed, setFailed] = createSignal(false)
  const [result, setResult] = createSignal<NotificationTestResult>()
  const pending = () => notificationTestPending(result())
  const dirty = createMemo(
    () =>
      !!draft() && JSON.stringify(notificationPayload(draft()!)) !== saved(),
  )
  const apply = (config: NotificationConfig) => {
    const form = notificationDraft(config)
    setDraft(form)
    setSaved(JSON.stringify(notificationPayload(form)))
  }
  const update = (changes: Partial<NotificationDraft>) =>
    setDraft((value) => (value ? { ...value, ...changes } : value))
  const settings = (changes: Partial<NotificationConfig>) =>
    update({ config: { ...draft()!.config, ...changes } })
  const errorText = (code: string) => {
    const defaults: Record<string, string> = {
      reset_required:
        "Confirm replacement of the invalid configuration before saving.",
      invalid_endpoint:
        "Use an HTTP(S) address ending in /notify/, without credentials, query parameters or a fragment.",
      invalid_limits:
        "Check timeout (1–60), retries (0–3) and duplicate window (10–86400).",
      incomplete_channel:
        "Enter an Apprise endpoint and at least one notification URL.",
      invalid_token: "The token cannot contain line breaks.",
      unauthorized: "Administrator sign-in is required.",
      test_expired: "This test result has expired. Send a new test.",
      rate_limited:
        "Wait for the current test to finish and at least 10 seconds before testing again.",
      busy: "The notification queue is busy. Try again later.",
      request_failed:
        "The request failed. Check your connection and configuration.",
    }
    return text(`errors.${code}`, defaults[code] || defaults.request_failed)
  }
  const report = (error: unknown) => {
    if (disposed) return
    setFailed(true)
    setNotice(
      errorText(error instanceof Error ? error.message : "request_failed"),
    )
  }
  const load = async () => {
    setBusy(true)
    try {
      const config = await client.load(controller.signal)
      if (!disposed) apply(config)
    } catch (error) {
      report(error)
    } finally {
      if (!disposed) setBusy(false)
    }
  }
  const save = async () => {
    const form = draft()!
    const invalid = notificationValidation(form)
    if (invalid) {
      report(new Error(invalid))
      return
    }
    setBusy(true)
    setNotice("")
    try {
      const config = await client.save(
        notificationPayload(form),
        controller.signal,
      )
      if (!disposed) {
        apply(config)
        setFailed(false)
        setNotice(text("saved", "Notification settings saved."))
      }
    } catch (error) {
      report(error)
    } finally {
      if (!disposed) setBusy(false)
    }
  }
  const poll = async (id: string) => {
    try {
      const value = await client.status(id, controller.signal)
      if (disposed) return
      setResult(value)
      if (notificationTestPending(value))
        timer = setTimeout(() => void poll(id), 1000)
    } catch (error) {
      if (!disposed) {
        setResult(undefined)
        report(error)
      }
    }
  }
  const sendTest = async () => {
    if (dirty() || pending()) return
    const invalid = notificationValidation(draft()!, true)
    if (invalid) {
      report(new Error(invalid))
      return
    }
    setBusy(true)
    setNotice("")
    setResult(undefined)
    try {
      const value = await client.test(controller.signal)
      if (!disposed) {
        setResult(value)
        if (notificationTestPending(value))
          timer = setTimeout(() => void poll(value.id), 1000)
      }
    } catch (error) {
      report(error)
    } finally {
      if (!disposed) setBusy(false)
    }
  }
  onMount(() => void load())
  onCleanup(() => {
    disposed = true
    controller.abort()
    if (timer) clearTimeout(timer)
  })

  const eventLabel = (key: string) =>
    ({
      "task.succeeded": text("task_succeeded", "Task succeeded"),
      "task.failed": text("task_failed", "Task finally failed"),
      "storage.failed": text("storage_failed", "Storage mount failed"),
      "storage.recovered": text("storage_recovered", "Storage recovered"),
    })[key] || key
  const statusText = () =>
    ({
      queued: text("queued", "Test queued."),
      sending: text("sending", "Sending test…"),
      succeeded: text(
        "succeeded",
        "Apprise reported success. Check the receiving channel for the message.",
      ),
      failed: text(
        "failed",
        "Test delivery failed. Check the endpoint, credentials and receiving channel.",
      ),
    })[result()?.status || "queued"]

  return (
    <VStack alignItems="stretch" spacing="$4" w="$full" maxW="$4xl">
      <Heading size="xl">{text("title", "Notifications")}</Heading>
      <Text color="$neutral11">
        {text(
          "description",
          "Send task and storage events through Apprise. Settings apply after saving.",
        )}
      </Text>
      <Show when={notice()}>
        <Text role="status" color={failed() ? "$danger11" : "$success11"}>
          {notice()}
        </Text>
      </Show>
      <Show
        when={draft()}
        fallback={
          <Button loading={busy()} onClick={load}>
            {text("reload", "Load settings")}
          </Button>
        }
      >
        <fieldset
          disabled={busy() || pending()}
          style={{
            border: "none",
            padding: "0",
            margin: "0",
            "min-width": "0",
          }}
        >
          <VStack alignItems="stretch" spacing="$4">
            <Show when={draft()!.config.needs_reset}>
              <Text color="$danger11">
                {text(
                  "reset_help",
                  "The saved configuration is invalid or unsupported. Replacing it discards its saved credentials. Enter the channel settings again.",
                )}
              </Text>
              <Checkbox
                checked={!!draft()!.resetInvalid}
                onChange={(e) =>
                  update({ resetInvalid: e.currentTarget.checked })
                }
              >
                {text(
                  "reset_invalid",
                  "Replace invalid configuration when saving",
                )}
              </Checkbox>
            </Show>
            <HStack justifyContent="space-between">
              <Text as="label" for="notifications-enabled">
                {text("enabled", "Enable notifications")}
              </Text>
              <Switch
                id="notifications-enabled"
                checked={draft()!.config.enabled}
                onChange={(e) => settings({ enabled: e.currentTarget.checked })}
              />
            </HStack>
            <Box p="$4" border="1px solid $neutral6" borderRadius="$lg">
              <Heading size="lg" mb="$3">
                Apprise
              </Heading>
              <VStack alignItems="stretch" spacing="$3">
                <FormControl>
                  <FormLabel for="notification-endpoint">
                    {text("endpoint", "API endpoint")}
                  </FormLabel>
                  <Input
                    id="notification-endpoint"
                    type="url"
                    value={draft()!.config.apprise.endpoint}
                    placeholder="https://apprise.example/notify/"
                    onInput={(e) =>
                      settings({
                        apprise: {
                          ...draft()!.config.apprise,
                          endpoint: e.currentTarget.value,
                        },
                      })
                    }
                  />
                  <FormHelperText>
                    {text(
                      "endpoint_help",
                      "Use the stateless /notify/ endpoint. HTTPS certificates are verified.",
                    )}
                  </FormHelperText>
                </FormControl>
                <FormControl>
                  <FormLabel for="notification-urls">
                    {text("urls", "Notification URLs")}
                  </FormLabel>
                  <Input
                    id="notification-urls"
                    type="password"
                    autocomplete="new-password"
                    disabled={draft()!.clearUrls}
                    value={draft()!.urls}
                    placeholder={
                      draft()!.config.apprise.has_urls
                        ? text("configured", "Configured — leave blank to keep")
                        : ""
                    }
                    onInput={(e) => update({ urls: e.currentTarget.value })}
                  />
                  <FormHelperText>
                    {text(
                      "urls_help",
                      "Enter Apprise destination URLs separated by spaces. Saved destinations are never displayed.",
                    )}
                  </FormHelperText>
                  <Checkbox
                    mt="$2"
                    checked={draft()!.clearUrls}
                    onChange={(e) =>
                      update({ clearUrls: e.currentTarget.checked })
                    }
                  >
                    {text("clear_urls", "Clear saved destinations")}
                  </Checkbox>
                </FormControl>
                <FormControl>
                  <FormLabel for="notification-token">
                    {text("token", "Bearer token (optional)")}
                  </FormLabel>
                  <Input
                    id="notification-token"
                    type="password"
                    autocomplete="new-password"
                    disabled={draft()!.clearToken}
                    value={draft()!.token}
                    placeholder={
                      draft()!.config.apprise.has_bearer_token
                        ? text("configured", "Configured — leave blank to keep")
                        : ""
                    }
                    onInput={(e) => update({ token: e.currentTarget.value })}
                  />
                  <Checkbox
                    mt="$2"
                    checked={draft()!.clearToken}
                    onChange={(e) =>
                      update({ clearToken: e.currentTarget.checked })
                    }
                  >
                    {text("clear_token", "Clear saved token")}
                  </Checkbox>
                </FormControl>
              </VStack>
            </Box>
            <Box>
              <Heading size="lg" mb="$2">
                {text("events", "Events")}
              </Heading>
              <SimpleGrid columns={{ "@initial": 1, "@sm": 2 }} gap="$3">
                <For each={notificationEvents}>
                  {(key) => (
                    <Checkbox
                      checked={draft()!.config.events[key]}
                      onChange={(e) =>
                        settings({
                          events: {
                            ...draft()!.config.events,
                            [key]: e.currentTarget.checked,
                          },
                        })
                      }
                    >
                      {eventLabel(key)}
                    </Checkbox>
                  )}
                </For>
              </SimpleGrid>
              <Text fontSize="$sm" color="$neutral11" mt="$2">
                {text(
                  "events_help",
                  "Automatic retries are silent until the task finally fails. Paused and canceled tasks do not send failure notifications.",
                )}
              </Text>
            </Box>
            <Box>
              <Heading size="lg" mb="$2">
                {text("task_types", "Task types")}
              </Heading>
              <SimpleGrid columns={{ "@initial": 1, "@sm": 2 }} gap="$3">
                <For each={notificationTaskTypes}>
                  {(type) => (
                    <Checkbox
                      checked={draft()!.config.task_types.includes(type)}
                      onChange={(e) =>
                        settings({
                          task_types: e.currentTarget.checked
                            ? [...draft()!.config.task_types, type]
                            : draft()!.config.task_types.filter(
                                (v) => v !== type,
                              ),
                        })
                      }
                    >
                      {t(`tasks.${type}`)}
                    </Checkbox>
                  )}
                </For>
              </SimpleGrid>
            </Box>
            <SimpleGrid columns={{ "@initial": 1, "@sm": 3 }} gap="$3">
              <FormControl>
                <FormLabel for="notify-timeout">
                  {text("timeout", "Request timeout (seconds)")}
                </FormLabel>
                <Input
                  id="notify-timeout"
                  type="number"
                  min={1}
                  max={60}
                  value={draft()!.config.timeout_seconds}
                  onInput={(e) =>
                    settings({ timeout_seconds: Number(e.currentTarget.value) })
                  }
                />
              </FormControl>
              <FormControl>
                <FormLabel for="notify-retries">
                  {text("retries", "Additional attempts")}
                </FormLabel>
                <Input
                  id="notify-retries"
                  type="number"
                  min={0}
                  max={3}
                  value={draft()!.config.max_retries}
                  onInput={(e) =>
                    settings({ max_retries: Number(e.currentTarget.value) })
                  }
                />
              </FormControl>
              <FormControl>
                <FormLabel for="notify-dedup">
                  {text("dedup", "Duplicate window (seconds)")}
                </FormLabel>
                <Input
                  id="notify-dedup"
                  type="number"
                  min={10}
                  max={86400}
                  value={draft()!.config.dedup_window_seconds}
                  onInput={(e) =>
                    settings({
                      dedup_window_seconds: Number(e.currentTarget.value),
                    })
                  }
                />
              </FormControl>
            </SimpleGrid>
          </VStack>
        </fieldset>
        <HStack spacing="$3" flexWrap="wrap">
          <Button
            colorScheme="accent"
            onClick={save}
            loading={busy()}
            disabled={!dirty() || pending()}
          >
            {text("save", "Save settings")}
          </Button>
          <Button
            onClick={sendTest}
            disabled={
              busy() ||
              dirty() ||
              pending() ||
              !!notificationValidation(draft()!, true)
            }
            loading={pending()}
          >
            {text("test", "Send test")}
          </Button>
        </HStack>
        <Text fontSize="$sm" color="$neutral11">
          {dirty()
            ? text("save_first", "Save changes before sending a test.")
            : text(
                "test_help",
                "Tests use saved settings and can be sent while notifications are disabled.",
              )}
        </Text>
        <Show when={result()}>
          <Text
            role="status"
            color={result()?.status === "failed" ? "$danger11" : "$neutral12"}
          >
            {statusText()}
          </Text>
        </Show>
      </Show>
    </VStack>
  )
}

export default Notifications
