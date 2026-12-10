import * as THREE from 'three';
import { NEWS_BOARDS } from '../config/layout';
import { LIVE_SESSIONS } from '../../../shared/rooms';
import { announcementsNow, announcementTitle, announcementWhen, announcementWhere, onAnnouncements, refreshAnnouncements } from '../content/announcements';
import { TEMPLE_NEWS } from '../content/news';
import { sessionLines } from '../content/sessionNews';
import type { WorldContext } from '../core/context';
import { canvasTexture } from '../core/textures';
import { getLocale, inscription, onLocaleChange, t } from '../i18n';
import { pavilionBoard } from './pavilionBoard';

const W = 2.6, H = 1.7, FOOT = 0.95; // the paper (m), its foot this far up
const TW = 1024, TH = Math.round((TW * H) / W); // its canvas (one for all the boards: they say the same)
/** Chinese and Japanese in the Chinese serif; the rest in a Latin one first (the Chinese face's quotes and apostrophes are full-width), the Chinese one after it for a hall's name in Chinese. */
const fontFor = (lang: string) => (/^(zh|ja)/.test(lang) ? '"Noto Serif TC", "Songti TC", Georgia, serif' : 'Georgia, "Noto Serif TC", "Songti TC", serif');

/** `text` broken into lines no wider than `max` (at the canvas's current font), between words (Thai and Chinese have no spaces: the browser's word breaker finds them). */
function wrap(g: CanvasRenderingContext2D, text: string, max: number, lang: string): string[] {
  const words = typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter(lang, { granularity: 'word' }).segment(text), (s) => s.segment) : (text.match(/\S+\s*|\s+/g) ?? []) /* (no lookbehind: a syntax error that stops the whole game loading on iOS before 16.4) */;
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if (line && g.measureText(line + w).width > max) lines.push(line.trimEnd()), (line = w.trimStart());
    else line += w;
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

/** Washi: warm paper, its fibres, its edges a touch darker. */
function washi(g: CanvasRenderingContext2D) {
  g.fillStyle = '#f5ecd8';
  g.fillRect(0, 0, TW, TH);
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1400; i++) {
    const x = rnd() * TW, y = rnd() * TH, a = rnd() * Math.PI, l = 6 + rnd() * 22;
    g.strokeStyle = rnd() < 0.5 ? 'rgba(120,96,60,0.07)' : 'rgba(255,255,255,0.22)';
    g.lineWidth = 0.6 + rnd();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  const vg = g.createRadialGradient(TW / 2, TH / 2, TH * 0.2, TW / 2, TH / 2, TH * 0.85);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(110,80,40,0.16)');
  g.fillStyle = vg;
  g.fillRect(0, 0, TW, TH);
}

/** A faint dharma wheel, for the empty paper. */
function wheel(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  g.strokeStyle = g.fillStyle = 'rgba(176,126,34,0.22)';
  g.lineWidth = r * 0.07;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(cx, cy, r * 0.22, 0, Math.PI * 2); g.stroke();
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r * 0.22, cy + Math.sin(a) * r * 0.22); g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.stroke();
    g.beginPath(); g.arc(cx + Math.cos(a) * r * 1.13, cy + Math.sin(a) * r * 1.13, r * 0.06, 0, Math.PI * 2); g.fill();
  }
}

/** The paper: the notices posted by hand (each its time and hall), the live sessions to come (how to join under them), then the temple's news, newest day first, as much as
 * fits; while there's neither, the wheel and "no news yet". */
