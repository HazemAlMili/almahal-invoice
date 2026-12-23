// Pure DOM renderer for the RTL Arabic invoice sheet (used for both scaled preview and unscaled PDF capture)
import { ALMAHAL_LOGO_DATA_URL, ALMAHAL_LOGO_SVG_FALLBACK } from "./logo-data.js";
import {
  calculateInvoiceTotals,
  formatEgp,
  formatQuantityDisplay,
  splitEgp,
  tafqeetEgp,
  toPiastres,
} from "./arithmetic.js";
import { getResolvedPaperDimensions } from "./storage.js";

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatDisplayDate(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || "";
  const [y, m, d] = isoDate.split("-");
  return `${d} / ${m} / ${y}`;
}

function renderCoffeeBeanSvg() {
  return `<svg class="inv-bean-motif" viewBox="0 0 120 120" fill="none" aria-hidden="true">
    <path d="M84 18C62 12 34 28 24 58C14 88 28 110 50 112C74 114 98 92 104 62C110 34 100 22 84 18Z" stroke="currentColor" stroke-width="2.5"/>
    <path d="M74 20C62 42 52 50 56 68C60 86 48 96 42 110" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="20" cy="24" r="4" fill="currentColor"/>
    <circle cx="32" cy="14" r="2.2" fill="currentColor"/>
  </svg>`;
}

function renderMoneyCell(piastres, isSplit, extraClass = "") {
  if (!isSplit) {
    return `<td class="inv-col-total inv-num ${extraClass}">${escapeHtml(formatEgp(piastres))}</td>`;
  }
  const { pounds, piastres: pStr } = splitEgp(piastres);
  return `<td class="inv-col-egp inv-num ${extraClass}">${escapeHtml(pounds)}</td><td class="inv-col-piastre inv-num ${extraClass}">${escapeHtml(pStr)}</td>`;
}

function renderSummaryRow(label, piastres, isSplit, rowClass = "", prefix = "") {
  if (!isSplit) {
    return `<tr class="${rowClass}" data-invoice-summary>
      <td class="inv-sum-val inv-num"><span dir="ltr">${prefix ? escapeHtml(prefix) : ""}${escapeHtml(formatEgp(piastres))}</span> <span class="inv-currency-mini">ج.م</span></td>
      <td class="inv-sum-label">${escapeHtml(label)}</td>
    </tr>`;
  }
  const { pounds, piastres: pStr } = splitEgp(piastres);
  return `<tr class="${rowClass}" data-invoice-summary>
    <td class="inv-sum-egp inv-num"><span dir="ltr">${prefix ? escapeHtml(prefix) : ""}${escapeHtml(pounds)}</span></td>
    <td class="inv-sum-piastre inv-num">${escapeHtml(pStr)}</td>
    <td class="inv-sum-label">${escapeHtml(label)}</td>
  </tr>`;
}

/**
 * Generates the HTML string for the invoice sheet.
 * Strict fixed logo (no upload control ever rendered here).
 */
