import type { ProfileInfo } from '../../../shared/protocol';
import { settings } from '../config/settings';
import { t, type I18nKey } from '../i18n';
import { apiFetch } from '../net/apiOrigin';
import { account } from './account';
import { h } from './dom';

/**
 * The start page's Profile (signed in): your merit and where it came from, where your lamps are lit (a map of the ten
 * halls, laid out as on the temple map: south-up, east on the left), and how many prayer flags you have hanging.
 */

/** The halls as the temple map shows them: south at the top, east on the left. null: the great stupa, a landmark. */
const MAP: (string | null)[][] = [
  [' ', 'baosheng', ' '],
  ['xukongzang', 'wenshu', 'dizang'],
  ['dongmi', null, 'zangmi'],
  ['caishen', 'yangsheng', 'guanyin'],
  [' ', 'chengjiu', 'shilun'],
];
/** What game.ts counts (`count.<what>`), in the Profile's order: prayer wheels and great wheels turned, laps of the
 * stupa, fruit, flowers and water offered, prayers for others' lamps, lamps lit. */
const COUNTS = ['wheel', 'greatWheel', 'lap', 'fruit', 'flower', 'water', 'perfume', 'prayer', 'lamp'];
/** Merit sources, as game.ts tallies them (`merit.<source>`). */
const SOURCES = ['flag', 'greatWheel', 'wheel', 'circuit', 'prostration', 'incense', 'water', 'perfume', 'fruit', 'flower', 'deer', 'bell', 'bowl', 'blessing', 'garden'];

let open: HTMLElement | null = null;
const dateOf = (ms: number) => new Date(ms).toLocaleDateString();

export function openProfile() {
  open?.remove();
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    if (open === overlay) open = null;
  };
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  const body = h('div', { class: 'profile-body' }, h('div', { class: 'profile-note', i18n: 'profile.loading' }));
  const closeBtn = h('button', { class: 'pill-btn', type: 'button', i18n: 'wish.close', onclick: close });
  const card = h('div', { class: 'wish-card account-card profile-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'profile-title' },
    h('div', { class: 'wish-heading', id: 'profile-title', i18n: 'profile.title' }),
    body,
    h('div', { class: 'wish-actions' }, closeBtn),
  );
  const overlay = h('div', { class: 'wish-overlay account-overlay', onclick: (e: MouseEvent) => e.target === overlay && close() }, card);
  open = overlay;
  (document.getElementById('ui') ?? document.body).append(overlay);
  closeBtn.focus({ preventScroll: true });
  void apiFetch('/api/profile')
    .then((r) => (r.ok ? (r.json() as Promise<ProfileInfo>) : Promise.reject(new Error(String(r.status)))))
    .then((p) => overlay.isConnected && body.replaceChildren(...render(p)))
    .catch(() => overlay.isConnected && body.replaceChildren(h('div', { class: 'profile-note', role: 'alert' }, t('profile.error'))));
}

function render(p: ProfileInfo): Node[] {
  return [meritBlock(), countsBlock(), lampsBlock(p), flagsBlock(p)];
}

