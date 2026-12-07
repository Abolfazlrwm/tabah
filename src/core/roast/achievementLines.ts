/**
 * The one-line celebration for each achievement, per language. Shared by
 * the UI and the service worker (notifications), so it carries only these
 * lines — never the full roast pools or UI dictionaries.
 */

import type { Locale } from '../../i18n/units';

const EN: Record<string, string> = {
  'first-steps': 'First Steps! Tiny legs, giant internet. Welcome aboard.',
  'digital-survivor':
    'Digital Survivor! Seven days tracked. The stats can now judge you with context.',
  'youtube-employee': 'YouTube Employee of the Month! HR would like a word. And five hours back.',
  'touch-grass':
    'TOUCH GRASS UNLOCKED! You used less internet than yesterday. Photosynthesis pending.',
  'scroll-legend': 'Scroll Legend! 50 visits to one site. The scroll bar fears you now.',
  'focus-master': 'Focus Master! Under 2 hours and 5 sites. The discipline is showing off.',
  'night-owl': 'Night Owl! 1–4 AM browsing. The moon appreciates the company.',
  'early-bird': 'Up before 6 AM?! The worms are not ready for you.',
  'the-balancer': 'The Balancer! No site above 40%. A renaissance browser walks among us.',
  'streak-7': '7-day streak! Consistency unlocked. The graph is officially smug.',
  marathoner: '8+ hours in a day. We are not mad. We are taking notes. For a documentary.',
  'tab-sommelier':
    'Tab Sommelier! 15 distinct sites in one day. A refined palate of procrastination.',
};

const FA: Record<string, string> = {
  'first-steps': 'قدم اول! پاهای کوچک، اینترنت بزرگ. خوش اومدی.',
  'digital-survivor':
    'بازمانده‌ی دیجیتال! هفت روز ثبت شد. حالا آمار می‌تونه با پشتوانه قضاوتت کنه.',
  'youtube-employee':
    'کارمند نمونه‌ی ماه یوتیوب! منابع انسانی می‌خواد باهات حرف بزنه. پنج ساعتش رو هم پس بده.',
  'touch-grass': 'برو یه هوایی بخور! امروز کمتر از دیروز آنلاین بودی. فتوسنتز در راهه.',
  'scroll-legend': 'اسطوره‌ی اسکرول! ۵۰ بار به یک سایت سر زدی. نوار اسکرول ازت می‌ترسه.',
  'focus-master': 'استاد تمرکز! زیر ۲ ساعت و حداکثر ۵ سایت. داری پز انضباط می‌دی.',
  'night-owl': 'جغد شب! وب‌گردی بین ۱ تا ۴ بامداد. ماه از هم‌صحبتیت ممنونه.',
  'early-bird': 'قبل از ۶ صبح؟! هنوز خروس‌ها هم بیدار نشدن.',
  'the-balancer':
    'استاد تعادل! هیچ سایتی بیشتر از ۴۰٪ وقتت رو نگرفت. یه آدم رنسانسی بین ما راه می‌ره.',
  'streak-7': 'هفت روز پیاپی! نمودار رسماً از خودش راضیه.',
  marathoner: 'بیش از ۸ ساعت در یک روز. عصبانی نیستیم. داریم یادداشت برمی‌داریم، برای یه مستند.',
  'tab-sommelier': 'تب‌شناس حرفه‌ای! ۱۵ سایت مختلف در یک روز. ذائقه‌ی ظریفی در وقت‌تلف‌کردن داری.',
};

const FALLBACK: Record<Locale, string> = {
  en: 'Achievement unlocked! The stats salute you.',
  fa: 'دستاورد باز شد! آمار بهت احترام نظامی می‌ذاره.',
};

export function achievementLine(id: string, locale: Locale = 'en'): string {
  const lines = locale === 'fa' ? FA : EN;
  return lines[id] ?? FALLBACK[locale];
}
