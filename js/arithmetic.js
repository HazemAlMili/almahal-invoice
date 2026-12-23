// Exact integer-piastre arithmetic and Egyptian Arabic number formatting (zero float drift)

const ARABIC_INDIC_MAP = {
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
  "٫": ".",
  "،": ".",
  ",": ".",
};

export function normalizeNumericInput(raw) {
  if (raw === null || raw === undefined) return "";
  let s = String(raw).trim();
  if (!s) return "";
  s = s.replace(/[٠-٩۰-۹٫،,]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch);
  // Remove spaces and currency artifacts
  s = s.replace(/\s+/g, "");
  // If multiple dots exist, treat all but last as thousands separators
  const parts = s.split(".");
  if (parts.length > 2) {
    const decimal = parts.pop();
    s = parts.join("") + "." + decimal;
  }
  return s;
}

/**
 * Parses a decimal string into { numerator: BigInt, scale: number }
 * Returns null when empty, invalid, or negative.
 */
export function parseUnsignedDecimal(raw) {
  const normalized = normalizeNumericInput(raw);
  if (!normalized || !/^(?:\d+\.?\d*|\.\d+)$/.test(normalized)) {
    return null;
  }
  const [intPartRaw, fracPartRaw = ""] = normalized.split(".");
  const intPart = intPartRaw || "0";
  const fracPart = fracPartRaw.replace(/0+$/, "");
  const digits = intPart + fracPart;
  return {
    numerator: BigInt(digits || "0"),
    scale: fracPart.length,
  };
}

/**
 * Converts a price string/number (in EGP) to exact integer piastres using round-half-up.
 */
export function toPiastres(raw) {
  const parsed = parseUnsignedDecimal(raw);
  if (!parsed) return 0;
  const { numerator, scale } = parsed;
  if (scale <= 2) {
    const factor = 10n ** BigInt(2 - scale);
    return Number(numerator * factor);
  }
  const divisor = 10n ** BigInt(scale - 2);
  const half = divisor / 2n;
  return Number((numerator + half) / divisor);
}

/**
 * Multiplies quantity * unitPrice (both EGP decimals) -> exact integer piastres (round-half-up).
 * Handles cases like 0.1 * 3 = 30, 19.95 * 3 = 5985, 0.25 * 450 = 11250 without float error.
 */
export function calculateLineTotalPiastres(quantityRaw, unitPriceRaw) {
  const qty = parseUnsignedDecimal(quantityRaw);
  const price = parseUnsignedDecimal(unitPriceRaw);
  if (!qty || !price) return 0;
  if (qty.numerator === 0n || price.numerator === 0n) return 0;

  const product = qty.numerator * price.numerator;
  const totalScale = qty.scale + price.scale;

  if (totalScale <= 2) {
    const factor = 10n ** BigInt(2 - totalScale);
    return Number(product * factor);
  }

  const divisor = 10n ** BigInt(totalScale - 2);
  const half = divisor / 2n;
  return Number((product + half) / divisor);
}

/**
 * Computes line totals, subtotal, clamped discount, and grand total in exact integer piastres.
 */
export function calculateInvoiceTotals(items, discountRaw = 0, discountEnabled = false) {
  let subtotalPiastres = 0;
  const lineTotalsPiastres = (items || []).map((item) => {
    const linePiastres = calculateLineTotalPiastres(item?.quantity, item?.unitPrice);
    subtotalPiastres += linePiastres;
    return linePiastres;
  });

  const rawDiscountPiastres = discountEnabled ? toPiastres(discountRaw) : 0;
  const appliedDiscountPiastres = Math.min(Math.max(0, rawDiscountPiastres), subtotalPiastres);
  const grandTotalPiastres = Math.max(0, subtotalPiastres - appliedDiscountPiastres);

  return {
    lineTotalsPiastres,
    subtotalPiastres,
    discountPiastres: appliedDiscountPiastres,
    grandTotalPiastres,
    discountWasClamped: discountEnabled && rawDiscountPiastres > subtotalPiastres,
  };
}

/**
 * Splits integer piastres into { pounds, piastres } with zero-padded piastres ("00"–"99").
 */
export function splitEgp(piastresInt, useThousands = true) {
  const safe = Math.max(0, Math.round(Number(piastresInt) || 0));
  const rawPounds = Math.floor(safe / 100);
  const rawPiastres = safe % 100;
  return {
    rawPounds,
    rawPiastres,
    pounds: useThousands ? rawPounds.toLocaleString("en-US") : String(rawPounds),
    piastres: String(rawPiastres).padStart(2, "0"),
  };
}

/**
 * Formats integer piastres as "1,234.50" (Western Arabic digits with tabular spacing).
 */
export function formatEgp(piastresInt, useThousands = true) {
  const { pounds, piastres } = splitEgp(piastresInt, useThousands);
  return `${pounds}.${piastres}`;
}