function paint(g: CanvasRenderingContext2D) {
  const lang = getLocale(), FONT = fontFor(lang), pad = 56, live = sessionLines(), notes = announcementsNow();
  washi(g);
  if (!TEMPLE_NEWS.length && !live.length && !notes.length) {
    wheel(g, TW / 2, TH * 0.44, TH * 0.2);
    g.fillStyle = 'rgba(70,46,26,0.55)';
    g.font = `500 ${Math.round(TH * 0.075)}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(t('news.empty'), TW / 2, TH * 0.78);
    return;
  }
  const fmt = new Intl.DateTimeFormat(lang, { month: 'long', day: 'numeric', timeZone: 'UTC' });
  const blocks: { head: string; items: string[]; note?: string }[] = [
    ...notes.map((a) => ({ head: announcementTitle(a, lang), items: [...announcementWhen(a, lang), announcementWhere(a)].filter(Boolean) })),
    ...(live.length ? [{ head: t('news.sessions'), items: live, note: t('news.sessionsNote') }] : []),
    ...TEMPLE_NEWS.map((d) => { const [yr, m, day] = d.date.split('-').map(Number); return { head: fmt.format(Date.UTC(yr, m - 1, day)), items: d.items[lang] ?? d.items.en }; }),
  ];
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  const size = 32, lh = Math.round(size * 1.38), bottom = TH - 36;
  let y = 76;
  for (const b of blocks) {
    if (y + lh > bottom) break;
    g.fillStyle = '#8a2a1e';
    g.font = `700 38px ${FONT}`;
    for (const l of wrap(g, b.head, TW - 2 * pad, lang)) g.fillText(l, pad, y), (y += lh + 6); // (a notice's title may run to two lines)
    g.font = `${size}px ${FONT}`;
    for (const item of b.items) {
      const lines = wrap(g, item, TW - 2 * pad - 34, lang);
      if (y + (lines.length - 1) * lh > bottom) { // (it doesn't fit whole: as much as does, and an ellipsis)
        const room = Math.floor((bottom - y) / lh) + 1;
        if (room < 1) break;
        lines.splice(room);
        lines[room - 1] = lines[room - 1].replace(/\s*\S{0,2}$/, '') + '…';
      }
      g.fillStyle = '#b07e22';
      g.fillText('•', pad, y);
      g.fillStyle = '#2a1a10';
      for (const l of lines) g.fillText(l, pad + 34, y), (y += lh);
      y += 8;
      if (y > bottom) break;
    }
    if (b.note && y + 30 < bottom) { // (how to join: smaller, quieter)
      g.font = `26px ${FONT}`;
      g.fillStyle = 'rgba(70,46,26,0.7)';
      for (const l of wrap(g, b.note, TW - 2 * pad, lang)) { if (y > bottom) break; g.fillText(l, pad, y); y += 36; }
    }
    y += 22;
  }
}

/**
 * 寺院消息 boards by the walks (config/layout.ts NEWS_BOARDS): a 公告亭 (buildings/pavilionBoard.ts) with the title on its
 * plaque and on washi the live sessions to come (content/sessionNews.ts) and the temple's news (content/news.ts; while
 * there's neither, the paper says so); walk up and press E (or
 * tap) to read all of it (ui/newsPanel.ts). One paper and one plaque lettering for all of them, drawn again when the
 * language changes. Ten boards; on all devices and graphics levels.
 */
export function buildNewsBoards(ctx: WorldContext, openNews: () => void) {
  const paper = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const draw = () => {
    paper.map?.dispose();
    paper.map = canvasTexture(TW, TH, paint);
    paper.map.anisotropy = 4;
    paper.needsUpdate = true;
  };
  draw();
  onLocaleChange(draw);
  void document.fonts?.ready.then(draw); // (drawn before the web font is in, it would keep the fallback face)
  void refreshAnnouncements(0);
  onAnnouncements(draw); // (a notice posted, changed or taken down)
  setInterval(() => {
    void refreshAnnouncements(0);
    if (LIVE_SESSIONS.length || announcementsNow().length) draw(); // (a session or an event that's over drops off the paper)
  }, 10 * 60_000);
  const proto = pavilionBoard(new THREE.Mesh(new THREE.PlaneGeometry(W, H), paper), W, H, FOOT, () => inscription(t('news.title')));

  NEWS_BOARDS.forEach((b, i) => {
    const g = proto.clone();
    g.position.set(b.x, ctx.ground.heightAt(b.x, b.z), b.z);
    g.rotation.y = b.yaw;
    ctx.scene.add(g);
    const across = Math.abs(Math.sin(b.yaw)) > 0.5, span = W + 1.2; // (turned to face east or west: its width runs north-south)
    ctx.collisions.addBoxCentered(b.x, b.z, across ? 0.6 : span, across ? span : 0.6);
    ctx.interactions.add({ id: `news-board-${i}`, x: b.x + Math.sin(b.yaw) * 1.6, z: b.z + Math.cos(b.yaw) * 1.6, radius: 1.9, prompt: () => ({ text: t('prompt.readNews') }), onInteract: openNews });
  });
}
