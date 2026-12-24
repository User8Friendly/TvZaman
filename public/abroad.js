// For visitors outside the TV's countries: the Arab country with the most migrants where they are.
// Source: UN DESA, International Migrant Stock 2024 (CC BY 3.0 IGO). Each line: how many, then the runner-up.
// Written by scripts/visitor-countries.mjs. A country that isn't here gets the TV's usual first country.
export const ABROAD = {
  AD: 'MA', // Andorra: MA 536
  AG: 'SY', // Antigua and Barbuda: SY 263
  AM: 'SY', // Armenia: SY 6,993, IQ 1,346
  AR: 'SY', // Argentina: SY 1,338, LB 616
  AT: 'SY', // Austria: SY 90,968, IQ 17,372
  AU: 'IQ', // Australia: IQ 112,467, LB 93,967
  BD: 'BH', // Bangladesh: BH 40,631
  BE: 'MA', // Belgium: MA 246,575, SY 50,068
  BG: 'SY', // Bulgaria: SY 24,543, IQ 1,910
  BR: 'LB', // Brazil: LB 14,879, SY 8,237
  CA: 'SY', // Canada: SY 125,767, IQ 98,416
  CD: 'SD', // Democratic Republic of the Congo: SD 6,115
  CF: 'SD', // Central African Republic: SD 22,100
  CG: 'MR', // Congo: MR 3,111, LB 1,152
  CH: 'SY', // Switzerland: SY 29,396, MA 21,949
  CL: 'PS', // Chile: PS 927, SY 644
  CN: 'YE', // China: YE 4,407, EG 1,423
  CO: 'LB', // Colombia: LB 560, SA 213
  CR: 'LB', // Costa Rica: LB 127
  CW: 'LB', // Curaçao: LB 410
  CY: 'SY', // Cyprus: SY 12,150, EG 5,473
  CZ: 'SY', // Czechia: SY 1,713, EG 1,315
  DE: 'SY', // Germany: SY 860,697, IQ 263,918
  DJ: 'YE', // Djibouti: YE 5,600
  DK: 'SY', // Denmark: SY 34,528, IQ 21,857
  DO: 'LB', // Dominican Republic: LB 166
  EC: 'SY', // Ecuador: SY 283, LB 183
  EE: 'SY', // Estonia: SY 177, EG 164
  ER: 'SD', // Eritrea: SD 163
  ES: 'MA', // Spain: MA 1,088,408, DZ 83,122
  ET: 'SD', // Ethiopia: SD 88,958, YE 2,503
  FI: 'IQ', // Finland: IQ 21,546, SY 7,325
  FR: 'DZ', // France: DZ 1,405,235, MA 1,066,129
  GA: 'LB', // Gabon: LB 2,710, MA 774
  GB: 'IQ', // United Kingdom: IQ 99,203
  GF: 'DZ', // French Guiana: DZ 442
  GH: 'LB', // Ghana: LB 1,290
  GI: 'MA', // Gibraltar: MA 1,015
  GM: 'MR', // Gambia: MR 3,992
  GN: 'DZ', // Guinea: DZ 6,542, MR 1,070
  GP: 'SY', // Guadeloupe: SY 268, LB 229
  GR: 'SY', // Greece: SY 45,531, EG 30,630
  GW: 'MR', // Guinea-Bissau: MR 342
  HN: 'PS', // Honduras: PS 159
  HR: 'EG', // Croatia: EG 221, SY 159
  HU: 'SY', // Hungary: SY 3,177, EG 2,619
  ID: 'SA', // Indonesia: SA 8,877, IQ 536
  IL: 'MA', // Israel: MA 190,607, IQ 77,676
  IN: 'AE', // India: AE 19,941, SA 10,381
  IR: 'IQ', // Iran (Islamic Republic of): IQ 55,516
  IS: 'SY', // Iceland: SY 423, MA 396
  IT: 'MA', // Italy: MA 472,734, EG 157,018
  JP: 'EG', // Japan: EG 2,236, SY 1,451
  KE: 'SD', // Kenya: SD 9,381
  KZ: 'AE', // Kazakhstan: AE 724
  LC: 'SY', // Saint Lucia: SY 126
  LK: 'KW', // Sri Lanka: KW 1,772, AE 1,707
  LR: 'LB', // Liberia: LB 635
  LT: 'SY', // Lithuania: SY 454
  LU: 'MA', // Luxembourg: MA 2,887, SY 2,124
  MD: 'SY', // Republic of Moldova: SY 359
  MK: 'EG', // North Macedonia: EG 1,978
  ML: 'MR', // Mali: MR 27,160, AE 3,990
  MQ: 'SY', // Martinique: SY 171, DZ 112
  MT: 'LY', // Malta: LY 6,607, SY 5,635
  MX: 'LB', // Mexico: LB 893, MA 515
  MY: 'YE', // Malaysia: YE 3,228, SY 2,759
  NA: 'DZ', // Namibia: DZ 536, SD 220
  NC: 'TN', // New Caledonia: TN 696, DZ 652
  NE: 'SD', // Niger: SD 2,286, DZ 758
  NI: 'DZ', // Nicaragua: DZ 121
  NL: 'MA', // Netherlands: MA 176,423, SY 153,160
  NO: 'SY', // Norway: SY 34,690, IQ 26,194
  NZ: 'IQ', // New Zealand: IQ 5,423, AE 2,976
  PA: 'LB', // Panama: LB 964, SY 502
  PE: 'PS', // Peru: PS 368
  PF: 'DZ', // French Polynesia: DZ 681
  PK: 'IQ', // Pakistan: IQ 233
  PL: 'EG', // Poland: EG 3,184, SY 1,142
  PT: 'MA', // Portugal: MA 2,538, SY 597
  RO: 'SY', // Romania: SY 4,280, IQ 1,077
  RS: 'LY', // Serbia: LY 220, IQ 122
  RU: 'EG', // Russian Federation: EG 5,856, SY 4,697
  SE: 'SY', // Sweden: SY 243,388, IQ 150,470
  SI: 'SY', // Slovenia: SY 280, EG 161
  SK: 'SY', // Slovakia: SY 314, EG 283
  SL: 'LB', // Sierra Leone: LB 545
  SN: 'MR', // Senegal: MR 47,547, DZ 4,447
  SO: 'YE', // Somalia: YE 17,680
  SS: 'SD', // South Sudan: SD 608,817, EG 5,465
  SX: 'LB', // Sint Maarten (Dutch part): LB 353
  TD: 'SD', // Chad: SD 1,071,034, LY 1,708
  TG: 'MR', // Togo: MR 145
  TJ: 'DZ', // Tajikistan: DZ 128
  TR: 'SY', // Türkiye: SY 3,563,983, IQ 403,670
  UA: 'SY', // Ukraine: SY 3,832, JO 3,825
  UG: 'SD', // Uganda: SD 141,990
  US: 'IQ', // United States of America: IQ 272,370, EG 262,714
  VE: 'SY', // Venezuela (Bolivarian Republic of): SY 14,059, LB 6,732
  ZA: 'EG', // South Africa: EG 2,476, DZ 855
  ZM: 'EG', // Zambia: EG 265
};
