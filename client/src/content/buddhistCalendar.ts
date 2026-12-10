/** The temple's seven languages. */
type Locale = 'en' | 'zh-Hant' | 'zh-Hans' | 'ja' | 'ko' | 'vi' | 'th';

/**
 * The Buddhist year's days, as the Chinese (Mahayana) temples keep them: on the lunar calendar, month and day. The lunar
 * date of any day comes from the browser's own Chinese calendar (Intl, `-u-ca-chinese`: nothing to download). A day in a
 * leap month is no holiday (they're kept in the month itself); a day kept on a month's 30th is kept on its 29th in a
 * month of 29 days.
 */
export interface BuddhistDay { m: number; d: number; name: Record<Locale, string> }

export const BUDDHIST_DAYS: BuddhistDay[] = [
  { m: 1, d: 1, name: { en: "Maitreya Bodhisattva's Birthday", 'zh-Hant': '彌勒菩薩聖誕', 'zh-Hans': '弥勒菩萨圣诞', ja: '弥勒菩薩聖誕', ko: '미륵보살 성탄일', vi: 'Vía Đức Phật Di Lặc', th: 'วันประสูติพระศรีอริยเมตไตรย' } },
  { m: 2, d: 8, name: { en: "Śākyamuni Buddha's Renunciation", 'zh-Hant': '釋迦牟尼佛出家日', 'zh-Hans': '释迦牟尼佛出家日', ja: '釈迦牟尼仏出家の日', ko: '출가재일', vi: 'Ngày Đức Phật Thích Ca xuất gia', th: 'วันเสด็จออกผนวชของพระพุทธเจ้า' } },
  { m: 2, d: 15, name: { en: "Śākyamuni Buddha's Parinirvāṇa", 'zh-Hant': '釋迦牟尼佛涅槃日', 'zh-Hans': '释迦牟尼佛涅槃日', ja: '涅槃会', ko: '열반재일', vi: 'Ngày Đức Phật Thích Ca nhập Niết-bàn', th: 'วันปรินิพพานของพระพุทธเจ้า' } },
  { m: 2, d: 19, name: { en: "Guanyin Bodhisattva's Birthday", 'zh-Hant': '觀世音菩薩聖誕', 'zh-Hans': '观世音菩萨圣诞', ja: '観世音菩薩聖誕', ko: '관세음보살 성탄일', vi: 'Vía Đức Quán Thế Âm Bồ Tát đản sanh', th: 'วันประสูติพระโพธิสัตว์กวนอิม' } },
  { m: 2, d: 21, name: { en: "Samantabhadra Bodhisattva's Birthday", 'zh-Hant': '普賢菩薩聖誕', 'zh-Hans': '普贤菩萨圣诞', ja: '普賢菩薩聖誕', ko: '보현보살 성탄일', vi: 'Vía Đức Phổ Hiền Bồ Tát', th: 'วันประสูติพระสมันตภัทรโพธิสัตว์' } },
  { m: 3, d: 16, name: { en: "Cundī Bodhisattva's Birthday", 'zh-Hant': '準提菩薩聖誕', 'zh-Hans': '准提菩萨圣诞', ja: '准胝菩薩聖誕', ko: '준제보살 성탄일', vi: 'Vía Đức Chuẩn Đề Bồ Tát', th: 'วันประสูติพระจุนทีโพธิสัตว์' } },
  { m: 4, d: 4, name: { en: "Mañjuśrī Bodhisattva's Birthday", 'zh-Hant': '文殊菩薩聖誕', 'zh-Hans': '文殊菩萨圣诞', ja: '文殊菩薩聖誕', ko: '문수보살 성탄일', vi: 'Vía Đức Văn Thù Sư Lợi Bồ Tát', th: 'วันประสูติพระมัญชุศรีโพธิสัตว์' } },
  { m: 4, d: 8, name: { en: "The Buddha's Birthday (Bathing the Buddha)", 'zh-Hant': '佛誕節（浴佛節）', 'zh-Hans': '佛诞节（浴佛节）', ja: '灌仏会（花まつり）', ko: '부처님오신날', vi: 'Lễ Tắm Phật (Phật đản mồng 8 tháng 4)', th: 'วันประสูติของพระพุทธเจ้า (สรงน้ำพระ)' } },
  { m: 4, d: 15, name: { en: 'Vesak', 'zh-Hant': '衛塞節', 'zh-Hans': '卫塞节', ja: 'ウェーサーカ祭', ko: '베삭', vi: 'Đại lễ Phật đản (Vesak)', th: 'วันวิสาขบูชา' } },
  { m: 6, d: 3, name: { en: "Skanda (Weituo) Bodhisattva's Birthday", 'zh-Hant': '韋馱菩薩聖誕', 'zh-Hans': '韦驮菩萨圣诞', ja: '韋駄天聖誕', ko: '위태천 탄신일', vi: 'Vía Đức Hộ Pháp Vi Đà', th: 'วันประสูติพระเวทโพธิสัตว์' } },
  { m: 6, d: 19, name: { en: "Guanyin Bodhisattva's Enlightenment", 'zh-Hant': '觀世音菩薩成道日', 'zh-Hans': '观世音菩萨成道日', ja: '観世音菩薩成道日', ko: '관세음보살 성도일', vi: 'Vía Đức Quán Thế Âm thành đạo', th: 'วันตรัสรู้ของพระโพธิสัตว์กวนอิม' } },
  { m: 7, d: 13, name: { en: "Mahāsthāmaprāpta Bodhisattva's Birthday", 'zh-Hant': '大勢至菩薩聖誕', 'zh-Hans': '大势至菩萨圣诞', ja: '勢至菩薩聖誕', ko: '대세지보살 성탄일', vi: 'Vía Đức Đại Thế Chí Bồ Tát', th: 'วันประสูติพระมหาสถามปราปต์โพธิสัตว์' } },
  { m: 7, d: 15, name: { en: 'Ullambana', 'zh-Hant': '盂蘭盆節（佛歡喜日）', 'zh-Hans': '盂兰盆节（佛欢喜日）', ja: '盂蘭盆会', ko: '백중 (우란분절)', vi: 'Lễ Vu Lan', th: 'วันอุลลัมพนะ (สารทจีน)' } },
  { m: 7, d: 30, name: { en: "Kṣitigarbha Bodhisattva's Birthday", 'zh-Hant': '地藏菩薩聖誕', 'zh-Hans': '地藏菩萨圣诞', ja: '地蔵菩薩聖誕', ko: '지장보살 성탄일', vi: 'Vía Đức Địa Tạng Bồ Tát', th: 'วันประสูติพระกษิติครรภโพธิสัตว์' } },
  { m: 8, d: 22, name: { en: "Dīpaṃkara Buddha's Birthday", 'zh-Hant': '燃燈佛聖誕', 'zh-Hans': '燃灯佛圣诞', ja: '燃燈仏聖誕', ko: '연등불 탄신일', vi: 'Vía Đức Phật Nhiên Đăng', th: 'วันประสูติพระทีปังกรพุทธเจ้า' } },
  { m: 9, d: 19, name: { en: "Guanyin Bodhisattva's Renunciation", 'zh-Hant': '觀世音菩薩出家日', 'zh-Hans': '观世音菩萨出家日', ja: '観世音菩薩出家日', ko: '관세음보살 출가일', vi: 'Vía Đức Quán Thế Âm xuất gia', th: 'วันออกบวชของพระโพธิสัตว์กวนอิม' } },
  { m: 9, d: 30, name: { en: "Medicine Buddha's Birthday", 'zh-Hant': '藥師佛聖誕', 'zh-Hans': '药师佛圣诞', ja: '薬師如来聖誕', ko: '약사여래 탄신일', vi: 'Vía Đức Phật Dược Sư', th: 'วันประสูติพระไภษัชยคุรุพุทธเจ้า' } },
  { m: 10, d: 5, name: { en: "Bodhidharma's Day", 'zh-Hant': '達摩祖師聖誕', 'zh-Hans': '达摩祖师圣诞', ja: '達磨忌', ko: '달마대사 탄신일', vi: 'Vía Tổ Bồ Đề Đạt Ma', th: 'วันพระโพธิธรรม' } },
  { m: 11, d: 17, name: { en: "Amitābha Buddha's Birthday", 'zh-Hant': '阿彌陀佛聖誕', 'zh-Hans': '阿弥陀佛圣诞', ja: '阿弥陀如来聖誕', ko: '아미타불 탄신일', vi: 'Vía Đức Phật A Di Đà', th: 'วันประสูติพระอมิตาภพุทธเจ้า' } },
  { m: 12, d: 8, name: { en: "Bodhi Day (the Buddha's Enlightenment)", 'zh-Hant': '佛成道日（臘八）', 'zh-Hans': '佛成道日（腊八）', ja: '成道会', ko: '성도재일', vi: 'Lễ Phật thành đạo', th: 'วันตรัสรู้ของพระพุทธเจ้า' } },
];

