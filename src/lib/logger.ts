import type { LogLevel } from "@/types/database";

interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  event: string;
  message: string;
  context?: Record<string, unknown>;
}

/**
 * Logger estruturado para o backend e ações da aplicação.
 * Nunca registrar senhas, tokens, cookies ou chaves de API no contexto.
 */
export function logEvent(
  level: LogLevel,
  event: string,
  message: string,
  context?: Record<string, unknown>
): void {
  const entry: StructuredLogEntry = {
    timestamp: new Date().toISOString(),
    level,
    event,
    message,
    ...(context ? { context } : {}),
  };

  if (level === "error") {
    console.error(JSON.stringify(entry));
    return;
  }
  if (level === "warning") {
    console.warn(JSON.stringify(entry));
    return;
  }
  console.info(JSON.stringify(entry));
}