export function formatQuantityDisplay(raw) {
  const parsed = parseUnsignedDecimal(raw);
  if (!parsed) return "";
  const s = normalizeNumericInput(raw);
  const [intPartRaw, fracPartRaw] = s.split(".");
  const intPart = String(BigInt(intPartRaw || "0"));
  if (!fracPartRaw) return intPart;
  const trimmedFrac = fracPartRaw.replace(/0+$/, "");
  return trimmedFrac ? `${intPart}.${trimmedFrac}` : intPart;
}

// ---------------------------------------------------------------------------
// Arabic Tafqeet (Egyptian Pounds & Piastres in words)
// ---------------------------------------------------------------------------

const ONES_MASC = [
  "",
  "واحد",
  "اثنان",
  "ثلاثة",
  "أربعة",
  "خمسة",
  "ستة",
  "سبعة",
  "ثمانية",
  "تسعة",
  "عشرة",
  "أحد عشر",
  "اثنا عشر",
  "ثلاثة عشر",
  "أربعة عشر",
  "خمسة عشر",
  "ستة عشر",
  "سبعة عشر",
  "ثمانية عشر",
  "تسعة عشر",
];

const TENS = [
  "",
  "",
  "عشرون",
  "ثلاثون",
  "أربعون",
  "خمسون",
  "ستون",
  "سبعون",
  "ثمانون",
  "تسعون",
];

const HUNDREDS = [
  "",
  "مائة",
  "مائتان",
  "ثلاثمائة",
  "أربعمائة",
  "خمسمائة",
  "ستمائة",
  "سبعمائة",
  "ثمانمائة",
  "تسعمائة",
];

function convertTriplet(n) {
  const num = Math.floor(n);
  if (num === 0) return "";
  const parts = [];
  const h = Math.floor(num / 100);
  const rem = num % 100;

  if (h > 0) parts.push(HUNDREDS[h]);

  if (rem > 0) {
    if (rem < 20) {
      parts.push(ONES_MASC[rem]);
    } else {
      const t = Math.floor(rem / 10);
      const o = rem % 10;
      if (o > 0) {
        parts.push(`${ONES_MASC[o]} و${TENS[t]}`);
      } else {
        parts.push(TENS[t]);
      }
    }
  }
  return parts.join(" و");
}

function integerToArabicWords(value) {
  const num = Math.floor(Math.max(0, value));
  if (num === 0) return "صفر";

  const scales = [
    { divisor: 1_000_000_000, one: "مليار", two: "ملياران", plural: "مليارات", acc: "ملياراً" },
    { divisor: 1_000_000, one: "مليون", two: "مليونان", plural: "ملايين", acc: "مليوناً" },
    { divisor: 1_000, one: "ألف", two: "ألفان", plural: "آلاف", acc: "ألفاً" },
  ];

  let remainder = num;
  const segments = [];

  for (const sc of scales) {
    if (remainder >= sc.divisor) {
      const count = Math.floor(remainder / sc.divisor);
      remainder %= sc.divisor;
      if (count === 1) {
        segments.push(sc.one);
      } else if (count === 2) {
        segments.push(sc.two);
      } else {
        const lastTwo = count % 100;
        const words = convertTriplet(count);
        if (lastTwo >= 3 && lastTwo <= 10) {
          segments.push(`${words} ${sc.plural}`);
        } else if (lastTwo >= 11 && lastTwo <= 99) {
          segments.push(`${words} ${sc.acc}`);
        } else {
          segments.push(`${words} ${sc.one}`);
        }
      }
    }
  }

  if (remainder > 0) {
    segments.push(convertTriplet(remainder));
  }

  return segments.join(" و");
}

function formatPoundsPhrase(pounds) {
  if (pounds === 0) return "";
  if (pounds === 1) return "جنيه مصري واحد";
  if (pounds === 2) return "جنيهان مصريان";
  const lastTwo = pounds % 100;
  const words = integerToArabicWords(pounds);
  if (lastTwo >= 3 && lastTwo <= 10) return `${words} جنيهات مصرية`;
  if (lastTwo >= 11 && lastTwo <= 99) return `${words} جنيهاً مصرياً`;
  return `${words} جنيه مصري`;
}

function formatPiastresPhrase(piastres) {
  if (piastres === 0) return "";
  if (piastres === 1) return "قرش واحد";
  if (piastres === 2) return "قرشان";
  if (piastres >= 3 && piastres <= 10) return `${integerToArabicWords(piastres)} قروش`;
  return `${integerToArabicWords(piastres)} قرشاً`;
}

export function tafqeetEgp(piastresInt) {
  const safe = Math.max(0, Math.round(Number(piastresInt) || 0));
  if (safe === 0) return "فقط صفر جنيه مصري لا غير";

  const pounds = Math.floor(safe / 100);
  const piastres = safe % 100;
  const parts = [];
  if (pounds > 0) parts.push(formatPoundsPhrase(pounds));
  if (piastres > 0) parts.push(formatPiastresPhrase(piastres));

  return `فقط ${parts.join(" و")} لا غير`;
}