/** A day's lunar date: month, day, a leap month's. */
export interface LunarDate { m: number; d: number; leap: boolean }

/**
 * The lunar years 2020 to 2100: each its leap month (0: none) in the low four bits, and over them a bit for each of its
 * months in order, first month highest (1: 30 days, 0: 29), the leap month in its place after its own. The first year
 * begins on 25 January 2020; each the next day after the last. Made with lunar-javascript (6tail, MIT: its exact
 * astronomy, as the Hong Kong Observatory's and Purple Mountain's tables), not the browser's own Chinese calendar, which
 * is a day out where a new moon falls in the minutes before midnight in Beijing (the new year of 2027, on 6 February,
 * it makes the 7th). Past 2100, or before 2020, the browser's.
 */
const LUNAR_YEARS = [
  "1a38", "l28", "y8g", "uoi", "ew0", "1td2", "wkg", "15k0", "2k4l", "1640", "hwg", "16eb", "tsg", "tln", "es0", "wk0",
  "2b3q", "15jk", "163k", "2edh", "zvk", "h5c", "tki", "ek0", "1t2v", "wj4", "xn4", "1zkl", "lk0", "yao", "xur", "t4g",
  "t14", "ei8", "jw0", "1606", "1aa8", "l5s", "1vpg", "xr4", "t0g", "27kz", "13s0", "2c0n", "1600", "174g", "zth", "h40",
  "wy8", "wr8", "gcw", "1uwo", "xg0", "zog", "1zmu", "y8g", "gww", "1tic", "wq8", "gc0", "1uur", "ks0", "199z", "l28",
  "y8g", "uol", "ew0", "wog", "wkk", "15cw", "2k4o", "163k", "176o", "16ee", "h5c", "esg", "1t5g", "w5s", "15cg", "2dsi",
  "163k",
].map((v) => parseInt(v, 36));
const LUNAR_FROM = Date.UTC(2020, 0, 25) / 864e5;

