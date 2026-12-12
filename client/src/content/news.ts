import type { ChangeDay } from './changelog';

/**
 * 寺院消息: the temple's own news, on the news boards by the walks (buildings/newsBoards.ts) and in the card they open
 * (ui/newsPanel.ts), a day at a time, newest first, in every language (English when one is missing), under the live
 * sessions to come (those come by themselves from the schedule: shared/rooms.ts, and those added with the admin key,
 * no push: scripts/sessions.mjs). Notices are posted the same way (POST /api/news). Empty for now: with
 * no sessions either, the boards say there's no news yet. Add a day at the top, e.g.
 *   { date: '2026-12-08', items: { en: ['Bodhi Day: chanting in 寶光明殿 at 8 pm.'], 'zh-Hant': ['成道日：晚上八點於寶光明殿共修。'] } },
 */
export const TEMPLE_NEWS: ChangeDay[] = [];
