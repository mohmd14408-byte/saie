import { I18nManager } from 'react-native';

/**
 * Forces Arabic RTL layout once on first boot.
 * Note: On iOS, changing I18nManager.forceRTL takes effect on the next app reload.
 */
export function ensureArabicRtl(): boolean {
  if (!I18nManager.isRTL) {
    I18nManager.allowRTL(true);
    I18nManager.forceRTL(true);
    return true;
  }
  return false;
}