let lunarFmt: Intl.DateTimeFormat | null | undefined;
/** The browser's own Chinese calendar (before 2020 and after 2100 only), or null where it hasn't one. */
function intlLunar(y: number, m: number, d: number): LunarDate | null {
  if (lunarFmt === undefined) {
    try {
      const f = new Intl.DateTimeFormat('en-u-ca-chinese', { timeZone: 'UTC', month: 'numeric', day: 'numeric' });
      lunarFmt = f.resolvedOptions().calendar === 'chinese' ? f : null;
    } catch {
      lunarFmt = null;
    }
  }
  if (!lunarFmt) return null;
  let mm = '', dd = '';
  for (const p of lunarFmt.formatToParts(new Date(Date.UTC(y, m - 1, d, 12)))) {
    if (p.type === 'month') mm = p.value;
    else if (p.type === 'day') dd = p.value;
  }
  const mn = parseInt(mm, 10), dn = parseInt(dd, 10);
  return Number.isFinite(mn) && Number.isFinite(dn) ? { m: mn, d: dn, leap: /bis|閏|闰|leap/i.test(mm) } : null;
}

/** The lunar date of the calendar day y-m-d (Gregorian). */
export function lunarDate(y: number, m: number, d: number): LunarDate | null {
  let left = Date.UTC(y, m - 1, d) / 864e5 - LUNAR_FROM;
  if (left < 0) return intlLunar(y, m, d);
  for (const v of LUNAR_YEARS) {
    const leap = v & 15, n = leap ? 13 : 12, bits = v >> 4;
    for (let i = 0; i < n; i++) {
      const len = (bits >> (n - 1 - i)) & 1 ? 30 : 29;
      if (left < len) {
        const isLeap = !!leap && i === leap; // (the leap month comes after its own: index `leap`)
        return { m: leap && i >= leap ? i : i + 1, d: left + 1, leap: isLeap };
      }
      left -= len;
    }
  }
  return intlLunar(y, m, d);
}

