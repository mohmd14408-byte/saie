/** In-memory diagnostic log shown inside the app. Never put CV data, answers, phone or email here. */
export interface DebugEntry {
  time: string;
  tag: string;
  message: string;
}

let entries: DebugEntry[] = [];
const listeners = new Set<() => void>();

export function debugLog(tag: string, message: string, data?: unknown): void {
  let extra = '';
  if (data !== undefined) {
    try {
      extra = ' ' + JSON.stringify(data);
    } catch {
      extra = ' [unserializable]';
    }
  }
  const time = new Date().toISOString().slice(11, 23);
  entries = [...entries.slice(-399), { time, tag, message: (message + extra).slice(0, 700) }];
  listeners.forEach((fn) => fn());
}

export const getDebugEntries = (): DebugEntry[] => entries;

export function clearDebugLog(): void {
  entries = [];
  listeners.forEach((fn) => fn());
}

export function subscribeDebugLog(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export const formatDebugLog = (): string =>
  entries.map((e) => `${e.time} [${e.tag}] ${e.message}`).join('\n');
