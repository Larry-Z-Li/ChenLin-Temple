/**
 * Deity definitions. No figures are generated in code: each altar shows an empty plinth
 * with a name plate until a model is listed in /assets/models/index.json, e.g.
 *   { "manjushri": "manjushri.glb" }
 * Models are auto-scaled to `height` metres and placed facing south.
 */
export type DeityId =
  | 'manjushri'
  | 'avalokiteshvara'
  | 'cintamanicakra'
  | 'chenrezig'
  | 'qianshou'
  | 'cundi'
  | 'daikokuten'
  | 'marici'
  | 'vairocana'
  | 'akshobhya'
  | 'ratnasambhava'
  | 'amitabha'
  | 'amoghasiddhi'
  | 'sarvanivarana'
  | 'akashagarbha'
  | 'samantabhadra'
  | 'bhaisajyaguru'
  | 'vajrapani'
  | 'ksitigarbha'
  | 'maitreya'
  | 'tara'
  | 'whitetara'
  | 'acala'
  | 'ragaraja'
  | 'kurukulla'
  | 'padmasambhava'
  | 'sanmendaikoku'
  | 'vaisravana'
  | 'jambhala'
  | 'mahasthamaprapta'
  | 'shakyamuni'
  | 'kalachakra'
  | 'kukai';

export interface DeityDef {
  nameKey: string;
  /** Target height (m) a loaded model is scaled to, excluding the plinth. */
  height: number;
  /** Its own base in the model (a throne), this many metres across at its height: no plinth, `height` its whole height
   * with that base, and alone in a hall its altar is made as deep as the throne plus a metre (see hall.ts). */
  base?: number;
}

export const DEITIES: Record<DeityId, DeityDef> = {
  manjushri: { nameKey: 'deity.manjushri', height: 2.8 },
  avalokiteshvara: { nameKey: 'deity.avalokiteshvara', height: 2.8 },
  cintamanicakra: { nameKey: 'deity.cintamanicakra', height: 2.8 },
  chenrezig: { nameKey: 'deity.chenrezig', height: 2.8 }, // 四臂觀音 (Chenrezig)
  qianshou: { nameKey: 'deity.qianshou', height: 2.8 }, // 千手千眼觀世音菩薩
  cundi: { nameKey: 'deity.cundi', height: 3.4 },
  daikokuten: { nameKey: 'deity.daikokuten', height: 2.8 },
  marici: { nameKey: 'deity.marici', height: 3.0 }, // (the hall's patron, a little taller than the two either side)
  vairocana: { nameKey: 'deity.vairocana', height: 3.0 }, // (was 3.6, for the old 五方佛殿's taller walls: too big under a gate hall's)
  akshobhya: { nameKey: 'deity.akshobhya', height: 2.97 }, // (was 3.2, then 2.7; 110% of that, asked)
  ratnasambhava: { nameKey: 'deity.ratnasambhava', height: 3.2 },
  amitabha: { nameKey: 'deity.amitabha', height: 3.2 },
  amoghasiddhi: { nameKey: 'deity.amoghasiddhi', height: 3.2 },
  // the eight great bodhisattvas around the mandala
  sarvanivarana: { nameKey: 'deity.sarvanivarana', height: 2.8 },
  akashagarbha: { nameKey: 'deity.akashagarbha', height: 2.8 },
  samantabhadra: { nameKey: 'deity.samantabhadra', height: 2.8 },
  bhaisajyaguru: { nameKey: 'deity.bhaisajyaguru', height: 3.0 },
  vajrapani: { nameKey: 'deity.vajrapani', height: 2.8 },
  ksitigarbha: { nameKey: 'deity.ksitigarbha', height: 2.8 },
  maitreya: { nameKey: 'deity.maitreya', height: 2.8 },
  tara: { nameKey: 'deity.tara', height: 2.6 }, // 綠度母 Green Tārā
  whitetara: { nameKey: 'deity.whitetara', height: 2.6 }, // 白度母 White Tārā
  acala: { nameKey: 'deity.acala', height: 2.8 }, // 不動明王
  ragaraja: { nameKey: 'deity.ragaraja', height: 2.8 }, // 愛染明王
  kurukulla: { nameKey: 'deity.kurukulla', height: 2.6 }, // 咕嚕咕咧佛母 (作明佛母)
  padmasambhava: { nameKey: 'deity.padmasambhava', height: 2.8 }, // 蓮花生大師
  sanmendaikoku: { nameKey: 'deity.sanmendaikoku', height: 2.8 }, // 三面大黑天
  vaisravana: { nameKey: 'deity.vaisravana', height: 2.8 }, // 毘沙門天 (多聞天王)
  jambhala: { nameKey: 'deity.jambhala', height: 2.6 }, // 黃財神 (藏巴拉)
  mahasthamaprapta: { nameKey: 'deity.mahasthamaprapta', height: 2.8 }, // 大勢至菩薩
  shakyamuni: { nameKey: 'deity.shakyamuni', height: 3.0 }, // 釋迦如來
  kalachakra: { nameKey: 'deity.kalachakra', height: 4.0, base: 3.6 }, // (4 m, was 3.2: "too small", asked 2026-12-11; as tall as fits under the hall's ceiling with the canopy over him) 時輪金剛 with 毘濕縛母, on his own lotus (pieced together in the mock: scripts/bake-kalachakra.py)
  // 弘法大師 空海, seated, 2.1 m ("at least 2 meters", asked; 1.4 first) (no throne of his own: he sits on a big side table by
  // 東密殿's east wall, SIDE_STATUES)
  kukai: { nameKey: 'deity.kukai', height: 2.1, base: 0 },
};

/**
 * Statues seated on a big table against a hall's side wall, facing into the hall, under the wall's first thangka (the one
 * nearest the altar; it hangs behind him: moved past his table, then put back, asked): `side` 1 the right as you face the
 * altar (+x in the hall's frame), −1 the left (hallFurnishings.ts). The deity viewer pans to it after the altar's
 * (activities/deityViewer.ts).
 */
export const SIDE_STATUES: { hall: string; side: 1 | -1; id: DeityId }[] = [
  { hall: 'dongmi', side: 1, id: 'kukai' }, // (asked: Kūkai, 東密's founder, by the east wall)
];
