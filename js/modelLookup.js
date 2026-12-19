// Comprehensive raw device model code -> commercial marketing name dictionary
const MODEL_CODE_MAP = {
  // Vivo / iQOO
  'V2352A': 'iQOO Z9 Turbo',
  'V2353A': 'iQOO Z9',
  'V2354A': 'iQOO Z9x',
  'V2408A': 'iQOO 13',
  'V2309A': 'iQOO 12',
  'V2308A': 'iQOO 12 Pro',
  'V2324A': 'iQOO Neo9',
  'V2324HA': 'iQOO Neo9 Pro',
  'V2339A': 'iQOO Neo9S Pro',
  'V2405A': 'Vivo X200',
  'V2415A': 'Vivo X200 Pro',
  'V2309': 'Vivo X100',
  'V2324': 'Vivo X100 Pro',
  'V2366GA': 'Vivo X100 Ultra',
  'V2337A': 'Vivo X Fold3',
  'V2337HA': 'Vivo X Fold3 Pro',

  // Xiaomi / Redmi / POCO
  '2410DPN6CC': 'Xiaomi 15 Pro',
  '24129PN74C': 'Xiaomi 15',
  '24129PN74G': 'Xiaomi 15',
  '25010PN30C': 'Xiaomi 15 Ultra',
  '23127PN0CC': 'Xiaomi 14',
  '23127PN0CG': 'Xiaomi 14',
  '23116PN5BC': 'Xiaomi 14 Pro',
  '24030PN60C': 'Xiaomi 14 Ultra',
  '24030PN60G': 'Xiaomi 14 Ultra',
  '2211133C': 'Xiaomi 13',
  '2211133G': 'Xiaomi 13',
  '2210132C': 'Xiaomi 13 Pro',
  '2304FPN6DC': 'Xiaomi 13 Ultra',
  '2312DRAABC': 'Redmi Note 13 Pro 5G',
  '2312DRA50C': 'Redmi Note 13 Pro 5G',
  '2312DRA50G': 'Redmi Note 13 Pro 5G',
  '23090RA98C': 'Redmi Note 13 Pro+ 5G',
  '23090RA98G': 'Redmi Note 13 Pro+ 5G',
  '2311DRK48C': 'Redmi K70E',
  '23113RKC6C': 'Redmi K70',
  '23117RK66C': 'Redmi K70 Pro',
  '2407FRK8EC': 'Redmi K70 Ultra',
  '24117RK2CC': 'Redmi K80',
  '24122RKC7C': 'Redmi K80 Pro',
  '24069RA21C': 'Redmi Turbo 3',
  '2311DRK48G': 'POCO X6 Pro 5G',
  '23122PCD1G': 'POCO X6 5G',
  '24069PC21G': 'POCO F6',
  '23113RKC6G': 'POCO F6 Pro',

  // OPPO / OnePlus / Realme
  'PHZ110': 'OPPO Find X7',
  'PHY110': 'OPPO Find X7 Ultra',
  'PKB110': 'OPPO Find X8',
  'PKC110': 'OPPO Find X8 Pro',
  'PJD110': 'OnePlus 12',
  'CPH2581': 'OnePlus 12',
  'PJZ110': 'OnePlus 13',
  'PJA110': 'OnePlus Ace 3',
  'PJF110': 'OnePlus Ace 3V',
  'RMX3800': 'Realme GT5 Pro',
  'RMX3851': 'Realme GT6',

  // Samsung
  'SM-S928B': 'Galaxy S24 Ultra',
  'SM-S928N': 'Galaxy S24 Ultra',
  'SM-S9280': 'Galaxy S24 Ultra',
  'SM-S926B': 'Galaxy S24+',
  'SM-S921B': 'Galaxy S24',
  'SM-S938B': 'Galaxy S25 Ultra',
  'SM-S918B': 'Galaxy S23 Ultra'
};

export function mapModelCodeToMarketing(rawModel) {
  if (!rawModel) return '';
  const input = String(rawModel).trim();
  if (!input) return '';

  // Preserve trailing region tag e.g. "(China)", "(Global)", "(India)"
  const regionMatch = input.match(/\s*(\([^)]+\))\s*$/);
  const regionSuffix = regionMatch ? ` ${regionMatch[1]}` : '';
  const baseText = regionMatch ? input.slice(0, regionMatch.index).trim() : input;

  // Check exact base match first
  const upperBase = baseText.toUpperCase();
  if (MODEL_CODE_MAP[upperBase]) {
    return `${MODEL_CODE_MAP[upperBase]}${regionSuffix}`;
  }

  // Check token-by-token (e.g. "Vivo V2352A" -> token "V2352A" -> "iQOO Z9 Turbo")
  const tokens = baseText.split(/\s+/);
  for (const token of tokens) {
    const cleanToken = token.replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
    if (MODEL_CODE_MAP[cleanToken]) {
      return `${MODEL_CODE_MAP[cleanToken]}${regionSuffix}`;
    }
  }

  return input;
}
