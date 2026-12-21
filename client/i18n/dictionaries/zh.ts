import { fill } from './fill.js';

/** Chinese, which the application started in, and every key there is (shared/i18n/zh.json), filled when the file has been read (fill.ts). */
const chinese: Record<string, string> = {};
export default chinese;
export const chineseReady: Promise<void> =
  import('../../../shared/i18n/zh.json?dictionary').then(
    (m: { default: Record<string, string> }) => fill(chinese, m.default),
  );
