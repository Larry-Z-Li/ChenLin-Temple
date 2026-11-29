/**
 * Can an address get mail at all? Signing up with one that can't (a made-up domain, a domain that refuses mail, a
 * throwaway inbox service) only makes mail that bounces, and bounces are what spoil a sender's name with the inboxes.
 *
 *   - throwaway services (a list of the common ones, and their subdomains): no
 *   - the domain has mail servers (MX), or none but an address (mail then goes there): yes; no such domain, or a
 *     "null MX" (the domain says it takes no mail): no
 *   - DNS itself in trouble (a timeout, a failing server): yes (never turn people away for our own lookup's sake)
 */
import { Resolver } from 'node:dns/promises';

const THROWAWAY = new Set([
  'mailinator.com', 'mailinator.net', 'mailinator2.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'guerrillamail.biz',
  'guerrillamail.info', 'guerrillamail.de', 'guerrillamailblock.com', 'sharklasers.com', 'grr.la', 'spam4.me', 'pokemail.net',
  '10minutemail.com', '10minutemail.net', '10minemail.com', '20minutemail.com', 'temp-mail.org', 'temp-mail.io', 'tempmail.com',
  'tempmail.net', 'tempmailo.com', 'tempmail.dev', 'tempail.com', 'tempr.email', 'temp-mail.ru', 'mytemp.email', 'tmpmail.org',
  'tmpmail.net', 'tmails.net', 'yopmail.com', 'yopmail.net', 'yopmail.fr', 'cool.fr.nf', 'jetable.fr.nf', 'nospam.ze.tc',
  'trashmail.com', 'trashmail.net', 'trashmail.de', 'trashmail.io', 'trash-mail.com', 'getnada.com', 'nada.email', 'dispostable.com',
  'maildrop.cc', 'mailnesia.com', 'mailcatch.com', 'throwawaymail.com', 'fakeinbox.com', 'fakemail.net', 'mintemail.com',
  'mohmal.com', 'emailondeck.com', 'burnermail.io', 'spamgourmet.com', 'discard.email', 'discardmail.com', 'moakt.com',
  'inboxkitten.com', '1secmail.com', '1secmail.org', '1secmail.net', 'emailfake.com', 'generator.email', 'getairmail.com',
  'mailpoof.com', 'mail.tm', 'mail.gw', 'byom.de', 'spambox.us', 'spamdecoy.net', 'mvrht.net', 'harakirimail.com',
  'mailexpire.com', 'tempinbox.com', 'emailtemporanea.net', 'correotemporal.org', 'wegwerfmail.de', 'einrot.com',
  'mail-temp.com', 'dropmail.me', 'minuteinbox.com', 'luxusmail.org', 'tempmailaddress.com', 'linshiyouxiang.net', 'bccto.me',
  'chacuo.net', '027168.com', 'nwytg.net', 'zwoho.com', 'mailnull.com', 'anonbox.net', 'owlymail.com', 'emltmp.com', 'tmpbox.net',
]);

const resolver = new Resolver({ timeout: 3000, tries: 2 });
const seen = new Map<string, boolean>(); // domain → takes mail (kept a while: a flood of one domain asks DNS once)
setInterval(() => seen.clear(), 3600_000).unref();

const isThrowaway = (domain: string) => {
  for (let d = domain; d.includes('.'); d = d.slice(d.indexOf('.') + 1)) if (THROWAWAY.has(d)) return true;
  return false;
};

async function takesMail(domain: string): Promise<boolean> {
  try {
    const mx = await resolver.resolveMx(domain);
    return mx.some((r) => r.exchange && r.exchange !== '.'); // (a lone empty exchange is a "null MX": no mail here)
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOTFOUND') return false; // no such domain
    if (code !== 'ENODATA') return true; // DNS trouble: let it through
    // no MX: mail goes to the domain's own address, if it has one
    const has = (p: Promise<string[]>) => p.then((a) => a.length > 0, () => false);
    return (await has(resolver.resolve4(domain))) || has(resolver.resolve6(domain));
  }
}

/** Whether mail to `email` (already cleaned: lowercase, one @) could arrive. */
export async function mailable(email: string): Promise<boolean> {
  const domain = email.slice(email.lastIndexOf('@') + 1);
  if (!domain.includes('.') || isThrowaway(domain)) return false;
  const known = seen.get(domain);
  if (known !== undefined) return known;
  const ok = await takesMail(domain);
  if (seen.size < 20_000) seen.set(domain, ok);
  return ok;
}
