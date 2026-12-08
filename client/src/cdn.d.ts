/** The CDN the assets come from (R2 at assets.chenlin9.com), or '' to use our own server (see vite.config.ts). */
declare const __ASSET_CDN__: string;
/** Each asset's ('folder/file') content fingerprint: its link on the CDN is <cdn>/<hash>/<folder>/<file>. */
declare const __ASSET_HASHES__: Record<string, string>;
/** Each model with a phone copy (scripts/phoneModels.mjs): its largest picture's longer side, in pixels. */
declare const __PHONE_MODELS__: Record<string, number>;
/** The image transcoder's folder on the CDN ('<cdn>/basis-<hash>/'), or '' to fetch it from our own server. */
declare const __BASIS_CDN__: string;
/** Build id baked at compile time (Render commit, or a timestamp fallback). Empty in local `vite` dev. */
declare const __BUILD__: string;