function meritBlock() {
  const total = settings.merit;
  const prog = account.current?.progress ?? {};
  const rows = SOURCES.map((s) => [s, prog[`merit.${s}`] ?? 0] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const tracked = Object.entries(prog).reduce((sum, [k, n]) => sum + (k.startsWith('merit.') ? n : 0), 0);
  const list: Node[] = rows.map(([s, n]) => row(t(`profile.src.${s}` as I18nKey), n));
  if (total > tracked) list.push(row(t('profile.earlier'), total - tracked, true)); // (merit from before the breakdown was kept)
  const spent = account.current?.spent ?? 0;
  if (spent > 0) list.push(row(t('profile.spent'), spent, true)); // (on seeds at the seed hut: what's left to spend is the total less this)
  return h('section', { class: 'profile-sec' },
    h('div', { class: 'profile-merit' }, h('span', { class: 'profile-merit-n' }, total.toLocaleString()), h('span', { class: 'profile-merit-l' }, t('profile.merit'))),
    list.length ? h('div', { class: 'profile-rows' }, ...list) : null);
}
/** Your practice, counted: a tile each (counted since the Profile began keeping them). */
function countsBlock() {
  const prog = account.current?.progress ?? {};
  return h('section', { class: 'profile-sec' },
    h('div', { class: 'profile-h', i18n: 'profile.practice' }),
    h('div', { class: 'profile-stats' }, ...COUNTS.map((k) => h('div', { class: 'profile-stat' },
      h('b', {}, (prog[`count.${k}`] ?? 0).toLocaleString()),
      h('span', {}, t(`profile.count.${k}` as I18nKey))))));
}
const row = (label: string, n: number, dim = false) => h('div', { class: `profile-row${dim ? ' dim' : ''}` }, h('span', {}, label), h('b', {}, n.toLocaleString()));

function lampsBlock(p: ProfileInfo) {
  const halls = new Map(p.lamps.filter((l) => l.board !== 'qiandeng' && l.board !== 'garden').map((l) => [l.board, l]));
  const detail = h('div', { class: 'profile-detail', 'aria-live': 'polite' }, t(p.lamps.length ? 'profile.lampsHint' : 'profile.lampsNone'));
  const tiles: HTMLButtonElement[] = [];
  const cells = MAP.flat().map((id) => {
    if (id === ' ') return h('span', { class: 'profile-gap' });
    if (!id) return h('span', { class: 'profile-stupa', title: t('map.stupa'), role: 'img', 'aria-label': t('map.stupa') });
    const lamp = halls.get(id);
    const b = h('button', { class: `profile-tile${lamp ? ' lit' : ''}`, type: 'button', disabled: !lamp, 'aria-pressed': 'false' },
      h('span', { class: 'profile-tile-name' }, t(`hall.${id}` as I18nKey)),
      lamp ? h('span', { class: 'profile-tile-n' }, String(lamp.world)) : null) as HTMLButtonElement;
    if (lamp) {
      b.setAttribute('aria-label', `${t(`hall.${id}` as I18nKey)}, ${t('entry.server', { n: lamp.world })}`);
      b.addEventListener('click', () => {
        for (const o of tiles) { o.classList.toggle('on', o === b); o.setAttribute('aria-pressed', String(o === b)); }
        detail.textContent = `${t('entry.server', { n: lamp.world })} · ${t('profile.lampDetail', { title: lamp.title, date: dateOf(lamp.until) })}`;
      });
      tiles.push(b);
    }
    return b;
  });
  const extra = (board: string, name: string) => {
    const ls = p.lamps.filter((l) => l.board === board);
    return ls.length ? h('div', { class: 'profile-lampline' }, h('span', { class: 'profile-lampline-name' }, name), ...ls.map((l) => h('span', { class: 'profile-lampline-row' }, t('profile.lampRow', { server: t('entry.server', { n: l.world }), title: l.title, date: dateOf(l.until) })))) : null;
  };
  return h('section', { class: 'profile-sec' },
    h('div', { class: 'profile-h', i18n: 'profile.lamps' }),
    h('div', { class: 'profile-map' }, ...cells),
    detail,
    extra('qiandeng', t('hall.qiandeng')),
    extra('garden', t('profile.garden')));
}

function flagsBlock(p: ProfileInfo) {
  const { worlds, left, next } = p.flags;
  const n = worlds.reduce((a, b) => a + b, 0);
  const where = worlds.map((c, i) => (c ? `${t('entry.server', { n: i + 1 })}: ${c}` : '')).filter(Boolean).join(' · ');
  const when = next ? new Date(next).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  return h('section', { class: 'profile-sec' },
    h('div', { class: 'profile-h', i18n: 'profile.flags' }),
    h('div', { class: 'profile-flagn' }, n ? t('profile.flagsHang', { n }) : t('profile.flagsNone')),
    n && worlds.filter(Boolean).length > 1 ? h('div', { class: 'profile-note' }, where) : null,
    h('div', { class: 'profile-note' }, left > 0 ? t('profile.flagsLeft', { n: left }) : t('profile.flagsWait', { when })));
}
