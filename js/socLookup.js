// Dynamic SoC mapping helper: resolves marketing name while preserving raw chip code (e.g. "QTI SM8635")
const SOC_MAP = [
  // Qualcomm Snapdragon
  [/SM8750/i, 'Snapdragon 8 Elite'],
  [/SM8650/i, 'Snapdragon 8 Gen 3'],
  [/SM8635/i, 'Snapdragon 8s Gen 3'],
  [/SM8550/i, 'Snapdragon 8 Gen 2'],
  [/SM8475/i, 'Snapdragon 8+ Gen 1'],
  [/SM8450/i, 'Snapdragon 8 Gen 1'],
  [/SM8350/i, 'Snapdragon 888'],
  [/SM8250/i, 'Snapdragon 865 / 870'],
  [/SM7675/i, 'Snapdragon 7+ Gen 3'],
  [/SM7550/i, 'Snapdragon 7 Gen 3'],
  [/SM7475/i, 'Snapdragon 7+ Gen 2'],
  [/SM7450/i, 'Snapdragon 7 Gen 1'],
  [/SM7325/i, 'Snapdragon 778G'],
  [/SM6450/i, 'Snapdragon 6 Gen 1'],
  [/SM4450/i, 'Snapdragon 4 Gen 2'],
  // MediaTek Dimensity
  [/MT6991/i, 'Dimensity 9400'],
  [/MT6989/i, 'Dimensity 9300 / 9300+'],
  [/MT6985/i, 'Dimensity 9200 / 9200+'],
  [/MT6983/i, 'Dimensity 9000 / 9000+'],
  [/MT6897/i, 'Dimensity 8300 / 8350'],
  [/MT6896/i, 'Dimensity 8200'],
  [/MT6895/i, 'Dimensity 8100'],
  [/MT6877/i, 'Dimensity 1080 / 7050'],
  [/MT6855/i, 'Dimensity 930 / 7020'],
  // Google Tensor
  [/Tensor\s*G4/i, 'Google Tensor G4'],
  [/Tensor\s*G3/i, 'Google Tensor G3'],
  [/Tensor\s*G2/i, 'Google Tensor G2'],
  // Samsung Exynos
  [/S5E9945/i, 'Exynos 2400'],
  [/S5E9925/i, 'Exynos 2200'],
  [/S5E8845/i, 'Exynos 1480'],
  [/S5E8835/i, 'Exynos 1380'],
  // Apple Silicon (if ever synced)
  [/A18\s*Pro/i, 'Apple A18 Pro'],
  [/A17\s*Pro/i, 'Apple A17 Pro']
];

export function resolveSocName(rawSoc, marketingFromApp) {
  const raw = rawSoc ? String(rawSoc).trim() : '';
  const appMarketing = marketingFromApp ? String(marketingFromApp).trim() : '';

  if (appMarketing) {
    if (raw && !appMarketing.toLowerCase().includes(raw.toLowerCase())) {
      return `${appMarketing} (${raw})`;
    }
    return appMarketing;
  }

  if (!raw) return '—';

  for (const [regex, marketing] of SOC_MAP) {
    if (regex.test(raw)) {
      if (raw.toLowerCase().includes(marketing.toLowerCase())) {
        return raw;
      }
      return `${marketing} (${raw})`;
    }
  }

  return raw;
}