export function buildInvoiceSheetHtml(draft, settings) {
  const dims = getResolvedPaperDimensions(settings);
  const isThermal = dims.key === "80mm";
  const isCompact = isThermal || dims.widthMm <= 120;
  const isA5 = dims.key === "A5" || (dims.widthMm > 120 && dims.widthMm <= 170);
  const isSplit = Boolean(settings.splitEgp);

  const items = Array.isArray(draft.items) ? draft.items : [];
  const totals = calculateInvoiceTotals(items, draft.discount, settings.showDiscount);
  const visibleItems = items.filter(
    (it) =>
      String(it.name || "").trim() !== "" ||
      String(it.unitPrice || "").trim() !== ""
  );
  // Keep at least 1 visual row so empty preview still looks balanced
  const rowsToRender = visibleItems.length > 0 ? visibleItems : items.slice(0, 1);

  const sizeClass = isThermal
    ? "inv-size-thermal"
    : isA5
      ? "inv-size-a5"
      : isCompact
        ? "inv-size-compact"
        : "inv-size-a4";

  const themeClass =
    settings.paperTheme === "linen"
      ? "inv-theme-linen"
      : settings.paperTheme === "classic"
        ? "inv-theme-classic"
        : "inv-theme-ivory";

  const minHeightStyle = dims.dynamicHeight ? "auto" : `${Math.round(dims.heightMm * 0.72)}mm`;
  const logoSrc = ALMAHAL_LOGO_DATA_URL || "./assets/almahal-logo.png";

  const colCount =
    (settings.showSerial ? 1 : 0) + 3 + (isSplit ? 1 : 0);

  // Reversed classic layout: numbers & totals on the RIGHT, item name (الصنف) on the LEFT
  const theadHtml = isSplit
    ? `<thead>
        <tr>
          ${settings.showSerial ? `<th rowspan="2" class="inv-col-serial">م</th>` : ""}
          <th colspan="2" class="inv-col-total-group">الإجمالي</th>
          <th rowspan="2" class="inv-col-qty">الكمية</th>
          <th rowspan="2" class="inv-col-price">الفئة</th>
          <th rowspan="2" class="inv-col-name">الصنف</th>
        </tr>
        <tr class="inv-subhead">
          <th class="inv-col-egp">جنيه</th>
          <th class="inv-col-piastre">قرش</th>
        </tr>
      </thead>`
    : `<thead>
        <tr>
          ${settings.showSerial ? `<th class="inv-col-serial">م</th>` : ""}
          <th class="inv-col-total">الإجمالي</th>
          <th class="inv-col-qty">الكمية</th>
          <th class="inv-col-price">الفئة</th>
          <th class="inv-col-name">الصنف</th>
        </tr>
      </thead>`;

  const tbodyRows = rowsToRender
    .map((item, idx) => {
      const originalIndex = items.indexOf(item);
      const linePiastres =
        originalIndex >= 0 ? totals.lineTotalsPiastres[originalIndex] : 0;
      const unitPiastres = item.unitPrice !== "" ? toPiastres(item.unitPrice) : null;
      const qtyStr =
        String(item.quantity ?? "").trim() !== ""
          ? formatQuantityDisplay(item.quantity) || String(item.quantity).trim()
          : "";
      const hasName = String(item.name || "").trim() !== "";
      const nameHtml = hasName
        ? escapeHtml(item.name.trim())
        : `<span class="inv-placeholder-dash">—</span>`;
      const priceHtml =
        unitPiastres !== null && unitPiastres > 0
          ? escapeHtml(formatEgp(unitPiastres))
          : String(item.unitPrice ?? "").trim() === "0"
            ? "0.00"
            : `<span class="inv-placeholder-dash">—</span>`;

      return `<tr data-invoice-row>
        ${settings.showSerial ? `<td class="inv-col-serial inv-num">${idx + 1}</td>` : ""}
        ${renderMoneyCell(linePiastres, isSplit)}
        <td class="inv-col-qty inv-num">${qtyStr ? escapeHtml(qtyStr) : "—"}</td>
        <td class="inv-col-price inv-num">${priceHtml}</td>
        <td class="inv-col-name">${nameHtml}</td>
      </tr>`;
    })
    .join("");

  const emptyNoteHtml =
    visibleItems.length === 0
      ? `<tr class="inv-empty-hint-row"><td colspan="${colCount}">أضف أصنافاً من نموذج الإدخال لتظهر هنا</td></tr>`
      : "";

  const discountRowHtml = settings.showDiscount
    ? renderSummaryRow("الخصم", totals.discountPiastres, isSplit, "inv-sum-discount", "−")
    : "";

  const subtotalRowHtml = settings.showDiscount
    ? renderSummaryRow("المجموع الفرعي", totals.subtotalPiastres, isSplit, "inv-sum-sub")
    : "";

  const summaryTableHtml = isSplit
    ? `<table class="inv-summary-table inv-summary-split" data-invoice-summary>
        <thead>
          <tr>
            <th class="inv-sum-egp">جنيه</th>
            <th class="inv-sum-piastre">قرش</th>
            <th class="inv-sum-head-label">البيان</th>
          </tr>
        </thead>
        <tbody>
          ${subtotalRowHtml}
          ${discountRowHtml}
          ${renderSummaryRow("الإجمالي", totals.grandTotalPiastres, true, "inv-sum-grand")}
        </tbody>
      </table>`
    : `<table class="inv-summary-table" data-invoice-summary>
        <tbody>
          ${subtotalRowHtml}
          ${discountRowHtml}
          ${renderSummaryRow("الإجمالي", totals.grandTotalPiastres, false, "inv-sum-grand")}
        </tbody>
      </table>`;

  const tafqeetHtml = settings.showTafqeet
    ? `<div class="inv-tafqeet" data-invoice-block>
        <span class="inv-tafqeet-label">المبلغ بالحروف:</span>
        <span class="inv-tafqeet-text">${escapeHtml(tafqeetEgp(totals.grandTotalPiastres))}</span>
      </div>`
    : "";

  const notesHtml =
    settings.showNotes && String(draft.notes || "").trim()
      ? `<div class="inv-notes-box" data-invoice-block>
          <div class="inv-notes-title">ملاحظات</div>
          <div class="inv-notes-body">${escapeHtml(draft.notes.trim()).replace(/\n/g, "<br>")}</div>
        </div>`
      : "";

  const signatureHtml = settings.showSignature
    ? `<div class="inv-signature-area" data-invoice-block>
        <div class="inv-sig-col">
          <div class="inv-sig-label">توقيع البائع / ${escapeHtml(settings.shopName)}</div>
          <div class="inv-sig-line"></div>
        </div>
        ${
          !isThermal
            ? `<div class="inv-sig-col">
                <div class="inv-sig-label">توقيع المستلم</div>
                <div class="inv-sig-line"></div>
              </div>`
            : ""
        }
      </div>`
    : "";

  const customerDisplay = String(draft.customerName || "").trim() || "عميل نقدي";

  return `<article
      class="inv-sheet ${sizeClass} ${themeClass}"
      dir="rtl"
      lang="ar"
      style="width: ${dims.widthMm}mm; min-height: ${minHeightStyle};"
      data-paper-size="${escapeHtml(dims.key)}"
      data-paper-width-mm="${dims.widthMm}"
      data-paper-height-mm="${dims.dynamicHeight ? "auto" : dims.heightMm}"
    >
      ${!isThermal ? renderCoffeeBeanSvg() : ""}
      <div class="inv-top-accent"></div>

      <header class="inv-header" data-invoice-block>
        <div class="inv-brand">
          <div class="inv-logo-wrap">
            <img
              class="inv-logo-img"
              src="${escapeHtml(logoSrc)}"
              alt="${escapeHtml(settings.shopName)}"
              decoding="sync"
              loading="eager"
              onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex';"
            />
            <span class="inv-logo-fallback" style="display:none;">${ALMAHAL_LOGO_SVG_FALLBACK}</span>
          </div>
          <div class="inv-shop-meta">
            <div class="inv-shop-name">${escapeHtml(settings.shopName)}</div>
            <div class="inv-invoice-title">${escapeHtml(settings.invoiceTitle)}</div>
          </div>
        </div>

        <div class="inv-meta-box">
          <div class="inv-meta-row">
            <span class="inv-meta-label">رقم الفاتورة</span>
            <span class="inv-meta-value inv-num" dir="ltr">#${escapeHtml(draft.invoiceNumber || "1")}</span>
          </div>
          <div class="inv-meta-row">
            <span class="inv-meta-label">التاريخ</span>
            <span class="inv-meta-value inv-num" dir="ltr">${escapeHtml(formatDisplayDate(draft.date))}</span>
          </div>
        </div>
      </header>

      <div class="inv-customer-band" data-invoice-block>
        <span class="inv-customer-label">المطلوب من السيد:</span>
        <span class="inv-customer-value">${escapeHtml(customerDisplay)}</span>
      </div>

      <section class="inv-table-section">
        <table class="inv-table ${isSplit ? "inv-table-split" : ""}">
          ${theadHtml}
          <tbody>
            ${tbodyRows}
            ${emptyNoteHtml}
          </tbody>
        </table>
      </section>

      <section class="inv-totals-wrap" data-invoice-block>
        ${summaryTableHtml}
        ${tafqeetHtml}
      </section>

      ${notesHtml}
      ${signatureHtml}

      <footer class="inv-footer" data-invoice-block>
        <div class="inv-footer-rule"></div>
        <div class="inv-footer-text">شكراً لتعاملكم مع «${escapeHtml(settings.shopName)}»</div>
      </footer>
    </article>`;
}

/**
 * Renders the invoice sheet HTML into a target element cleanly.
 */
export function renderInvoiceInto(container, draft, settings) {
  if (!container) return;
  container.innerHTML = buildInvoiceSheetHtml(draft, settings);
}
