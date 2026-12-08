/**
 * Email (account verification, password reset), sent through Resend's HTTP API: plain fetch, no extra packages.
 *
 *   RESEND_API_KEY  the API key (Resend → API Keys; "sending access" is enough). Unset: nothing is sent.
 *   MAIL_FROM       optional sender, default '辰霖學院 Chenlin Academy <no-reply@chenlin9.com>' (its domain must be
 *                   verified in Resend).
 *
 * Without a key on this machine (not production, not on Render) the message's link is logged instead, so sign-up
 * and reset can be tried locally. In production only the fact that it wasn't sent is logged: never the address or link.
 */
import type { MailLang } from '../../shared/protocol';

const DEFAULT_FROM = '辰霖學院 Chenlin Academy <no-reply@chenlin9.com>';
/** All mail, across the server: a ceiling a day and an hour (so a burst can't spend the whole day's) — abuse from many
 * addresses runs into these, not through the plan or our name. Resend Pro since 7 Dec (50,000 a month, no ceiling a day):
 * 1,600 a day keeps a month inside it. MAIL_PER_DAY and MAIL_PER_HOUR in Render's environment, to change them. */
const MAX_PER_DAY = Math.max(1, Number(process.env.MAIL_PER_DAY) || 1600);
const MAX_PER_HOUR = Math.max(1, Math.min(MAX_PER_DAY, Number(process.env.MAIL_PER_HOUR) || Math.min(400, MAX_PER_DAY)));

export const MAIL_LANGS: readonly MailLang[] = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko', 'vi', 'th'];
export const mailLang = (v: unknown): MailLang => (MAIL_LANGS.includes(v as MailLang) ? (v as MailLang) : 'zh-Hant');

/** Local development (never production, never Render): links may be logged when there is no key. */
const isLocalDev = () => process.env.NODE_ENV !== 'production' && !process.env.RENDER;

let sentTimes: number[] = [];

/** Whether mail can go out at all (a key is set): shown in /api/auth/config as a yes/no, never the key. */
export const mailConfigured = () => !!process.env.RESEND_API_KEY?.trim();

/** What became of the mail since the server started, for GET /api/mail (the admin key): counts and the last one's
 * outcome, Resend's reason when it refused (never an address, never the key). `forgot`: the "forgot my password" asks. */
const status = { sent: 0, refused: 0, failed: 0, notSent: 0, last: null as null | { at: number; ok: boolean; why: string } };
export const forgotSeen = { asked: 0, robot: 0, limited: 0, noAccount: 0, mailed: 0 };
const noted = (ok: boolean, why: string, kind: 'sent' | 'refused' | 'failed' | 'notSent') => (status[kind]++, (status.last = { at: Date.now(), ok, why }), ok);
export const mailStatus = () => ({
  configured: mailConfigured(),
  sender: (process.env.MAIL_FROM?.trim() || DEFAULT_FROM).replace(/^[^<]*</, '<'),
  ceiling: { perDay: MAX_PER_DAY, perHour: MAX_PER_HOUR, lastDay: sentTimes.filter((t) => Date.now() - t < 24 * 3600_000).length },
  ...status,
  forgot: forgotSeen,
});

