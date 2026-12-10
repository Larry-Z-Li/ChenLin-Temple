/**
 * The filter for what other people will read: names (a player's, the name on a lamp) and wishes (title and words). It
 * stops slurs, swearing, threats and trolling (links and contact handles, a name passing itself off as the temple's
 * staff), in the temple's seven languages; not everything: the report button and per-person limits do the rest.
 * Used by the client (told at once, in the form) and the server (the one that counts).
 *
 * English is obscenity's (github.com/jo3-l/obscenity, MIT): its patterns see through f.u.c.k, fvck, look-alike letters
 * and doubled ones, and leave "Scunthorpe", "assess", "grape" and "title" alone. The other languages are lists of our
 * own (the open ones either took ordinary words, or were made for a censor and took the Dalai Lama and Falun Gong too):
 * slurs and insults only, never a word a wish would use in earnest. A rebirth lamp's "願過去死去的親人往生" must pass
 * (so not 去死 alone), as must 畜生道, 地獄, 시발점 (a starting point), đĩa (a plate) and หีบ (a chest).
 */
import { DataSet, RegExpMatcher, englishDataset, englishRecommendedTransformers, pattern } from 'obscenity';

// ---- English: obscenity's words, and slurs, threats and hate it doesn't have

const english = new RegExpMatcher({
  ...new DataSet<{ originalWord: string }>()
    .addAll(englishDataset)
    .addPhrase((p) => p.setMetadata({ originalWord: 'spic' }).addPattern(pattern`|spic|`).addPattern(pattern`|spics|`))
    .addPhrase((p) => p.setMetadata({ originalWord: 'wetback' }).addPattern(pattern`wetback`))
    .addPhrase((p) => p.setMetadata({ originalWord: 'gook' }).addPattern(pattern`|gook`))
    .addPhrase((p) => p.setMetadata({ originalWord: 'coon' }).addPattern(pattern`|coon|`).addPattern(pattern`|coons|`))
    .addPhrase((p) => p.setMetadata({ originalWord: 'paki' }).addPattern(pattern`|paki|`).addPattern(pattern`|pakis|`))
    .addPhrase((p) => p.setMetadata({ originalWord: 'raghead' }).addPattern(pattern`raghead`).addPattern(pattern`towelhead`))
    .addPhrase((p) => p.setMetadata({ originalWord: 'faggot' }).addPattern(pattern`faggot`))
    .addPhrase((p) => p.setMetadata({ originalWord: 'nigga' }).addPattern(pattern`nigga`))
    .addPhrase((p) => p.setMetadata({ originalWord: 'kys' }).addPattern(pattern`|kys|`).addPattern(pattern`kill yourself`).addPattern(pattern`kill urself`).addPattern(pattern`kill yourselves`))
    .addPhrase((p) => p.setMetadata({ originalWord: 'heil' }).addPattern(pattern`heil hitler`).addPattern(pattern`sieg heil`).addPattern(pattern`white power`).addPattern(pattern`|1488|`))
    .addPhrase((p) => p.setMetadata({ originalWord: 'motherfucker' }).addPattern(pattern`motherf`))
    .build(),
  ...englishRecommendedTransformers,
});

/** Words obscenity mistakes for others (shiitake is not a swear). */
const FINE_EN = /shiitake/g;

// ---- the other languages: phrases matched inside the text (Chinese, Japanese, Korean and Thai have no spaces to
// find words by), once the gaps someone put between the characters are squeezed out (操 你 妈, 씨.발)

