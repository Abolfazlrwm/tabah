/**
 * Achievement display text: localized names, and descriptions in every
 * language. Definitions (achievements.ts) keep only logic plus the English
 * name, which the service worker needs for notifications. The locale is
 * passed explicitly (not read from the i18n module) so the worker never
 * pulls the UI dictionaries into its bundle.
 */

import type { AchievementDef } from '../types';
import type { Locale } from '../../i18n/units';

// Names and descriptions are separate tables so the service worker, which
// only needs names for notifications, never bundles the descriptions.
const FA_NAMES: Record<string, string> = {
  'first-steps': 'قدم اول',
  'digital-survivor': 'بازمانده‌ی دیجیتال',
  'youtube-employee': 'کارمند نمونه‌ی یوتیوب',
  'touch-grass': 'برو یه هوایی بخور',
  'scroll-legend': 'اسطوره‌ی اسکرول',
  'focus-master': 'استاد تمرکز',
  'night-owl': 'جغد شب',
  'early-bird': 'چرا بیداری؟',
  'the-balancer': 'استاد تعادل',
  'streak-7': 'ثابت‌قدم',
  marathoner: 'ماراتن‌باز',
  'tab-sommelier': 'تب‌شناس حرفه‌ای',
};

const EN_DESCRIPTIONS: Record<string, string> = {
  'first-steps': 'Track your very first day. Everyone starts somewhere.',
  'digital-survivor': 'Complete seven tracked days. The internet did not win.',
  'youtube-employee': 'Log 5 hours on YouTube in a single day. Unpaid, presumably.',
  'touch-grass': 'Spend less time online today than yesterday. Photosynthesis counts.',
  'scroll-legend': 'Visit the same site 50 times in one day. Are you okay?',
  'focus-master': 'Keep a day under 2 hours with 5 sites or fewer. Laser mode.',
  'night-owl': 'Still browsing at 1–4 AM. The owl is disappointed in both of you.',
  'early-bird': 'Start your day between 4 and 6 AM. Coffee is not a personality.',
  'the-balancer': 'Spend 2+ hours in a day with no site over 40% of it. Renaissance person.',
  'streak-7': 'Keep a 7-day tracking streak. Ritual unlocked.',
  marathoner: 'Log 8+ hours in one day. We are not mad, just disappointed.',
  'tab-sommelier': 'Visit 15 different sites in a single day. A refined palate.',
};

const FA_DESCRIPTIONS: Record<string, string> = {
  'first-steps': 'اولین روزت را ثبت کن. همه از جایی شروع می‌کنند.',
  'digital-survivor': 'هفت روز ثبت‌شده را کامل کن. اینترنت این دور را نبرد.',
  'youtube-employee': 'در یک روز ۵ ساعت یوتیوب ببین. احتمالاً بدون حقوق.',
  'touch-grass': 'امروز کمتر از دیروز آنلاین باش. فتوسنتز هم حساب است.',
  'scroll-legend': 'در یک روز ۵۰ بار به یک سایت سر بزن. حالت خوب است؟',
  'focus-master': 'یک روز را زیر ۲ ساعت و با حداکثر ۵ سایت تمام کن. حالت لیزری.',
  'night-owl': 'ساعت ۱ تا ۴ بامداد هنوز در حال وب‌گردی. جغدمان از هر دوتایتان ناامید است.',
  'early-bird': 'روزت را بین ساعت ۴ تا ۶ صبح شروع کن. قهوه شخصیت حساب نمی‌شود.',
  'the-balancer': 'روزی بیش از ۲ ساعت آنلاین باش، بی‌آنکه هیچ سایتی بیش از ۴۰٪ آن را بگیرد.',
  'streak-7': 'هفت روز پیاپی ثبت شو. حالا دیگر عادت شده.',
  marathoner: 'در یک روز بیش از ۸ ساعت ثبت کن. عصبانی نیستیم، فقط ناامیدیم.',
  'tab-sommelier': 'در یک روز به ۱۵ سایت مختلف سر بزن. ذائقه‌ی خاصی داری.',
};

export function achievementName(def: AchievementDef, locale: Locale): string {
  return (locale === 'fa' && FA_NAMES[def.id]) || def.name;
}

export function achievementDescription(def: AchievementDef, locale: Locale): string {
  return (locale === 'fa' && FA_DESCRIPTIONS[def.id]) || EN_DESCRIPTIONS[def.id] || '';
}