/** Send one message. Resolves true if Resend took it; never throws (a failure is logged, without the address). */
export async function sendMail(to: string, subject: string, html: string, text: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) {
    if (isLocalDev()) {
      const link = /https?:\/\/\S+/.exec(text)?.[0] ?? '';
      console.log(`[mail dev] to ${to}: ${subject} ${link}`);
    } else console.warn('[mail] RESEND_API_KEY not set: not sent');
    return noted(false, 'no key set', 'notSent');
  }
  const now = Date.now();
  sentTimes = sentTimes.filter((t) => now - t < 24 * 3600_000);
  if (sentTimes.length >= MAX_PER_DAY || sentTimes.filter((t) => now - t < 3600_000).length >= MAX_PER_HOUR) {
    console.warn(`[mail] ${sentTimes.length >= MAX_PER_DAY ? 'daily' : 'hourly'} ceiling reached: not sent`);
    return noted(false, `our ${sentTimes.length >= MAX_PER_DAY ? 'daily' : 'hourly'} ceiling reached`, 'notSent');
  }
  sentTimes.push(now);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM?.trim() || DEFAULT_FROM, to: [to], subject, html, text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      // Resend's reason ({ name, message }), any address in it blanked: e.g. a sender domain that isn't verified
      const why = await res.json().then((j) => { const e = j as { name?: string; message?: string }; return `${e.name ?? ''}: ${e.message ?? ''}`; }, () => '');
      const said = `${res.status} ${why.replace(/[^\s<>"'@]+@[^\s<>"'@]+/g, '<address>').slice(0, 200)}`;
      console.warn(`[mail] Resend refused: ${said}`);
      return noted(false, `Resend refused: ${said}`, 'refused');
    }
    return noted(true, 'Resend took it', 'sent');
  } catch (e) {
    console.warn('[mail] send failed:', (e as Error).name);
    return noted(false, `not reached: ${(e as Error).name}`, 'failed');
  }
}

// ---------- the messages ----------

interface Words {
  subject: string;
  lead: string;
  button: string;
  orOpen: string;
  valid: string;
  ignore: string;
}

const VERIFY: Record<MailLang, Words> = {
  'zh-Hant': {
    subject: '辰霖學院：請確認您的電子郵件',
    lead: '歡迎來到辰霖學院。請按下方按鈕確認您的電子郵件，之後便可在寺中掛上祈願燈與經幡。',
    button: '確認電子郵件',
    orOpen: '或在瀏覽器中開啟這個連結：',
    valid: '此連結 24 小時內有效。七天內未確認的帳號將會刪除。',
    ignore: '如果您沒有註冊，請忽略這封郵件。',
  },
  'zh-Hans': {
    subject: '辰霖學院：请确认您的电子邮件',
    lead: '欢迎来到辰霖學院。请按下方按钮确认您的电子邮件，之后便可在寺中挂上祈愿灯与经幡。',
    button: '确认电子邮件',
    orOpen: '或在浏览器中打开这个链接：',
    valid: '此链接 24 小时内有效。七天内未确认的账号将会删除。',
    ignore: '如果您没有注册，请忽略这封邮件。',
  },
  en: {
    subject: 'Confirm your email for 辰霖學院 Chenlin Academy',
    lead: 'Welcome to 辰霖學院 Chenlin Academy. Please confirm your email address with the button below; then you can hang wish lanterns and prayer flags in the temple.',
    button: 'Confirm your email',
    orOpen: 'Or open this link in your browser:',
    valid: 'This link is valid for 24 hours. Accounts not confirmed within 7 days are deleted.',
    ignore: "If you didn't sign up, you can simply ignore this email.",
  },
  ja: {
    subject: '辰霖學院：メールアドレスの確認',
    lead: '辰霖學院へようこそ。下のボタンからメールアドレスをご確認ください。確認後、お寺で願いの灯籠や祈りの旗を掛けられるようになります。',
    button: 'メールアドレスを確認',
    orOpen: 'またはこのリンクをブラウザで開いてください：',
    valid: 'このリンクの有効期限は24時間です。7日以内に確認されなかったアカウントは削除されます。',
    ignore: 'お心当たりがない場合は、このメールを無視してください。',
  },
  ko: {
    subject: '辰霖學院: 이메일 주소를 확인해 주세요',
    lead: '辰霖學院에 오신 것을 환영합니다. 아래 버튼을 눌러 이메일 주소를 확인해 주세요. 확인 후에는 사찰에 소원등과 기도 깃발을 걸 수 있습니다.',
    button: '이메일 확인',
    orOpen: '또는 이 링크를 브라우저에서 열어 주세요:',
    valid: '이 링크는 24시간 동안 유효합니다. 7일 이내에 확인되지 않은 계정은 삭제됩니다.',
    ignore: '가입하신 적이 없다면 이 메일은 무시하셔도 됩니다.',
  },
  vi: {
    subject: '辰霖學院: Xin xác nhận email của bạn',
    lead: 'Chào mừng bạn đến với 辰霖學院 Học viện Thần Lâm. Xin xác nhận địa chỉ email bằng nút bên dưới; sau đó bạn có thể treo đèn lồng ước nguyện và cờ cầu nguyện trong chùa.',
    button: 'Xác nhận email',
    orOpen: 'Hoặc mở liên kết này trong trình duyệt:',
    valid: 'Liên kết này có hiệu lực trong 24 giờ. Tài khoản không được xác nhận trong 7 ngày sẽ bị xóa.',
    ignore: 'Nếu bạn không đăng ký, bạn có thể bỏ qua email này.',
  },
  th: {
    subject: '辰霖學院: โปรดยืนยันอีเมลของคุณ',
    lead: 'ยินดีต้อนรับสู่ 辰霖學院 สถาบันเฉินหลิน โปรดยืนยันอีเมลของคุณด้วยปุ่มด้านล่าง จากนั้นคุณจะแขวนโคมอธิษฐานและธงมนตร์ในวัดได้',
    button: 'ยืนยันอีเมล',
    orOpen: 'หรือเปิดลิงก์นี้ในเบราว์เซอร์:',
    valid: 'ลิงก์นี้ใช้ได้ 24 ชั่วโมง บัญชีที่ไม่ได้ยืนยันภายใน 7 วันจะถูกลบ',
    ignore: 'หากคุณไม่ได้สมัคร ก็ไม่ต้องสนใจอีเมลนี้',
  },
};

