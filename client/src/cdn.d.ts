/** The CDN the assets come from (R2 at assets.chenlin9.com), or '' to use our own server (see vite.config.ts). */
declare const __ASSET_CDN__: string;
/** Each asset's ('folder/file') content fingerprint: its link on the CDN is <cdn>/<hash>/<folder>/<file>. */
declare const __ASSET_HASHES__: Record<string, string>;
/** Build id baked at compile time (Render commit, or a timestamp fallback). Empty in local `vite` dev. */
declare const __BUILD__: string;
