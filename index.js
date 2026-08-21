const NAME = "Hanako API 稳定性增强插件";
const VERSION = "0.1.1";

const RETRYABLE = /overloaded|rate.?limit|too many requests|429|402|payment required|insufficient.?balance|insufficient_quota|500|502|503|504|529|service.?unavailable|server.?error|internal.?error|network.?error|connection.?error|connection.?refused|connection.?lost|other side closed|fetch failed|upstream.?connect|reset before headers|socket hang up|timed? out|timeout|terminated|websocket.?closed|websocket.?error|ended without|stream ended before message_stop|http2 request did not get a response|you can retry your request|try your request again|please retry your request/i;
const RETRYABLE_422 = /422.*(overload|capacity|temporarily unavailable|try again|retry)|(?:overload|capacity|temporarily unavailable|try again|retry).*(?:422|unprocessable)/i;
const NEVER_RETRY = /invalid|bad request|400|unauthorized|forbidden|401|403|not found|model.*(not found|does not exist)|unknown model|invalid.*(parameter|request|tool|argument)|validation|context window|context overflow|aborted|cancelled|canceled/i;
const MODEL_NOT_FOUND = /(?:找不到模型|model.*(?:not found|does not exist)|unknown model)/i;

function readState(ctx) {
  try {
    const values = ctx.config?.getAll?.() || {};
    return { enabled: values.enabled !== false, mode: values.mode === "infinite" ? "infinite" : "limited" };
  } catch {
    return { enabled: true, mode: "limited" };
  }
}

function isRetryableErrorText(text) {
  const value = String(text || "");
  if (!value || NEVER_RETRY.test(value)) return false;
  return RETRYABLE.test(value) || RETRYABLE_422.test(value) || /unknown error|empty response/i.test(value);
}

function errorText(event) {
  const candidates = [
    event?.message?.errorMessage,
    typeof event?.message === "string" ? event.message : null,
    event?.error?.message,
    event?.error?.errorMessage,
    event?.reason,
    event?.message?.error?.message,
  ];
  return candidates.filter(Boolean).map(String).join(" | ");
}

function log(ctx, level, message, details = {}) {
  const fn = ctx.log?.[level] || ctx.log?.info;
  const suffix = Object.keys(details).length ? ` ${JSON.stringify(details)}` : "";
  fn?.(`[${NAME} ${VERSION}] ${message}${suffix}`);
}

export default class ProviderRecoveryPlugin {
  constructor() {
    this.pending = new Map();
    this.retryCounts = new Map();
    this.toolStarted = new Set();
    this.unsubscribe = null;
  }

  async onload() {
    const ctx = this.ctx;
    if (typeof ctx.bus?.subscribe !== "function") {
      ctx.log.warn("provider-recovery: global EventBus subscribe unavailable");
      return;
    }
    this.unsubscribe = ctx.bus.subscribe((event, sessionPath) => {
      this.handleEvent(event, sessionPath).catch((error) => {
        log(ctx, "error", "事件处理失败 / Event handling failed / イベント処理に失敗", { error: error?.message || String(error) });
      });
    });
    log(ctx, "info", "全局监听器已挂载 / Global listener attached / グローバルリスナーを接続");
  }

  async handleEvent(event, emittedSessionPath) {
    const ctx = this.ctx;
    const type = event?.type;
    const sessionId = event?.sessionId || event?.sessionRef?.sessionId || null;
    const sessionPath = event?.sessionPath || emittedSessionPath || event?.sessionRef?.sessionPath || null;
    const locator = sessionId
      ? { sessionId, sessionRef: { sessionId, ...(sessionPath ? { sessionPath } : {}) } }
      : sessionPath ? { sessionPath } : null;
    if (!locator) return;
    const key = sessionId || sessionPath;

    if (type === "tool_execution_start" || type === "tool_execution_update") {
      this.toolStarted.add(key);
      return;
    }
    if (type === "session_status" && event.isStreaming === true) return;
    if (type !== "error" && type !== "session_status" && type !== "turn_end") return;

    if (type === "turn_end" && event.wasSuccessful === true) {
      this.retryCounts.delete(key);
      this.toolStarted.delete(key);
      return;
    }
    if (type === "session_status" && event.isStreaming !== false) return;

    const text = errorText(event);
    if (!isRetryableErrorText(text)) {
      if (text && (type === "error" || type === "turn_end")) {
        log(ctx, "info", MODEL_NOT_FOUND.test(text)
          ? "检测到模型不存在，按规则跳过重试 / Model not found; retry skipped / モデル未検出のため再試行をスキップ"
          : "检测到确定性错误，按规则跳过重试 / Deterministic error; retry skipped / 確定的エラーのため再試行をスキップ", { error: text.slice(0, 300) });
      }
      return;
    }

    const state = readState(ctx);
    if (!state.enabled) {
      log(ctx, "info", "自动重试已关闭 / Automatic retry disabled / 自動再試行は無効");
      return;
    }
    if (this.toolStarted.has(key)) {
      log(ctx, "warn", "工具已执行，跳过自动重放 / Tool already ran; automatic replay skipped / ツール実行済みのため自動再実行をスキップ");
      return;
    }
    if (this.pending.has(key)) return;

    const count = this.retryCounts.get(key) || 0;
    const max = state.mode === "infinite" ? Number.MAX_SAFE_INTEGER : 3;
    if (count >= max) {
      this.retryCounts.delete(key);
      return;
    }

    this.retryCounts.set(key, count + 1);
    const delay = state.mode === "infinite" ? 2000 : 2000 * 2 ** count;
    log(ctx, "info", "已安排自动续接 / Automatic continuation scheduled / 自動継続を予約", { attempt: count + 1, delayMs: delay, error: text.slice(0, 300) });
    const timer = setTimeout(async () => {
      this.pending.delete(key);
      if (!readState(ctx).enabled) return;
      try {
        await ctx.bus.request("session:send", { ...locator, text: "继续" });
        log(ctx, "info", "已发送自动续接 / Automatic continuation sent / 自動継続を送信", { attempt: count + 1 });
      } catch (error) {
        log(ctx, "warn", "自动续接请求失败 / Automatic continuation request failed / 自動継続リクエストに失敗", { error: error?.message || String(error) });
      }
    }, delay);
    timer.unref?.();
    this.pending.set(key, timer);
  }

  async onunload() {
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const timer of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
    this.retryCounts.clear();
    this.toolStarted.clear();
  }
}

export { isRetryableErrorText };
