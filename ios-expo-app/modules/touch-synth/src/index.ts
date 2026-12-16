import { requireOptionalNativeModule } from 'expo-modules-core';

export interface TouchSynthNativeModule {
  isAvailable(): boolean;
  getRuntimeDiagnostics(): Record<string, boolean>;
  tap(
    x: number,
    y: number,
    durationMs?: number,
    deliveryOptions?: number
  ): Promise<boolean>;
}

const NativeTouchSynth =
  requireOptionalNativeModule<TouchSynthNativeModule>('TouchSynth');

/**
 * Bitmask constants matching TSDeliveryOptions in TouchSynth.h.
 * Pass 0 (or omit) to use TSDeliveryAll (0x7F).
 */
export const TS_DELIVERY = {
  ALL: 0x7f,
  SEND_EVENT_ONLY: 1 << 0,
  SEND_EVENT_NO_DIRECT: 0x7f & ~(1 << 1),
} as const;

export function isTouchSynthAvailable(): boolean {
  try {
    return Boolean(NativeTouchSynth?.isAvailable?.());
  } catch {
    return false;
  }
}

export function getTouchSynthDiagnostics(): Record<string, boolean> | null {
  try {
    if (!NativeTouchSynth?.getRuntimeDiagnostics) return null;
    return NativeTouchSynth.getRuntimeDiagnostics();
  } catch {
    return null;
  }
}

export async function synthTap(
  x: number,
  y: number,
  durationMs = 55,
  deliveryOptions = 0
): Promise<{ ok: boolean; error?: string }> {
  if (!NativeTouchSynth?.tap) {
    return {
      ok: false,
      error: 'Native module TouchSynth is not linked in this build',
    };
  }
  try {
    const finished = await NativeTouchSynth.tap(x, y, durationMs, deliveryOptions);
    return { ok: Boolean(finished) };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

export default {
  isAvailable: isTouchSynthAvailable,
  getRuntimeDiagnostics: getTouchSynthDiagnostics,
  tap: synthTap,
  TS_DELIVERY,
};
