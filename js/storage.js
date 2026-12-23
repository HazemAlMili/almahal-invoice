// Safe localStorage persistence for settings, working draft, and invoice history

export const STORAGE_KEYS = {
  settings: "almahal_settings_v1",
  draft: "almahal_draft_v1",
  history: "almahal_history_v1",
};

export const PAPER_SIZES = {
  A4: { label: "A4 (210×297 مم)", widthMm: 210, heightMm: 297, dynamicHeight: false },
  A5: { label: "A5 (148×210 مم)", widthMm: 148, heightMm: 210, dynamicHeight: false },
  "80mm": { label: "رول حراري 80 مم", widthMm: 80, heightMm: null, dynamicHeight: true },
  custom: { label: "مقاس مخصص", widthMm: 160, heightMm: 220, dynamicHeight: false },
};

export const DEFAULT_SETTINGS = {
  shopName: "المحل",
  invoiceTitle: "فاتورة مبيعات",
  paperSize: "A4",
  customWidthMm: 160,
  customHeightMm: 220,
  paperTheme: "ivory", // "ivory" | "linen" | "classic"
  splitEgp: false,
  showSerial: true,
  showDiscount: false,
  showNotes: false,
  showSignature: false,
  showTafqeet: true,
  nextInvoiceNumber: 1,
  lastExportFormat: "pdf", // "pdf" | "png" | "jpeg" | "text"
};

