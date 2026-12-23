import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  calculateInvoiceTotals,
  calculateLineTotalPiastres,
  formatEgp,
  splitEgp,
  tafqeetEgp,
  toPiastres,
} from "../js/arithmetic.js";
import {
  buildInvoiceFilename,
  computeNextInvoiceNumber,
  loadDraft,
  loadHistory,
  loadSettings,
  saveDraft,
  saveHistory,
  saveSettings,
} from "../js/storage.js";
import { buildWhatsappText, computePageSlices, executeShareDecision } from "../js/pdf-export.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

// ---------------------------------------------------------------------------
// 1. Strict Hard Constraint: Zero logo upload UI anywhere
// ---------------------------------------------------------------------------
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const appJs = fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8");
const renderJs = fs.readFileSync(path.join(ROOT, "js/invoice-render.js"), "utf8");

for (const [name, content] of [
  ["index.html", html],
  ["js/app.js", appJs],
  ["js/invoice-render.js", renderJs],
]) {
  assert.equal(/type\s*=\s*["']file["']/i.test(content), false, `${name} must not contain file input`);
  assert.equal(/FileReader/i.test(content), false, `${name} must not contain FileReader`);
  assert.equal(/رفع\s*الشعار|تغيير\s*الشعار|حذف\s*الشعار|إزالة\s*الشعار/.test(content), false, `${name} must not contain logo upload labels`);
  assert.equal(/ondrop|addEventListener\(["']drop["']/i.test(content), false, `${name} must not contain drag-and-drop logo upload`);
}
console.log("PASS: No logo upload UI found in HTML/JS");

// ---------------------------------------------------------------------------
// 2. Exact Arithmetic Edge Cases (integer piastres, zero float drift)
// ---------------------------------------------------------------------------
assert.equal(calculateLineTotalPiastres("3", "0.1"), 30, "0.1 * 3 must be 30 piastres (0.30)");
assert.equal(calculateLineTotalPiastres("3", "19.95"), 5985, "19.95 * 3 must be 5985 piastres (59.85)");
assert.equal(calculateLineTotalPiastres("0.25", "450"), 11250, "0.25 * 450 must be 11250 piastres (112.50)");
assert.equal(calculateLineTotalPiastres("٠.٢٥", "٤٥٠"), 11250, "Arabic-Indic numerals must work");
assert.equal(calculateLineTotalPiastres("0,5", "180,50"), 9025, "Comma decimals must work");
assert.equal(calculateLineTotalPiastres("", "100"), 0, "Empty qty must be 0");
assert.equal(calculateLineTotalPiastres("2", ""), 0, "Empty price must be 0");
assert.equal(calculateLineTotalPiastres("0", "250"), 0, "Zero qty must be 0");
assert.equal(calculateLineTotalPiastres("2", "0"), 0, "Zero price must be 0");
assert.equal(calculateLineTotalPiastres("1000", "1234.56"), 123456000, "Large total exactness");

// Piastre rollover 0.99 + 0.01 = 1.00
const rollover = calculateInvoiceTotals([
  { quantity: "1", unitPrice: "0.99" },
  { quantity: "1", unitPrice: "0.01" },
]);
assert.equal(rollover.subtotalPiastres, 100);
assert.equal(formatEgp(rollover.grandTotalPiastres), "1.00");

// Discount > subtotal clamped to 0
const clamped = calculateInvoiceTotals(
  [{ quantity: "1", unitPrice: "50" }],
  "120",
  true
);
assert.equal(clamped.subtotalPiastres, 5000);
assert.equal(clamped.discountPiastres, 5000);
assert.equal(clamped.grandTotalPiastres, 0);
assert.equal(clamped.discountWasClamped, true);

// Split EGP formatting & zero padding
assert.deepEqual(splitEgp(0), { rawPounds: 0, rawPiastres: 0, pounds: "0", piastres: "00" });
assert.deepEqual(splitEgp(5), { rawPounds: 0, rawPiastres: 5, pounds: "0", piastres: "05" });
assert.deepEqual(splitEgp(12550), { rawPounds: 125, rawPiastres: 50, pounds: "125", piastres: "50" });
assert.deepEqual(splitEgp(123456789), {
  rawPounds: 1234567,
  rawPiastres: 89,
  pounds: "1,234,567",
  piastres: "89",
});
assert.equal(toPiastres("12.345"), 1235, "Round-half-up on sub-piastre input");
console.log("PASS: Exact integer-piastre arithmetic & EGP split formatting");

// ---------------------------------------------------------------------------
// 3. Arabic Tafqeet
// ---------------------------------------------------------------------------
assert.equal(tafqeetEgp(0), "فقط صفر جنيه مصري لا غير");
assert.equal(tafqeetEgp(100), "فقط جنيه مصري واحد لا غير");
assert.equal(tafqeetEgp(200), "فقط جنيهان مصريان لا غير");
assert.equal(tafqeetEgp(500), "فقط خمسة جنيهات مصرية لا غير");
assert.equal(tafqeetEgp(12550), "فقط مائة وخمسة وعشرون جنيهاً مصرياً وخمسون قرشاً لا غير");
assert.equal(tafqeetEgp(100000), "فقط ألف جنيه مصري لا غير");
console.log("PASS: Arabic tafqeet");

// ---------------------------------------------------------------------------
// 4. Multi-page PDF Row-Aware Slicing (25 rows)
// ---------------------------------------------------------------------------
const mockBlocks = [];
let y = 180;
for (let i = 0; i < 25; i++) {
  mockBlocks.push({ top: y, bottom: y + 48 });
  y += 48;
}
const totalH = y + 140;
const pageH = 700;
const slices = computePageSlices(totalH, pageH, mockBlocks);
assert.ok(slices.length >= 2, "25 rows must span multiple pages at pageH=700");
for (const slice of slices.slice(0, -1)) {
  const cutsInsideRow = mockBlocks.some((b) => slice.end > b.top && slice.end < b.bottom);
  assert.equal(cutsInsideRow, false, `Slice end ${slice.end} must not cut through any row`);
}
console.log("PASS: Multi-page PDF slicing avoids mid-row cuts");

// ---------------------------------------------------------------------------
// 5. Storage persistence + private-mode error guard
// ---------------------------------------------------------------------------
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const sRes = saveSettings({ shopName: "المحل", paperSize: "A5", splitEgp: true, nextInvoiceNumber: 12 });
assert.equal(sRes.ok, true);
assert.equal(loadSettings().paperSize, "A5");
assert.equal(loadSettings().splitEgp, true);

const dRes = saveDraft({
  invoiceNumber: "12",
  date: "2026-12-23",
  customerName: "أحمد",
  items: [{ id: "1", name: "بن تركي", unitPrice: "220", quantity: "0.5" }],
});
assert.equal(dRes.ok, true);
assert.equal(loadDraft().customerName, "أحمد");
assert.equal(loadDraft().items[0].name, "بن تركي");

const hRes = saveHistory([{ id: "h1", invoiceNumber: "15", customerName: "عميل", items: [], grandTotalPiastres: 1000 }]);
assert.equal(hRes.ok, true);
assert.equal(loadHistory().length, 1);
assert.equal(computeNextInvoiceNumber("12", loadHistory(), 12), 16);
assert.equal(buildInvoiceFilename("12/A", "2026-12-23", "pdf"), "AlMahal-Invoice-12-A-2026-12-23.pdf");

// Simulate private-mode blocked localStorage
globalThis.localStorage = {
  getItem: () => { throw new Error("SecurityError"); },
  setItem: () => { throw new Error("SecurityError"); },
  removeItem: () => { throw new Error("SecurityError"); },
};
assert.equal(saveDraft({ customerName: "test", items: [] }).ok, false);
assert.equal(loadSettings().shopName, "المحل");
console.log("PASS: Storage persistence and private-mode guards");

// ---------------------------------------------------------------------------
// 6. Web Share API Level 2 Decision Handling
// ---------------------------------------------------------------------------
const dummyFile = new File(["%PDF-1.4"], "AlMahal-Invoice-1-2026-12-23.pdf", { type: "application/pdf" });

// 6a. Successful native share
{
  let downloaded = false;
  const r = await executeShareDecision({
    file: dummyFile,
    title: "T",
    text: "X",
    nav: { canShare: () => true, share: async () => {} },
    isSecureContext: true,
    downloadFn: () => { downloaded = true; },
  });
  assert.equal(r.status, "shared");
  assert.equal(downloaded, false);
}

// 6b. AbortError: silent, NO download
{
  let downloaded = false;
  const abortErr = Object.assign(new Error("cancelled"), { name: "AbortError" });
  const r = await executeShareDecision({
    file: dummyFile,
    title: "T",
    text: "X",
    nav: { canShare: () => true, share: async () => { throw abortErr; } },
    isSecureContext: true,
    downloadFn: () => { downloaded = true; },
  });
  assert.equal(r.status, "aborted");
  assert.equal(downloaded, false);
}

// 6c. NotAllowedError: returns needs_gesture with cached File, NO download
{
  let downloaded = false;
  const notAllowed = Object.assign(new Error("expired"), { name: "NotAllowedError" });
  const r = await executeShareDecision({
    file: dummyFile,
    title: "T",
    text: "X",
    nav: { canShare: () => true, share: async () => { throw notAllowed; } },
    isSecureContext: true,
    downloadFn: () => { downloaded = true; },
  });
  assert.equal(r.status, "needs_gesture");
  assert.equal(r.file, dummyFile);
  assert.equal(downloaded, false);
}

// 6d. Unsupported / insecure context: auto-download fallback
{
  let downloadedName = "";
  const r = await executeShareDecision({
    file: dummyFile,
    title: "T",
    text: "X",
    nav: { canShare: () => false, share: async () => {} },
    isSecureContext: false,
    downloadFn: (_blob, name) => { downloadedName = name; },
  });
  assert.equal(r.status, "downloaded_fallback");
  assert.equal(r.reason, "insecure_context");
  assert.equal(downloadedName, dummyFile.name);
}

// 6e. Sharing without title/text sends strictly { files: [file] } (no WhatsApp caption)
{
  let capturedPayload = null;
  const r = await executeShareDecision({
    file: dummyFile,
    nav: {
      canShare: () => true,
      share: async (data) => { capturedPayload = data; },
    },
    isSecureContext: true,
    downloadFn: () => {},
  });
  assert.equal(r.status, "shared");
  assert.deepEqual(Object.keys(capturedPayload), ["files"]);
  assert.equal(capturedPayload.text, undefined);
  assert.equal(capturedPayload.title, undefined);
}

console.log("PASS: Web Share API Level 2 handling (shared, AbortError, NotAllowedError, fallback)");

// ---------------------------------------------------------------------------
// 7. WhatsApp Text Summary formatting
// ---------------------------------------------------------------------------
const waText = buildWhatsappText(
  {
    invoiceNumber: "7",
    date: "2026-12-23",
    customerName: "أ. سارة",
    items: [{ id: "a", name: "بن تركي", unitPrice: "200", quantity: "0.5" }],
    discount: "10",
    notes: "تحميص وسط",
  },
  {
    shopName: "المحل",
    invoiceTitle: "فاتورة مبيعات",
    showDiscount: true,
    showTafqeet: true,
    showNotes: true,
  }
);
assert.ok(waText.includes("المحل — فاتورة مبيعات"));
assert.ok(waText.includes("بن تركي"));
assert.ok(waText.includes("100.00 ج.م"));
assert.ok(waText.includes("90.00 ج.م"));
assert.ok(waText.includes("تحميص وسط"));
console.log("PASS: WhatsApp text summary formatting");
console.log("\nALL TESTS PASSED.");
