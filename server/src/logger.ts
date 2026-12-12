import en from '../../shared/resources/en.json' with { type: 'json' };
import { safeError } from './errors.js';

export type LogLevel = 'info' | 'error';
type Event = keyof typeof en.events;
type Metrics = { port?: number; version?: number; applied?: number; inserted?: number };

export function createLogger(level: LogLevel, write: (line: string) => void = console.log) {
  return {
    info(code: Event, metrics: Metrics = {}) {
      if (level !== 'info') return;
      const { port, version, applied, inserted } = metrics;
      write(JSON.stringify({
        time: new Date().toISOString(), level, code, message: en.events[code],
        port, version, applied, inserted,
      }));
    },
    error(error: unknown) {
      write(JSON.stringify({
        time: new Date().toISOString(), level: 'error', ...safeError(error),
      }));
    },
  };
}

export type Logger = ReturnType<typeof createLogger>;
