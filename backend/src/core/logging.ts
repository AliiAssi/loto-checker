export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  child(scope: string): Logger;
}

/** Never log images, tokens or secrets: any field whose name matches is replaced. */
const SENSITIVE_KEY = /image|base64|token|authorization|secret|password|api_?key|cookie/i;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : redact(v, depth + 1);
  }
  return out;
}

export type LogSink = (line: string, level: LogLevel) => void;

const consoleSink: LogSink = (line, level) => {
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
};

/** One JSON line per event, which `wrangler tail` and the Workers dashboard show as-is. */
export function createLogger(scope: string, sink: LogSink = consoleSink): Logger {
  const write = (level: LogLevel, message: string, fields?: LogFields) => {
    const entry = { level, scope, message, ...(fields ? (redact(fields) as LogFields) : {}) };
    sink(JSON.stringify(entry), level);
  };
  return {
    debug: (m, f) => write('debug', m, f),
    info: (m, f) => write('info', m, f),
    warn: (m, f) => write('warn', m, f),
    error: (m, f) => write('error', m, f),
    child: (child) => createLogger(`${scope}.${child}`, sink),
  };
}