export function getTodayLocalIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function createEmptyItem() {
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `item-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    name: "",
    unitPrice: "",
    quantity: "1",
  };
}

export function createDefaultDraft(invoiceNumber = 1) {
  return {
    invoiceNumber: String(invoiceNumber),
    date: getTodayLocalIso(),
    customerName: "",
    items: [createEmptyItem()],
    discount: "",
    notes: "",
    editingHistoryId: null,
    updatedAt: new Date().toISOString(),
  };
}

export function getStorageAdapter() {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return null;
    const probeKey = "__almahal_probe__";
    ls.setItem(probeKey, "1");
    ls.removeItem(probeKey);
    return ls;
  } catch {
    return null;
  }
}

function safeReadJson(key, fallback) {
  const ls = getStorageAdapter();
  if (!ls) return fallback;
  try {
    const raw = ls.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function safeWriteJson(key, value) {
  const ls = getStorageAdapter();
  if (!ls) return { ok: false, reason: "unavailable" };
  try {
    ls.setItem(key, JSON.stringify(value));
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err?.name === "QuotaExceededError" ? "quota" : "error" };
  }
}

export function clampMm(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizeSettings(input) {
  const src = input && typeof input === "object" ? input : {};
  const validPaperSizes = new Set(["A4", "A5", "80mm", "custom"]);
  const validThemes = new Set(["ivory", "linen", "classic"]);
  const validExportFormats = new Set(["pdf", "png", "jpeg", "text"]);
  const nextNum = Math.max(1, Math.floor(Number(src.nextInvoiceNumber) || 1));

  return {
    shopName:
      typeof src.shopName === "string" && src.shopName.trim()
        ? src.shopName.trim()
        : DEFAULT_SETTINGS.shopName,
    invoiceTitle:
      typeof src.invoiceTitle === "string" && src.invoiceTitle.trim()
        ? src.invoiceTitle.trim()
        : DEFAULT_SETTINGS.invoiceTitle,
    paperSize: validPaperSizes.has(src.paperSize) ? src.paperSize : DEFAULT_SETTINGS.paperSize,
    customWidthMm: clampMm(src.customWidthMm, 58, 420, DEFAULT_SETTINGS.customWidthMm),
    customHeightMm: clampMm(src.customHeightMm, 80, 594, DEFAULT_SETTINGS.customHeightMm),
    paperTheme: validThemes.has(src.paperTheme) ? src.paperTheme : DEFAULT_SETTINGS.paperTheme,
    splitEgp: Boolean(src.splitEgp),
    showSerial: src.showSerial !== undefined ? Boolean(src.showSerial) : DEFAULT_SETTINGS.showSerial,
    showDiscount: Boolean(src.showDiscount),
    showNotes: Boolean(src.showNotes),
    showSignature: Boolean(src.showSignature),
    showTafqeet:
      src.showTafqeet !== undefined ? Boolean(src.showTafqeet) : DEFAULT_SETTINGS.showTafqeet,
    nextInvoiceNumber: nextNum,
    lastExportFormat: validExportFormats.has(src.lastExportFormat)
      ? src.lastExportFormat
      : DEFAULT_SETTINGS.lastExportFormat,
  };
}

export function normalizeDraft(input, fallbackInvoiceNumber = 1) {
  const src = input && typeof input === "object" ? input : {};
  const rawItems = Array.isArray(src.items) ? src.items : [];
  const items = rawItems
    .filter((x) => x && typeof x === "object")
    .map((x) => ({
      id: typeof x.id === "string" && x.id ? x.id : createEmptyItem().id,
      name: typeof x.name === "string" ? x.name : "",
      unitPrice: x.unitPrice !== undefined && x.unitPrice !== null ? String(x.unitPrice) : "",
      quantity: x.quantity !== undefined && x.quantity !== null ? String(x.quantity) : "1",
    }));

  return {
    invoiceNumber:
      typeof src.invoiceNumber === "string" && src.invoiceNumber.trim()
        ? src.invoiceNumber.trim()
        : String(fallbackInvoiceNumber),
    date:
      typeof src.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(src.date)
        ? src.date
        : getTodayLocalIso(),
    customerName: typeof src.customerName === "string" ? src.customerName : "",
    items: items.length > 0 ? items : [createEmptyItem()],
    discount: src.discount !== undefined && src.discount !== null ? String(src.discount) : "",
    notes: typeof src.notes === "string" ? src.notes : "",
    editingHistoryId: typeof src.editingHistoryId === "string" ? src.editingHistoryId : null,
    updatedAt: typeof src.updatedAt === "string" ? src.updatedAt : new Date().toISOString(),
  };
}

export function loadSettings() {
  return normalizeSettings(safeReadJson(STORAGE_KEYS.settings, DEFAULT_SETTINGS));
}

export function saveSettings(settings) {
  const clean = normalizeSettings(settings);
  return { ...safeWriteJson(STORAGE_KEYS.settings, clean), value: clean };
}

export function loadDraft(fallbackInvoiceNumber = 1) {
  return normalizeDraft(
    safeReadJson(STORAGE_KEYS.draft, createDefaultDraft(fallbackInvoiceNumber)),
    fallbackInvoiceNumber
  );
}

export function saveDraft(draft, fallbackInvoiceNumber = 1) {
  const clean = normalizeDraft({ ...draft, updatedAt: new Date().toISOString() }, fallbackInvoiceNumber);
  return { ...safeWriteJson(STORAGE_KEYS.draft, clean), value: clean };
}

export function loadHistory() {
  const raw = safeReadJson(STORAGE_KEYS.history, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry) => entry && typeof entry === "object" && typeof entry.id === "string");
}

export function saveHistory(history) {
  const list = Array.isArray(history) ? history : [];
  return safeWriteJson(STORAGE_KEYS.history, list);
}

export function getResolvedPaperDimensions(settings) {
  const s = normalizeSettings(settings);
  if (s.paperSize === "custom") {
    return {
      key: "custom",
      widthMm: s.customWidthMm,
      heightMm: s.customHeightMm,
      dynamicHeight: false,
      label: `${s.customWidthMm}×${s.customHeightMm} مم`,
    };
  }
  const preset = PAPER_SIZES[s.paperSize] || PAPER_SIZES.A4;
  return {
    key: s.paperSize,
    widthMm: preset.widthMm,
    heightMm: preset.heightMm,
    dynamicHeight: preset.dynamicHeight,
    label: preset.label,
  };
}

export function computeNextInvoiceNumber(currentValue, historyList, storedNext) {
  let maxNum = Math.max(1, Number(storedNext) || 1) - 1;
  const parsedCurrent = parseInt(String(currentValue || "").replace(/\D+/g, ""), 10);
  if (Number.isFinite(parsedCurrent) && parsedCurrent > maxNum) {
    maxNum = parsedCurrent;
  }
  for (const entry of historyList || []) {
    const n = parseInt(String(entry?.invoiceNumber || "").replace(/\D+/g, ""), 10);
    if (Number.isFinite(n) && n > maxNum) {
      maxNum = n;
    }
  }
  return maxNum + 1;
}

export function sanitizeFilenamePart(value) {
  return String(value || "")
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function buildInvoiceFilename(invoiceNumber, date, ext = "pdf") {
  const numPart = sanitizeFilenamePart(invoiceNumber) || "000";
  const datePart = sanitizeFilenamePart(date) || getTodayLocalIso();
  return `AlMahal-Invoice-${numPart}-${datePart}.${ext}`;
}