/** Chinese, traditional and simplified both. */
const ZH = [
  '幹你娘', '干你娘', '幹你老', '干你老', '操你媽', '操你妈', '操你娘', '我操你', '操你祖宗', '操你大爺', '操你大爷', '操你全家', '肏', '屄', '他媽的', '他妈的',
  '雞巴', '鸡巴', '婊子', '傻逼', '傻屄', '煞筆', '煞笔', '王八蛋', '賤人', '贱人', '賤貨', '贱货', '騷貨', '骚货', '屌你',
  '腦殘', '脑残', '草泥馬', '草泥马', '草你媽', '草你妈', '艹你', '日你媽', '日你妈', '媽逼', '妈逼', '媽的逼',
  '妈的逼', '狗日的', '狗娘養', '狗娘养', '死全家', '全家死光', '去死吧', '你去死', '殺了你', '杀了你',
  '強姦', '强奸', '輪姦', '轮奸', '撲街', '仆街', '戇鳩', '戆鸠', '含撚', '黑鬼', '日本鬼子', '小日本', '高麗棒子', '高丽棒子',
  '支那豬', '支那猪', '綠茶婊', '绿茶婊',
];
/** Japanese. */
const JA = ['死ね', '氏ね', '殺すぞ', 'ころすぞ', 'ぶっ殺', 'ぶっころ', 'キチガイ', '気違い', 'きちがい', 'ガイジ', '池沼', 'まんこ', 'マンコ', 'ちんこ', 'チンコ', 'レイプ', 'ファック', 'クソ野郎', 'くそやろう', '糞野郎'];
/** Korean (시발 only as a curse: 시발점, 시발역 are where things start). */
const KO = ['씨발', '씨바', '씨팔', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅂㅅ', '개새끼', '개새기', '개색기', '개세끼', '좆', '존나', '지랄', '미친놈', '미친년', '엿먹어', '니애미', '느금마', '니미럴', '한남충', '김치녀', '짱깨', '쪽바리', '깜둥이', '썅', '쌍년'];
const KO_RE = /시발(?![점역])/;
/** Thai (หี not in หีบ, a chest). */
const TH = ['เหี้ย', 'ควย', 'เย็ด', 'สัส', 'ไอ้สัตว์', 'อีดอก', 'อีตัว', 'ระยำ', 'ชาติหมา', 'ส้นตีน', 'แม่มึง', 'พ่อมึง', 'ไอ้เวร', 'อีเวร'];
const TH_RE = /หี(?!บ)/;
/** (the lists as the text is made: NFKC turns Korean's ㅅ into another code than it was typed in) */
const norm = (list: string[]) => list.map((w) => w.normalize('NFKC').toLowerCase());
const PHRASES = norm([...ZH, ...JA, ...KO, ...TH]);

/**
 * Whole words (between spaces or marks): Vietnamese, whose words are spaced syllables (đĩ, never the đĩ in đĩa), and the
 * romanised Chinese swears (cnm, nmsl). Not "sb" (somebody) or "nima" (Nyima, a Tibetan name).
 */
const WHOLE = [
  'địt', 'đụ má', 'đụ mẹ', 'đéo', 'đm', 'đmm', 'dcm', 'đcm', 'vcl', 'vkl', 'cặc', 'lồn', 'đĩ', 'chó đẻ',
  'cnm', 'nmsl', 'wcnm', 'mlgb', 'nmb', 'tmd', 'rnm', 'caonima', 'cao ni ma', 'shabi', 'sha bi',
];
const WHOLE_RE = new RegExp(`(?:^|[^\\p{L}\\p{M}\\p{N}])(?:${norm(WHOLE).join('|')})(?=$|[^\\p{L}\\p{M}\\p{N}])`, 'u');

// ---- trolling

/** Links: a wish wall isn't a place to advertise. */
const LINK = /https?:\/\/|www\.|discord\.gg|\b[a-z0-9-]{2,}\.(?:com|net|org|io|gg|ly|me|co|xyz|cn|tw|ru|info|biz|app|link|site|top|shop)\b/;
/** Contact handles: a messaging app and an id, an email, a phone number (nine digits or more, spaced or not; a year or a birthday passes). */
const CONTACT = /(?:微信|威信|薇信|v信|扣扣|電報|电报)\s*(?:號|号)?\s*[:：]?\s*[a-z0-9_-]{5,}|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|\d(?:[\s-]?\d){8,}/;
/** …and an app's name in Latin letters, then a colon and an id, or an id with a digit in it ("a line before" passes). */
const CONTACT_APP = /(?:^|[^a-z0-9])(?:weixin|wechat|vx|wx|qq|line|telegram|tg|whatsapp|kakao|zalo)\s*(?:id|號|号)?\s*(?:[:：]\s*[a-z0-9_-]{5,}|(?=[a-z0-9_-]{5,})[a-z0-9_-]*\d)/;

/** In a name only: passing yourself off as the temple's staff, and the milder insults (fine words in a wish, not as a name). */
const NAME_PHRASES = norm([
  '靠北', '雜種', '杂种', '土人', '管理员', '管理員', '官方', '客服', '站长', '站長', '系统', '系統', '版主', '運営', '管理者', '관리자', '운영자', 'quản trị', 'ผู้ดูแล',
  '白痴', '白癡', '智障', '弱智', '蠢貨', '蠢货', '廢物', '废物', '垃圾', '去死', '支那', 'バカ', '馬鹿', 'アホ', 'チョン', 'ホモ', '꺼져', '등신',
]);
const NAME_WORDS = /(?:^|[^a-z0-9])(?:admin|administrator|moderator|mod|staff|official|system|support|gm|idiot|stupid|moron|loser|nazi|hitler)(?=$|[^a-z0-9])/;

// ----

const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁯ㅤ﻿ﾠ]/g;
/** CJK and Thai letters with marks or spaces between them (操 你 妈, 死.ね): the gaps go. */
const GAPPED = /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}])[\s\p{P}\p{S}]+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}])/gu;
/** Single Latin letters spaced or dotted apart (f u c k, f.u.c.k): joined, the real words' gaps kept. */
const SPELLED = /\b([a-z])[\s.*_-]+(?=[a-z]\b)/g;

function forms(raw: string) {
  const text = raw.normalize('NFKC').replace(INVISIBLE, '').toLowerCase();
  return { text, squeezed: text.replace(GAPPED, '$1'), spelled: text.replace(SPELLED, '$1') };
}

function blocked(f: ReturnType<typeof forms>) {
  const { text, squeezed, spelled } = f;
  if (LINK.test(text) || CONTACT.test(text) || CONTACT_APP.test(text)) return true;
  for (const s of text === squeezed ? [text] : [text, squeezed]) if (PHRASES.some((w) => s.includes(w)) || KO_RE.test(s) || TH_RE.test(s)) return true;
  if (WHOLE_RE.test(text)) return true;
  const en = (s: string) => english.hasMatch(s.replace(FINE_EN, ' '));
  return en(text) || (spelled !== text && en(spelled));
}

/** Not to be shown to others: a wish (its title and words), or any text people read. */
export function isBlocked(raw: string): boolean {
  return blocked(forms(raw));
}

/** Not to be anyone's name (a player's, or on a lamp): what isBlocked stops, and staff names and the milder insults too. */
export function isBlockedName(raw: string): boolean {
  const f = forms(raw);
  return blocked(f) || NAME_PHRASES.some((w) => f.squeezed.includes(w)) || NAME_WORDS.test(f.text) || NAME_WORDS.test(f.spelled);
}