const RESET: Record<MailLang, Words> = {
  'zh-Hant': {
    subject: '辰霖學院：重設密碼',
    lead: '我們收到了重設您辰霖學院帳戶密碼的請求。請按下方按鈕設定新密碼。',
    button: '重設密碼',
    orOpen: '或在瀏覽器中開啟這個連結：',
    valid: '此連結 1 小時內有效，且只能使用一次。',
    ignore: '如果這不是您提出的，請忽略這封郵件，您的密碼不會改變。',
  },
  'zh-Hans': {
    subject: '辰霖學院：重设密码',
    lead: '我们收到了重设您辰霖學院账户密码的请求。请按下方按钮设置新密码。',
    button: '重设密码',
    orOpen: '或在浏览器中打开这个链接：',
    valid: '此链接 1 小时内有效，且只能使用一次。',
    ignore: '如果这不是您提出的，请忽略这封邮件，您的密码不会改变。',
  },
  en: {
    subject: 'Reset your password for 辰霖學院 Chenlin Academy',
    lead: 'We received a request to reset the password of your 辰霖學院 Chenlin Academy account. Choose a new one with the button below.',
    button: 'Reset your password',
    orOpen: 'Or open this link in your browser:',
    valid: 'This link is valid for 1 hour and works only once.',
    ignore: "If you didn't ask for this, ignore this email: your password stays as it is.",
  },
  ja: {
    subject: '辰霖學院：パスワードの再設定',
    lead: '辰霖學院のアカウントのパスワード再設定のご依頼を受け付けました。下のボタンから新しいパスワードを設定してください。',
    button: 'パスワードを再設定',
    orOpen: 'またはこのリンクをブラウザで開いてください：',
    valid: 'このリンクの有効期限は1時間で、一度だけ使えます。',
    ignore: 'お心当たりがない場合は、このメールを無視してください。パスワードは変わりません。',
  },
  ko: {
    subject: '辰霖學院: 비밀번호 재설정',
    lead: '辰霖學院 계정의 비밀번호 재설정 요청을 받았습니다. 아래 버튼을 눌러 새 비밀번호를 설정해 주세요.',
    button: '비밀번호 재설정',
    orOpen: '또는 이 링크를 브라우저에서 열어 주세요:',
    valid: '이 링크는 1시간 동안 유효하며 한 번만 사용할 수 있습니다.',
    ignore: '요청하신 적이 없다면 이 메일은 무시하셔도 됩니다. 비밀번호는 바뀌지 않습니다.',
  },
  vi: {
    subject: '辰霖學院: Đặt lại mật khẩu',
    lead: 'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản 辰霖學院 Học viện Thần Lâm của bạn. Hãy chọn mật khẩu mới bằng nút bên dưới.',
    button: 'Đặt lại mật khẩu',
    orOpen: 'Hoặc mở liên kết này trong trình duyệt:',
    valid: 'Liên kết này có hiệu lực trong 1 giờ và chỉ dùng được một lần.',
    ignore: 'Nếu bạn không yêu cầu, hãy bỏ qua email này: mật khẩu của bạn vẫn giữ nguyên.',
  },
  th: {
    subject: '辰霖學院: ตั้งรหัสผ่านใหม่',
    lead: 'เราได้รับคำขอตั้งรหัสผ่านใหม่สำหรับบัญชี 辰霖學院 สถาบันเฉินหลิน ของคุณ เลือกรหัสผ่านใหม่ด้วยปุ่มด้านล่าง',
    button: 'ตั้งรหัสผ่านใหม่',
    orOpen: 'หรือเปิดลิงก์นี้ในเบราว์เซอร์:',
    valid: 'ลิงก์นี้ใช้ได้ 1 ชั่วโมง และใช้ได้เพียงครั้งเดียว',
    ignore: 'หากคุณไม่ได้ขอ ก็ไม่ต้องสนใจอีเมลนี้ รหัสผ่านของคุณจะยังเหมือนเดิม',
  },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Subject, HTML and plain text for one message. Only our own words and the link: nothing a visitor typed (e.g. a
 * name) goes into mail, so sign-up can't be used to send someone else words of the sender's choosing. */
function compose(w: Words, lang: MailLang, link: string) {
  const L = esc(link);
  const html = `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(w.subject)}</title></head>
<body style="margin:0;padding:0;background:#f6f1e7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f1e7;padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fffdf8;border:1px solid #e6dcc8;border-radius:12px;">
<tr><td style="padding:28px 28px 8px;font-family:'Noto Serif TC','Songti TC',Georgia,serif;font-size:24px;color:#8e2b1f;text-align:center;letter-spacing:2px;">辰霖學院</td></tr>
<tr><td style="padding:0 28px 6px;font-family:Georgia,serif;font-size:13px;color:#9a8a6e;text-align:center;letter-spacing:1px;">Chenlin Academy</td></tr>
<tr><td style="padding:18px 28px 8px;font-family:-apple-system,'Segoe UI','PingFang TC','Hiragino Sans','Malgun Gothic',sans-serif;font-size:15px;line-height:1.6;color:#3b3226;">${esc(w.lead)}</td></tr>
<tr><td align="center" style="padding:18px 28px;">
<a href="${L}" style="display:inline-block;background:#8e2b1f;color:#fffdf8;text-decoration:none;font-family:-apple-system,'Segoe UI','PingFang TC','Hiragino Sans','Malgun Gothic',sans-serif;font-size:15px;font-weight:600;padding:12px 26px;border-radius:8px;">${esc(w.button)}</a>
</td></tr>
<tr><td style="padding:0 28px 8px;font-family:-apple-system,'Segoe UI',sans-serif;font-size:13px;line-height:1.5;color:#6b5e4b;">${esc(w.orOpen)}<br><a href="${L}" style="color:#8e2b1f;word-break:break-all;">${L}</a></td></tr>
<tr><td style="padding:8px 28px 4px;font-family:-apple-system,'Segoe UI',sans-serif;font-size:13px;line-height:1.5;color:#6b5e4b;">${esc(w.valid)}</td></tr>
<tr><td style="padding:4px 28px 26px;font-family:-apple-system,'Segoe UI',sans-serif;font-size:13px;line-height:1.5;color:#6b5e4b;">${esc(w.ignore)}</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
  const text = `辰霖學院 Chenlin Academy\n\n${w.lead}\n\n${w.button}: ${link}\n\n${w.valid}\n${w.ignore}\n`;
  return { subject: w.subject, html, text };
}

export const verifyMail = (lang: MailLang, link: string) => compose(VERIFY[lang], lang, link);
export const resetMail = (lang: MailLang, link: string) => compose(RESET[lang], lang, link);
