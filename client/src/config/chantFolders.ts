import type { DeityId } from './deities';

/**
 * Chant folder(s) from /assets/chants/index.json for a deity in cultivation.
 * Folder ids are thematic (often shared: all Guanyin forms → `guanyin`), not 1:1 with DeityId.
 */
const DEITY_CHANT_FOLDERS: Partial<Record<DeityId, string | readonly string[]>> = {
  manjushri: 'zhihui',
  akashagarbha: 'zhihui',
  samantabhadra: 'zhihui',
  ksitigarbha: 'dizang',
  cundi: 'cundi',
  marici: 'marici',
  bhaisajyaguru: 'changshou',
  chenrezig: 'guanyin',
  cintamanicakra: 'guanyin',
  qianshou: 'guanyin',
  avalokiteshvara: 'guanyin',
  tara: 'dumu',
  whitetara: 'dumu',
  kurukulla: 'dumu',
  acala: 'mingwang',
  ragaraja: 'mingwang',
  daikokuten: 'mingwang',
  sanmendaikoku: 'mingwang',
  jambhala: 'mingwang',
  vaisravana: 'mingwang',
  vajrapani: 'mingwang',
  shakyamuni: 'fo',
  amitabha: 'fo',
  vairocana: 'fo',
  akshobhya: 'fo',
  ratnasambhava: 'fo',
  amoghasiddhi: 'fo',
  maitreya: 'fo',
  mahasthamaprapta: 'fo',
  padmasambhava: 'fo',
  sarvanivarana: 'fo',
};

/** Folder ids to show for this deity while cultivating; empty if none are mapped. */
export function chantFoldersForDeity(id: DeityId): string[] {
  const v = DEITY_CHANT_FOLDERS[id];
  if (v == null) return [];
  return typeof v === 'string' ? [v] : [...v];
}
