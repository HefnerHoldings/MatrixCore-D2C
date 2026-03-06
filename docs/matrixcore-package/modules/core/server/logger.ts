type LogLevel = "debug" | "info" | "warn" | "error";

interface LogEntry {
  level: LogLevel;
  tag: string;
  message: string;
  context?: Record<string, unknown>;
  timestamp: string;
}

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const MIN_LEVEL: LogLevel = (process.env.LOG_LEVEL as LogLevel) || "info";

function shouldLog(level: LogLevel): boolean {
  return LEVEL_PRIORITY[level] >= LEVEL_PRIORITY[MIN_LEVEL];
}

function formatEntry(entry: LogEntry): string {
  const time = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  const ctx = entry.context ? ` ${JSON.stringify(entry.context)}` : "";
  return `${time} [${entry.level.toUpperCase()}] [${entry.tag}] ${entry.message}${ctx}`;
}

function log(level: LogLevel, tag: string, message: string, context?: Record<string, unknown>) {
  if (!shouldLog(level)) return;

  const entry: LogEntry = {
    level,
    tag,
    message,
    context,
    timestamp: new Date().toISOString(),
  };

  const formatted = formatEntry(entry);

  switch (level) {
    case "error":
      console.error(formatted);
      break;
    case "warn":
      console.warn(formatted);
      break;
    default:
      console.log(formatted);
  }
}

export const logger = {
  debug: (tag: string, message: string, context?: Record<string, unknown>) =>
    log("debug", tag, message, context),
  info: (tag: string, message: string, context?: Record<string, unknown>) =>
    log("info", tag, message, context),
  warn: (tag: string, message: string, context?: Record<string, unknown>) =>
    log("warn", tag, message, context),
  error: (tag: string, message: string, context?: Record<string, unknown>) =>
    log("error", tag, message, context),
};