const CN_MONTH = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
const CN_DIGIT = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const cnDay = (d: number) => (d <= 10 ? `初${CN_DIGIT[d]}` : d < 20 ? `十${CN_DIGIT[d - 10]}` : d === 20 ? '二十' : d < 30 ? `廿${CN_DIGIT[d - 20]}` : '三十');
const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** A lunar date written as each language writes one (十一月初二, 旧暦11月2日, 음력 11월 2일…). */
export function lunarText(l: LunarDate, lang: string) {
  const hant = lang === 'zh-Hant';
  switch (lang) {
    case 'zh-Hant':
    case 'zh-Hans': {
      const month = l.m === 12 ? (hant ? '臘' : '腊') : CN_MONTH[l.m - 1];
      return `${hant ? '農曆' : '农历'}${l.leap ? (hant ? '閏' : '闰') : ''}${month}月${cnDay(l.d)}`;
    }
    case 'ja': return `旧暦${l.leap ? '閏' : ''}${l.m}月${l.d}日`;
    case 'ko': return `음력 ${l.leap ? '윤' : ''}${l.m}월 ${l.d}일`;
    case 'vi': return `Ngày ${l.d} tháng ${l.leap ? 'nhuận ' : ''}${l.m} âm lịch`;
    case 'th': return `จันทรคติจีน เดือน ${l.leap ? 'อธิก ' : ''}${l.m} วันที่ ${l.d}`;
    default: return `Lunar ${l.leap ? 'leap ' : ''}${ord(l.m)} month, ${ord(l.d)} day`;
  }
}

/**
 * The Buddhist Era's year on the day y-m-d: as the Mahayana lands count it (Korea's 불기, Vietnam's Phật lịch, the
 * Chinese 佛曆), from the Buddha's parinirvāṇa in 544 BCE, the year turning on his birthday (the lunar 4th month's 8th);
 * in Thailand (พ.ศ.) 543 on, turning on the 1st of January.
 */
export function buddhistYear(y: number, m: number, lang: string, today: LunarDate | null) {
  if (lang === 'th') return y + 543;
  // (before the 4th month's 8th in the lunar year begun this Gregorian year: the year before's. A lunar 11th or 12th
  // month falling in January or February is the year before's, so still before; a leap 4th month comes after the 4th)
  const before = !today ? m < 5 : today.m < 4 || (today.m === 4 && today.d < 8 && !today.leap) || (m <= 2 && today.m >= 11);
  return y + (before ? 543 : 544);
}

/** The Buddhist Era's year, written as each language writes it. */
export function buddhistYearText(year: number, lang: string) {
  switch (lang) {
    case 'zh-Hant': return `佛曆${year}年`;
    case 'zh-Hans': return `佛历${year}年`;
    case 'ja': return `仏暦${year}年`;
    case 'ko': return `불기 ${year}년`;
    case 'vi': return `Phật lịch ${year}`;
    case 'th': return `พ.ศ. ${year}`;
    default: return `Buddhist Era ${year}`;
  }
}

/**
 * The holidays from the day y-m-d to `days` days on: the first day, its date (Gregorian, y m d), its lunar date, how
 * many days away (0 today).
 */
export function upcomingBuddhistDays(y: number, m: number, d: number, days = 60) {
  const out: { day: BuddhistDay; y: number; m: number; d: number; away: number }[] = [];
  const at = (k: number) => {
    const t = new Date(Date.UTC(y, m - 1, d + k));
    return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()] as const;
  };
  for (let k = 0; k <= days; k++) {
    const [gy, gm, gd] = at(k), l = lunarDate(gy, gm, gd);
    if (!l) return null;
    if (!l.leap) {
      // (a 29-day month's last day keeps its 30th too: the day after it is the next month's 1st)
      let last = false;
      if (l.d === 29) {
        const [ny, nm, nd] = at(k + 1), n = lunarDate(ny, nm, nd);
        last = !!n && n.d === 1;
      }
      for (const b of BUDDHIST_DAYS) if (b.m === l.m && (b.d === l.d || (b.d === 30 && last))) out.push({ day: b, y: gy, m: gm, d: gd, away: k });
    }
  }
  return out;
}
