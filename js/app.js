// Al-Mahal Coffee Shop Invoice App — Main Controller
import { ALMAHAL_LOGO_DATA_URL, ALMAHAL_LOGO_SVG_FALLBACK } from "./logo-data.js";
import {
  calculateInvoiceTotals,
  calculateLineTotalPiastres,
  formatEgp,
  splitEgp,
  tafqeetEgp,
} from "./arithmetic.js";
import {
  clampMm,
  computeNextInvoiceNumber,
  createDefaultDraft,
  createEmptyItem,
  getResolvedPaperDimensions,
  getTodayLocalIso,
  loadDraft,
  loadHistory,
  loadSettings,
  saveDraft,
  saveHistory,
  saveSettings,
} from "./storage.js";
import { escapeHtml, formatDisplayDate, renderInvoiceInto } from "./invoice-render.js";
import {
  buildWhatsappText,
  copyTextToClipboard,
  downloadBlob,
  executeShareDecision,
  generateInvoiceImage,
  generateInvoicePdf,
  generateInvoicePng,
  MM_TO_PX,
} from "./pdf-export.js";

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const state = {
  settings: loadSettings(),
  history: loadHistory(),
  draft: null,
  activeTab: "form", // "form" | "preview" | "history"
  pendingSharePayload: null, // cached File + metadata for fresh-gesture NotAllowedError recovery
  pendingConfirmAction: null,
  draftSaveTimer: null,
  previewRaf: null,
};

state.draft = loadDraft(state.settings.nextInvoiceNumber);

// ---------------------------------------------------------------------------
// DOM References
// ---------------------------------------------------------------------------
const el = {
  topbarLogo: document.getElementById("topbar-logo-container"),
  topbarShopName: document.getElementById("topbar-shop-name"),
  workspace: document.getElementById("workspace"),
  tabButtons: Array.from(document.querySelectorAll(".tab-btn")),
  historyCountBadge: document.getElementById("history-count-badge"),

  editingBanner: document.getElementById("editing-banner"),
  editingBannerNum: document.getElementById("editing-banner-num"),
  btnCancelEdit: document.getElementById("btn-cancel-edit"),

  inputInvoiceNumber: document.getElementById("input-invoice-number"),
  inputDate: document.getElementById("input-date"),
  inputCustomerName: document.getElementById("input-customer-name"),
  draftSaveIndicator: document.getElementById("draft-save-indicator"),

  itemsList: document.getElementById("items-list"),
  itemsCountLabel: document.getElementById("items-count-label"),
  btnAddItem: document.getElementById("btn-add-item"),

  extrasCard: document.getElementById("extras-card"),
  discountFieldWrap: document.getElementById("discount-field-wrap"),
  inputDiscount: document.getElementById("input-discount"),
  discountClampedHint: document.getElementById("discount-clamped-hint"),
  notesFieldWrap: document.getElementById("notes-field-wrap"),
  inputNotes: document.getElementById("input-notes"),

  inlineSubtotalRow: document.getElementById("inline-subtotal-row"),
  inlineSubtotalVal: document.getElementById("inline-subtotal-val"),
  inlineDiscountRow: document.getElementById("inline-discount-row"),
  inlineDiscountVal: document.getElementById("inline-discount-val"),
  inlineGrandVal: document.getElementById("inline-grand-val"),
  inlineSplitPreview: document.getElementById("inline-split-preview"),
  inlineSplitEgp: document.getElementById("inline-split-egp"),
  inlineSplitPiastre: document.getElementById("inline-split-piastre"),
  inlineTafqeet: document.getElementById("inline-tafqeet"),
  stickyGrandVal: document.getElementById("sticky-grand-val"),

  toggleSplitEgp: document.getElementById("toggle-split-egp"),
  toggleSerial: document.getElementById("toggle-serial"),
  toggleDiscount: document.getElementById("toggle-discount"),
  toggleNotes: document.getElementById("toggle-notes"),
  toggleSignature: document.getElementById("toggle-signature"),
  toggleTafqeet: document.getElementById("toggle-tafqeet"),

  themeButtons: Array.from(document.querySelectorAll("[data-theme]")),
  selectPaperSize: document.getElementById("select-paper-size"),
  customSizeFields: document.getElementById("custom-size-fields"),
  inputCustomWidth: document.getElementById("input-custom-width"),
  inputCustomHeight: document.getElementById("input-custom-height"),

  previewSizePill: document.getElementById("preview-size-pill"),
  btnQuickSplitEgp: document.getElementById("btn-quick-split-egp"),
  previewViewport: document.getElementById("preview-viewport"),
  previewScaleBox: document.getElementById("preview-scale-box"),
  previewSheetHost: document.getElementById("preview-sheet-host"),
  printRoot: document.getElementById("print-root"),
  dynamicPrintPage: document.getElementById("dynamic-print-page"),

  btnNewInvoice: document.getElementById("btn-new-invoice"),
  btnSaveHistory: document.getElementById("btn-save-history"),
  btnOpenHistoryDesktop: document.getElementById("btn-open-history-desktop"),
  btnCloseHistoryDesktop: document.getElementById("btn-close-history-desktop"),

  btnStickyPreview: document.getElementById("btn-sticky-preview"),
  btnExportPdfSticky: document.getElementById("btn-export-pdf-sticky"),
  btnExportPdfInline: document.getElementById("btn-export-pdf-inline"),
  btnQuickPdfShare: document.getElementById("btn-quick-pdf-share"),
  btnExportPng: document.getElementById("btn-export-png"),
  btnPrintInvoice: document.getElementById("btn-print-invoice"),

  exportModal: document.getElementById("export-modal"),
  exportSheetMeta: document.getElementById("export-sheet-meta"),
  exportEmptyWarning: document.getElementById("export-empty-warning"),
  exportViewOptions: document.getElementById("export-view-options"),
  exportViewLoading: document.getElementById("export-view-loading"),
  exportLoadingText: document.getElementById("export-loading-text"),
  exportViewReady: document.getElementById("export-view-ready"),
  exportReadyFileName: document.getElementById("export-ready-file-name"),
  btnCloseExportModal: document.getElementById("btn-close-export-modal"),
  btnExportReadyShare: document.getElementById("btn-export-ready-share"),
  btnExportReadyDownload: document.getElementById("btn-export-ready-download"),
  btnExportReadyBack: document.getElementById("btn-export-ready-back"),
  exportSizePills: Array.from(document.querySelectorAll("[data-export-size]")),
  exportActionButtons: Array.from(document.querySelectorAll("[data-export-action]")),
  lastUsedBadges: Array.from(document.querySelectorAll("[data-last-badge]")),

  historySearch: document.getElementById("input-history-search"),
  historyList: document.getElementById("history-list"),

  shareModal: document.getElementById("share-modal"),
  shareModalFileName: document.getElementById("share-modal-file-name"),
  btnShareNow: document.getElementById("btn-share-now"),
  btnShareFallbackDownload: document.getElementById("btn-share-fallback-download"),
  btnCloseShareModal: document.getElementById("btn-close-share-modal"),

  settingsModal: document.getElementById("settings-modal"),
  btnOpenSettings: document.getElementById("btn-open-settings"),
  btnCloseSettings: document.getElementById("btn-close-settings"),
  settingShopName: document.getElementById("setting-shop-name"),
  settingInvoiceTitle: document.getElementById("setting-invoice-title"),
  settingNextNumber: document.getElementById("setting-next-number"),
  settingPaperSize: document.getElementById("setting-paper-size"),
  settingCustomSizeFields: document.getElementById("setting-custom-size-fields"),
  settingCustomWidth: document.getElementById("setting-custom-width"),
  settingCustomHeight: document.getElementById("setting-custom-height"),
  btnSaveSettings: document.getElementById("btn-save-settings"),

  confirmModal: document.getElementById("confirm-modal"),
  confirmModalTitle: document.getElementById("confirm-modal-title"),
  confirmModalDesc: document.getElementById("confirm-modal-desc"),
  btnConfirmOk: document.getElementById("btn-confirm-ok"),
  btnConfirmCancel: document.getElementById("btn-confirm-cancel"),

  busyOverlay: document.getElementById("busy-overlay"),
  busyMessage: document.getElementById("busy-message"),
  toastContainer: document.getElementById("toast-container"),
};

// ---------------------------------------------------------------------------
// UI Helpers
// ---------------------------------------------------------------------------
function showToast(message, type = "info", duration = 3600) {
  const toast = document.createElement("div");
  toast.className = `toast ${type === "error" ? "toast-error" : type === "success" ? "toast-success" : ""}`;
  toast.textContent = message;
  el.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 0.25s ease";
    setTimeout(() => toast.remove(), 260);
  }, duration);
}

function haptic(ms = 12) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore on unsupported devices
  }
}

function setBusy(isBusy, message = "جارٍ تجهيز الفاتورة...") {
  el.busyMessage.textContent = message;
  el.busyOverlay.hidden = !isBusy;
}

function openConfirm(title, description, onConfirm) {
  el.confirmModalTitle.textContent = title;
  el.confirmModalDesc.textContent = description;
  state.pendingConfirmAction = onConfirm;
  el.confirmModal.hidden = false;
}

function closeConfirm() {
  el.confirmModal.hidden = true;
  state.pendingConfirmAction = null;
}

function mountFixedTopbarLogo() {
  el.topbarLogo.innerHTML = `<img src="${ALMAHAL_LOGO_DATA_URL}" alt="المحل" onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex';" /><span style="display:none;">${ALMAHAL_LOGO_SVG_FALLBACK}</span>`;
}

// ---------------------------------------------------------------------------
// Persistence Helpers
// ---------------------------------------------------------------------------
function persistSettings() {
  const res = saveSettings(state.settings);
  state.settings = res.value;
  if (!res.ok) {
    showToast("تعذر حفظ الإعدادات في الذاكرة المحلية.", "error");
  }
}

function scheduleDraftSave() {
  el.draftSaveIndicator.textContent = "جارٍ الحفظ...";
  clearTimeout(state.draftSaveTimer);
  state.draftSaveTimer = setTimeout(() => {
    const res = saveDraft(state.draft, state.settings.nextInvoiceNumber);
    if (res.ok) {
      el.draftSaveIndicator.textContent = "محفوظة تلقائياً";
    } else if (res.reason === "quota") {
      el.draftSaveIndicator.textContent = "المساحة ممتلئة";
      showToast("مساحة التخزين المحلي ممتلئة — يُرجى حذف فواتير قديمة من السجل.", "error");
    } else {
      el.draftSaveIndicator.textContent = "وضع التصفح الخاص";
    }
  }, 180);
}

function saveDraftImmediately() {
  clearTimeout(state.draftSaveTimer);
  saveDraft(state.draft, state.settings.nextInvoiceNumber);
  el.draftSaveIndicator.textContent = "محفوظة تلقائياً";
}

function hasUnsavedDraftContent() {
  if (String(state.draft.customerName || "").trim()) return true;
  if (String(state.draft.discount || "").trim()) return true;
  if (String(state.draft.notes || "").trim()) return true;
  return state.draft.items.some(
    (it) =>
      String(it.name || "").trim() !== "" ||
      String(it.unitPrice || "").trim() !== ""
  );
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function setActiveTab(tab) {
  state.activeTab = tab;
  el.workspace.setAttribute("data-active-tab", tab);

  el.tabButtons.forEach((btn) => {
    const isMatch = btn.dataset.tab === tab;
    btn.classList.toggle("is-active", isMatch);
    btn.setAttribute("aria-selected", String(isMatch));
  });

  if (tab === "preview") {
    el.btnStickyPreview.textContent = "تعديل";
    renderPreviewSheet();
    requestAnimationFrame(fitPreviewScale);
  } else {
    el.btnStickyPreview.textContent = "معاينة";
  }

  if (tab === "history") {
    renderHistoryList();
  }
}

function syncHeaderAndOptions() {
  el.topbarShopName.textContent = state.settings.shopName;
  el.toggleSplitEgp.checked = state.settings.splitEgp;
  el.toggleSerial.checked = state.settings.showSerial;
  el.toggleDiscount.checked = state.settings.showDiscount;
  el.toggleNotes.checked = state.settings.showNotes;
  el.toggleSignature.checked = state.settings.showSignature;
  el.toggleTafqeet.checked = state.settings.showTafqeet;

  el.discountFieldWrap.hidden = !state.settings.showDiscount;
  el.notesFieldWrap.hidden = !state.settings.showNotes;
  el.extrasCard.hidden = !state.settings.showDiscount && !state.settings.showNotes;

  el.selectPaperSize.value = state.settings.paperSize;
  el.customSizeFields.hidden = state.settings.paperSize !== "custom";
  el.inputCustomWidth.value = String(state.settings.customWidthMm);
  el.inputCustomHeight.value = String(state.settings.customHeightMm);

  el.themeButtons.forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.theme === state.settings.paperTheme);
  });
  el.exportSizePills.forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.exportSize === state.settings.paperSize);
  });
  el.lastUsedBadges.forEach((badge) => {
    badge.hidden = badge.dataset.lastBadge !== state.settings.lastExportFormat;
  });
  el.btnQuickSplitEgp.classList.toggle("is-active", state.settings.splitEgp);

  const dims = getResolvedPaperDimensions(state.settings);
  el.previewSizePill.textContent =
    dims.key === "80mm" ? "80mm حراري" : dims.key === "custom" ? `${dims.widthMm}×${dims.heightMm}مم` : dims.key;

  updatePrintPageStyle(dims);
}

function updatePrintPageStyle(dims) {
  if (dims.dynamicHeight) {
    el.dynamicPrintPage.textContent = `@page { size: ${dims.widthMm}mm auto; margin: 0; }`;
  } else {
    el.dynamicPrintPage.textContent = `@page { size: ${dims.widthMm}mm ${dims.heightMm}mm; margin: 0; }`;
  }
}

function syncFormMetaInputs() {
  el.inputInvoiceNumber.value = state.draft.invoiceNumber;
  el.inputDate.value = state.draft.date;
  el.inputCustomerName.value = state.draft.customerName;
  el.inputDiscount.value = state.draft.discount;
  el.inputNotes.value = state.draft.notes;

  if (state.draft.editingHistoryId) {
    el.editingBanner.hidden = false;
    el.editingBannerNum.textContent = `#${state.draft.invoiceNumber}`;
  } else {
    el.editingBanner.hidden = true;
  }
}

function renderItemsList() {
  const canRemove = state.draft.items.length > 1;
  el.itemsCountLabel.textContent =
    state.draft.items.length === 1 ? "صنف واحد" : `${state.draft.items.length} أصناف`;

  const html = state.draft.items
    .map((item, idx) => {
      const linePiastres = calculateLineTotalPiastres(item.quantity, item.unitPrice);
      const { pounds, piastres } = splitEgp(linePiastres);
      return `<div class="item-card" data-item-id="${escapeHtml(item.id)}">
        <div class="item-card-top">
          <span class="item-index-badge">${idx + 1}</span>
          <input
            type="text"
            class="input item-name-input"
            data-field="name"
            placeholder="اسم الصنف (مثال: بن تركي فاتح)"
            value="${escapeHtml(item.name)}"
          />
          <button
            type="button"
            class="btn-remove-item"
            data-action="remove"
            aria-label="حذف الصنف"
            ${canRemove ? "" : "disabled"}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
              <path d="M10 11v6M14 11v6"/>
            </svg>
          </button>
        </div>

        <div class="item-card-bottom">
          <div>
            <span class="item-mini-label">الفئة / السعر</span>
            <input
              type="text"
              class="input input-num"
              dir="ltr"
              inputmode="decimal"
              data-field="unitPrice"
              placeholder="0.00"
              value="${escapeHtml(item.unitPrice)}"
              autocomplete="off"
            />
          </div>
          <div>
            <span class="item-mini-label">الكمية</span>
            <input
              type="text"
              class="input input-num"
              dir="ltr"
              inputmode="decimal"
              data-field="quantity"
              placeholder="1"
              value="${escapeHtml(item.quantity)}"
              autocomplete="off"
            />
          </div>
          <div>
            <span class="item-mini-label">الإجمالي</span>
            <div class="item-line-total-box">
              <span class="item-line-total-val" data-line-total>${escapeHtml(formatEgp(linePiastres))}</span>
              <span class="item-line-total-sub" data-line-split ${state.settings.splitEgp ? "" : "hidden"}>${escapeHtml(pounds)} ج | ${escapeHtml(piastres)} ق</span>
            </div>
          </div>
        </div>
      </div>`;
    })
    .join("");

  el.itemsList.innerHTML = html;
}

function updateLiveTotalsUI() {
  const totals = calculateInvoiceTotals(
    state.draft.items,
    state.draft.discount,
    state.settings.showDiscount
  );

  // Update each item row line total in place (preserves focus & Android numeric keypad!)
  const itemCards = el.itemsList.querySelectorAll(".item-card");
  itemCards.forEach((card, idx) => {
    const linePiastres = totals.lineTotalsPiastres[idx] ?? 0;
    const totalEl = card.querySelector("[data-line-total]");
    const splitEl = card.querySelector("[data-line-split]");
    if (totalEl) totalEl.textContent = formatEgp(linePiastres);
    if (splitEl) {
      const { pounds, piastres } = splitEgp(linePiastres);
      splitEl.textContent = `${pounds} ج | ${piastres} ق`;
      splitEl.hidden = !state.settings.splitEgp;
    }
  });

  el.inlineSubtotalRow.hidden = !state.settings.showDiscount;
  el.inlineDiscountRow.hidden = !state.settings.showDiscount;
  el.inlineSubtotalVal.textContent = `${formatEgp(totals.subtotalPiastres)} ج.م`;
  el.inlineDiscountVal.innerHTML = `<span dir="ltr">−${escapeHtml(formatEgp(totals.discountPiastres))}</span> ج.م`;
  el.discountClampedHint.hidden = !totals.discountWasClamped;

  const grandFormatted = `${formatEgp(totals.grandTotalPiastres)} ج.م`;
  el.inlineGrandVal.textContent = grandFormatted;
  el.stickyGrandVal.textContent = grandFormatted;

  if (state.settings.splitEgp) {
    const { pounds, piastres } = splitEgp(totals.grandTotalPiastres);
    el.inlineSplitPreview.hidden = false;
    el.inlineSplitEgp.textContent = pounds;
    el.inlineSplitPiastre.textContent = piastres;
  } else {
    el.inlineSplitPreview.hidden = true;
  }

  el.inlineTafqeet.hidden = !state.settings.showTafqeet;
  el.inlineTafqeet.textContent = tafqeetEgp(totals.grandTotalPiastres);
}

function renderPreviewSheet() {
  renderInvoiceInto(el.previewSheetHost, state.draft, state.settings);
  // Schedule scaling cleanly after DOM layout updates
  cancelAnimationFrame(state.previewRaf);
  state.previewRaf = requestAnimationFrame(fitPreviewScale);
}

function fitPreviewScale() {
  const sheet = el.previewSheetHost.querySelector(".inv-sheet");
  if (!sheet) return;
  const dims = getResolvedPaperDimensions(state.settings);
  const availableWidth = Math.max(200, el.previewViewport.clientWidth - 20);
  const sheetNaturalWidthPx = sheet.offsetWidth || dims.widthMm * MM_TO_PX;
  const sheetNaturalHeightPx = sheet.offsetHeight || 600;

  const scale = Math.min(1, availableWidth / sheetNaturalWidthPx);
  const scaledW = Math.round(sheetNaturalWidthPx * scale);
  const scaledH = Math.round(sheetNaturalHeightPx * scale);

  el.previewScaleBox.style.width = `${scaledW}px`;
  el.previewScaleBox.style.height = `${scaledH}px`;
  el.previewSheetHost.style.width = `${sheetNaturalWidthPx}px`;
  el.previewSheetHost.style.transform = `scale(${scale})`;
  el.previewSheetHost.style.transformOrigin = "top right";
  // Keep visually centered inside the exact scaled wrapper in RTL
  el.previewSheetHost.style.position = "absolute";
  el.previewSheetHost.style.top = "0";
  el.previewSheetHost.style.right = "0";
}

function updateHistoryBadge() {
  const count = state.history.length;
  el.historyCountBadge.textContent = String(count);
  el.historyCountBadge.hidden = count === 0;
}

function renderHistoryList() {
  updateHistoryBadge();
  const query = String(el.historySearch.value || "").trim().toLowerCase();
  const filtered = state.history.filter((entry) => {
    if (!query) return true;
    const num = String(entry.invoiceNumber || "").toLowerCase();
    const cust = String(entry.customerName || "").toLowerCase();
    return num.includes(query) || cust.includes(query);
  });

  if (filtered.length === 0) {
    el.historyList.innerHTML = `<div class="history-empty">${
      state.history.length === 0
        ? "لا توجد فواتير محفوظة بعد. عند تصدير PDF أو الضغط على «حفظ في السجل» ستظهر الفواتير هنا."
        : "لا توجد نتائج مطابقة للبحث."
    }</div>`;
    return;
  }

  el.historyList.innerHTML = filtered
    .map((entry) => {
      const itemCount = Array.isArray(entry.items) ? entry.items.length : 0;
      const customer = String(entry.customerName || "").trim() || "عميل نقدي";
      return `<article class="history-card" data-history-id="${escapeHtml(entry.id)}">
        <div class="history-card-top">
          <div>
            <h3 class="history-card-title">#${escapeHtml(entry.invoiceNumber)} — ${escapeHtml(customer)}</h3>
            <div class="history-card-meta"><span dir="ltr">${escapeHtml(formatDisplayDate(entry.date))}</span> • ${itemCount} ${itemCount === 1 ? "صنف" : "أصناف"}</div>
          </div>
          <div class="history-card-total">${escapeHtml(formatEgp(entry.grandTotalPiastres || 0))} ج.م</div>
        </div>
        <div class="history-card-actions">
          <button type="button" class="btn btn-secondary" data-history-action="open">فتح / تعديل</button>
          <button type="button" class="btn btn-secondary" data-history-action="duplicate">تكرار</button>
          <button type="button" class="btn btn-ghost" data-history-action="delete" style="color:var(--danger);">حذف</button>
        </div>
      </article>`;
    })
    .join("");
}

function refreshAll({ rebuildItems = false } = {}) {
  syncHeaderAndOptions();
  syncFormMetaInputs();
  if (rebuildItems) renderItemsList();
  updateLiveTotalsUI();
  renderPreviewSheet();
  updateHistoryBadge();
}

// ---------------------------------------------------------------------------
// Invoice Actions (History, New, Edit, Duplicate)
// ---------------------------------------------------------------------------
function saveCurrentToHistory({ silent = false } = {}) {
  const totals = calculateInvoiceTotals(
    state.draft.items,
    state.draft.discount,
    state.settings.showDiscount
  );

  const nowIso = new Date().toISOString();
  const existingIdx = state.draft.editingHistoryId
    ? state.history.findIndex((h) => h.id === state.draft.editingHistoryId)
    : -1;

  const entryId =
    existingIdx >= 0
      ? state.history[existingIdx].id
      : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `inv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const record = {
    id: entryId,
    invoiceNumber: state.draft.invoiceNumber,
    date: state.draft.date,
    customerName: state.draft.customerName,
    items: state.draft.items.map((it) => ({ ...it })),
    discount: state.draft.discount,
    notes: state.draft.notes,
    showDiscount: state.settings.showDiscount,
    grandTotalPiastres: totals.grandTotalPiastres,
    savedAt: nowIso,
  };

  if (existingIdx >= 0) {
    state.history[existingIdx] = record;
  } else {
    state.history.unshift(record);
  }

  // Advance nextInvoiceNumber if current invoice matches or exceeds it
  state.settings.nextInvoiceNumber = computeNextInvoiceNumber(
    state.draft.invoiceNumber,
    state.history,
    state.settings.nextInvoiceNumber
  );
  state.draft.editingHistoryId = entryId;

  const res = saveHistory(state.history);
  persistSettings();
  saveDraftImmediately();
  updateHistoryBadge();
  syncFormMetaInputs();

  if (!res.ok) {
    if (!silent) showToast("تعذر الحفظ في السجل (المساحة ممتلئة).", "error");
    return false;
  }
  if (!silent) showToast(`تم حفظ الفاتورة #${record.invoiceNumber} في السجل.`, "success");
  return true;
}

function startNewInvoice({ force = false } = {}) {
  const execute = () => {
    const nextNum = computeNextInvoiceNumber(
      "",
      state.history,
      state.settings.nextInvoiceNumber
    );
    state.settings.nextInvoiceNumber = nextNum;
    state.draft = createDefaultDraft(nextNum);
    persistSettings();
    saveDraftImmediately();
    refreshAll({ rebuildItems: true });
    setActiveTab("form");
    showToast(`بدأت فاتورة جديدة رقم #${nextNum}`, "info", 2200);
  };

  if (!force && hasUnsavedDraftContent() && !state.draft.editingHistoryId) {
    openConfirm(
      "بدء فاتورة جديدة؟",
      "سيتم مسح الأصناف وبيانات العميل الحالية وزيادة رقم الفاتورة تلقائياً.",
      execute
    );
    return;
  }
  execute();
}

function loadHistoryEntry(id, { asDuplicate = false } = {}) {
  const entry = state.history.find((h) => h.id === id);
  if (!entry) return;

  if (asDuplicate) {
    const nextNum = computeNextInvoiceNumber(
      "",
      state.history,
      state.settings.nextInvoiceNumber
    );
    state.draft = {
      invoiceNumber: String(nextNum),
      date: getTodayLocalIso(),
      customerName: entry.customerName || "",
      items: (entry.items || []).map((it) => ({
        ...createEmptyItem(),
        name: it.name || "",
        unitPrice: it.unitPrice || "",
        quantity: it.quantity || "1",
      })),
      discount: entry.discount || "",
      notes: entry.notes || "",
      editingHistoryId: null,
      updatedAt: new Date().toISOString(),
    };
    showToast(`تم نسخ الفاتورة برقم جديد #${nextNum}`, "success");
  } else {
    state.draft = {
      invoiceNumber: entry.invoiceNumber || "1",
      date: entry.date || getTodayLocalIso(),
      customerName: entry.customerName || "",
      items: (entry.items || []).map((it) => ({ ...it })),
      discount: entry.discount || "",
      notes: entry.notes || "",
      editingHistoryId: entry.id,
      updatedAt: new Date().toISOString(),
    };
    showToast(`تم فتح الفاتورة #${entry.invoiceNumber} للتعديل`, "info");
  }

  saveDraftImmediately();
  refreshAll({ rebuildItems: true });
  setActiveTab("form");
}

function deleteHistoryEntry(id) {
  const entry = state.history.find((h) => h.id === id);
  if (!entry) return;
  openConfirm(
    `حذف الفاتورة #${entry.invoiceNumber}؟`,
    "سيتم حذف هذه الفاتورة نهائياً من السجل المحلي على هذا الجهاز.",
    () => {
      state.history = state.history.filter((h) => h.id !== id);
      if (state.draft.editingHistoryId === id) {
        state.draft.editingHistoryId = null;
        saveDraftImmediately();
        syncFormMetaInputs();
      }
      saveHistory(state.history);
      renderHistoryList();
      showToast("تم حذف الفاتورة من السجل.", "info", 2200);
    }
  );
}

// ---------------------------------------------------------------------------
// Export / Share / Print Flows (Unified High-UX Bottom Sheet)
// ---------------------------------------------------------------------------
function setExportSheetView(mode, message = "") {
  el.exportViewOptions.hidden = mode !== "options";
  el.exportViewLoading.hidden = mode !== "loading";
  el.exportViewReady.hidden = mode !== "ready";
  if (mode === "loading" && message) {
    el.exportLoadingText.textContent = message;
  }
}

function updateExportSheetMeta() {
  const totals = calculateInvoiceTotals(
    state.draft.items,
    state.draft.discount,
    state.settings.showDiscount
  );
  const customer = String(state.draft.customerName || "").trim() || "عميل نقدي";
  el.exportSheetMeta.textContent = `#${state.draft.invoiceNumber || "1"} • ${customer} • ${formatEgp(totals.grandTotalPiastres)} ج.م`;
  el.exportEmptyWarning.hidden = state.draft.items.some(
    (it) => String(it.name || "").trim() !== "" || String(it.unitPrice || "").trim() !== ""
  );
  syncHeaderAndOptions();
}

function openExportSheet() {
  haptic(10);
  updateExportSheetMeta();
  setExportSheetView("options");
  el.exportModal.hidden = false;
}

function closeExportSheet() {
  el.exportModal.hidden = true;
}

function rememberExportFormat(fmt) {
  state.settings.lastExportFormat = fmt;
  persistSettings();
  el.lastUsedBadges.forEach((badge) => {
    badge.hidden = badge.dataset.lastBadge !== fmt;
  });
}

function openShareRecoveryModal(payload) {
  state.pendingSharePayload = payload;
  if (!el.exportModal.hidden) {
    el.exportReadyFileName.textContent = payload.file.name;
    setExportSheetView("ready");
    return;
  }
  el.shareModalFileName.textContent = payload.file.name;
  el.shareModal.hidden = false;
}

function closeShareRecoveryModal() {
  el.shareModal.hidden = true;
}

async function runExportAction(action) {
  haptic(12);
  const inSheet = !el.exportModal.hidden;

  const showProgress = (msg) => {
    if (inSheet) setExportSheetView("loading", msg);
    else setBusy(true, msg);
  };
  const hideProgress = () => {
    if (inSheet) setExportSheetView("options");
    else setBusy(false);
  };

  if (action === "print") {
    closeExportSheet();
    handlePrintInvoice();
    return;
  }

  if (action === "copy-text") {
    rememberExportFormat("text");
    saveCurrentToHistory({ silent: true });
    try {
      const text = buildWhatsappText(state.draft, state.settings);
      await copyTextToClipboard(text);
      closeExportSheet();
      showToast("تم نسخ ملخص الفاتورة — جاهز للّصق في واتساب.", "success", 3200);
    } catch {
      showToast("تعذر النسخ التلقائي على هذا المتصفح.", "error", 3200);
    }
    return;
  }

  saveCurrentToHistory({ silent: true });

  if (action === "download-pdf") {
    rememberExportFormat("pdf");
    showProgress("جارٍ تجهيز ملف PDF للتحميل...");
    try {
      const { blob, filename } = await generateInvoicePdf(state.draft, state.settings);
      downloadBlob(blob, filename);
      hideProgress();
      closeExportSheet();
      showToast(`تم تحميل ${filename}`, "success", 2800);
    } catch (err) {
      hideProgress();
      showToast(`تعذر تحميل PDF: ${err?.message || "خطأ غير متوقع"}`, "error", 4500);
    }
    return;
  }

  if (action === "download-png") {
    rememberExportFormat("png");
    showProgress("جارٍ تجهيز الصورة للتحميل...");
    try {
      const { blob, filename } = await generateInvoicePng(state.draft, state.settings);
      downloadBlob(blob, filename);
      hideProgress();
      closeExportSheet();
      showToast(`تم تحميل ${filename}`, "success", 2800);
    } catch (err) {
      hideProgress();
      showToast(`تعذر تحميل الصورة: ${err?.message || "خطأ غير متوقع"}`, "error", 4500);
    }
    return;
  }

  if (action === "share-pdf" || action === "share-png" || action === "share-jpeg") {
    const isPdf = action === "share-pdf";
    const imgFmt = action === "share-jpeg" ? "jpeg" : "png";
    rememberExportFormat(isPdf ? "pdf" : imgFmt);
    showProgress(
      isPdf
        ? "جارٍ تجهيز ملف PDF..."
        : imgFmt === "jpeg"
          ? "جارٍ تجهيز صورة JPG خفيفة..."
          : "جارٍ تجهيز صورة PNG عالية الدقة..."
    );

    try {
      const result = isPdf
        ? await generateInvoicePdf(state.draft, state.settings)
        : await generateInvoiceImage(state.draft, state.settings, imgFmt);

      const title = `فاتورة ${state.settings.shopName} #${state.draft.invoiceNumber}`;
      const text = `فاتورة مبيعات من «${state.settings.shopName}» — رقم #${state.draft.invoiceNumber}`;

      if (!inSheet) setBusy(false);

      const outcome = await executeShareDecision({ file: result.file, title, text });

      if (outcome.status === "aborted") {
        if (inSheet) setExportSheetView("options");
        return;
      }

      if (outcome.status === "needs_gesture") {
        openShareRecoveryModal(outcome);
        return;
      }

      if (inSheet) closeExportSheet();

      if (outcome.status === "downloaded_fallback") {
        if (outcome.reason === "insecure_context") {
          showToast(
            "تم تحميل الملف. للمشاركة المباشرة على أندرويد افتح التطبيق عبر رابط https:// في Chrome.",
            "info",
            5200
          );
        } else if (outcome.reason === "unsupported") {
          showToast(
            `المتصفح الحالي لا يدعم مشاركة الملفات مباشرة — تم تحميل ${result.filename} بدلاً من ذلك.`,
            "info",
            4500
          );
        } else {
          showToast(`تعذرت المشاركة المباشرة — تم تحميل ${result.filename}`, "info", 4200);
        }
        return;
      }

      if (outcome.status === "shared") {
        showToast("تمت مشاركة الفاتورة بنجاح.", "success", 2400);
      }
    } catch (err) {
      hideProgress();
      console.error(err);
      showToast(`تعذر التصدير: ${err?.message || "خطأ غير متوقع"}`, "error", 4800);
    }
  }
}

async function handleExportPdfShare() {
  return runExportAction("share-pdf");
}

async function handleExportPng() {
  return runExportAction("share-png");
}

function handlePrintInvoice() {
  saveCurrentToHistory({ silent: true });
  const dims = getResolvedPaperDimensions(state.settings);
  updatePrintPageStyle(dims);
  renderInvoiceInto(el.printRoot, state.draft, state.settings);
  window.print();
}

// ---------------------------------------------------------------------------
// Settings Modal
// ---------------------------------------------------------------------------
function openSettingsModal() {
  el.settingShopName.value = state.settings.shopName;
  el.settingInvoiceTitle.value = state.settings.invoiceTitle;
  el.settingNextNumber.value = String(state.settings.nextInvoiceNumber);
  el.settingPaperSize.value = state.settings.paperSize;
  el.settingCustomWidth.value = String(state.settings.customWidthMm);
  el.settingCustomHeight.value = String(state.settings.customHeightMm);
  el.settingCustomSizeFields.hidden = state.settings.paperSize !== "custom";
  el.settingsModal.hidden = false;
}

function closeSettingsModal() {
  el.settingsModal.hidden = true;
}

function saveSettingsFromModal() {
  state.settings.shopName = el.settingShopName.value.trim() || "المحل";
  state.settings.invoiceTitle = el.settingInvoiceTitle.value.trim() || "فاتورة مبيعات";
  state.settings.nextInvoiceNumber = Math.max(1, Math.floor(Number(el.settingNextNumber.value) || 1));
  state.settings.paperSize = el.settingPaperSize.value;
  if (state.settings.paperSize === "custom") {
    state.settings.customWidthMm = clampMm(el.settingCustomWidth.value, 58, 420, 160);
    state.settings.customHeightMm = clampMm(el.settingCustomHeight.value, 80, 594, 220);
  }
  persistSettings();
  closeSettingsModal();
  refreshAll({ rebuildItems: false });
  showToast("تم حفظ الإعدادات.", "success", 2200);
}

// ---------------------------------------------------------------------------
// Event Listeners
// ---------------------------------------------------------------------------
function bindEvents() {
  // Mobile tabs
  el.tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => setActiveTab(btn.dataset.tab));
  });

  // Desktop history toggles
  el.btnOpenHistoryDesktop?.addEventListener("click", () => setActiveTab("history"));
  el.btnCloseHistoryDesktop?.addEventListener("click", () => setActiveTab("preview"));

  // Top bar actions
  el.btnNewInvoice.addEventListener("click", () => startNewInvoice());
  el.btnCancelEdit.addEventListener("click", () => startNewInvoice({ force: true }));
  el.btnOpenSettings.addEventListener("click", openSettingsModal);
  el.btnCloseSettings.addEventListener("click", closeSettingsModal);
  el.btnSaveSettings.addEventListener("click", saveSettingsFromModal);
  el.settingPaperSize.addEventListener("change", () => {
    el.settingCustomSizeFields.hidden = el.settingPaperSize.value !== "custom";
  });

  // Close modals when tapping backdrop or pressing Escape
  [el.settingsModal, el.shareModal, el.confirmModal, el.exportModal].forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.hidden = true;
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      [el.settingsModal, el.shareModal, el.confirmModal, el.exportModal].forEach((m) => {
        if (!m.hidden) m.hidden = true;
      });
    }
  });

  // Confirm modal
  el.btnConfirmCancel.addEventListener("click", closeConfirm);
  el.btnConfirmOk.addEventListener("click", () => {
    const fn = state.pendingConfirmAction;
    closeConfirm();
    if (typeof fn === "function") fn();
  });

  // Invoice header inputs
  el.inputInvoiceNumber.addEventListener("input", () => {
    state.draft.invoiceNumber = el.inputInvoiceNumber.value;
    scheduleDraftSave();
    renderPreviewSheet();
  });

  el.inputDate.addEventListener("input", () => {
    state.draft.date = el.inputDate.value || getTodayLocalIso();
    scheduleDraftSave();
    renderPreviewSheet();
  });

  el.inputCustomerName.addEventListener("input", () => {
    state.draft.customerName = el.inputCustomerName.value;
    scheduleDraftSave();
    renderPreviewSheet();
  });

  el.inputDiscount.addEventListener("input", () => {
    state.draft.discount = el.inputDiscount.value;
    updateLiveTotalsUI();
    scheduleDraftSave();
    renderPreviewSheet();
  });

  el.inputNotes.addEventListener("input", () => {
    state.draft.notes = el.inputNotes.value;
    scheduleDraftSave();
    renderPreviewSheet();
  });

  // Item list delegation (keeps numeric keypad open while typing!)
  el.itemsList.addEventListener("input", (e) => {
    const input = e.target.closest("input[data-field]");
    if (!input) return;
    const card = input.closest(".item-card");
    const id = card?.dataset.itemId;
    const item = state.draft.items.find((x) => x.id === id);
    if (!item) return;

    item[input.dataset.field] = input.value;
    updateLiveTotalsUI();
    scheduleDraftSave();
    renderPreviewSheet();
  });

  el.itemsList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action='remove']");
    if (!btn || state.draft.items.length <= 1) return;
    const card = btn.closest(".item-card");
    const id = card?.dataset.itemId;
    state.draft.items = state.draft.items.filter((x) => x.id !== id);
    renderItemsList();
    updateLiveTotalsUI();
    scheduleDraftSave();
    renderPreviewSheet();
  });

  el.btnAddItem.addEventListener("click", () => {
    haptic(10);
    const newItem = createEmptyItem();
    state.draft.items.push(newItem);
    renderItemsList();
    updateLiveTotalsUI();
    scheduleDraftSave();
    renderPreviewSheet();

    const newCard = el.itemsList.querySelector(`[data-item-id="${newItem.id}"] input[data-field="name"]`);
    if (newCard) newCard.focus();
  });

  // Auto-select default quantity "1" on focus so cashiers replace it in one tap
  el.itemsList.addEventListener("focusin", (e) => {
    const input = e.target.closest("input[data-field='quantity']");
    if (input && input.value.trim() === "1") {
      setTimeout(() => input.select(), 0);
    }
  });

  // Fast keyboard Enter navigation: name -> price -> qty -> add next row
  el.itemsList.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const input = e.target.closest("input[data-field]");
    if (!input) return;
    const card = input.closest(".item-card");
    if (!card) return;
    e.preventDefault();
    const field = input.dataset.field;
    if (field === "name") {
      card.querySelector("input[data-field='unitPrice']")?.focus();
    } else if (field === "unitPrice") {
      card.querySelector("input[data-field='quantity']")?.focus();
    } else if (field === "quantity") {
      const nextCard = card.nextElementSibling;
      if (nextCard) {
        nextCard.querySelector("input[data-field='name']")?.focus();
      } else {
        el.btnAddItem.click();
      }
    }
  });

  // Display options toggles
  const bindToggle = (checkbox, key) => {
    checkbox.addEventListener("change", () => {
      state.settings[key] = checkbox.checked;
      persistSettings();
      syncHeaderAndOptions();
      updateLiveTotalsUI();
      renderPreviewSheet();
    });
  };

  bindToggle(el.toggleSplitEgp, "splitEgp");
  bindToggle(el.toggleSerial, "showSerial");
  bindToggle(el.toggleDiscount, "showDiscount");
  bindToggle(el.toggleNotes, "showNotes");
  bindToggle(el.toggleSignature, "showSignature");
  bindToggle(el.toggleTafqeet, "showTafqeet");

  el.btnQuickSplitEgp.addEventListener("click", () => {
    state.settings.splitEgp = !state.settings.splitEgp;
    persistSettings();
    syncHeaderAndOptions();
    updateLiveTotalsUI();
    renderPreviewSheet();
  });

  // Paper theme selectors (drawer + preview dots)
  el.themeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.settings.paperTheme = btn.dataset.theme;
      persistSettings();
      syncHeaderAndOptions();
      renderPreviewSheet();
    });
  });

  // Paper size selector
  el.selectPaperSize.addEventListener("change", () => {
    state.settings.paperSize = el.selectPaperSize.value;
    persistSettings();
    syncHeaderAndOptions();
    renderPreviewSheet();
  });

  const handleCustomDimChange = () => {
    state.settings.customWidthMm = clampMm(el.inputCustomWidth.value, 58, 420, 160);
    state.settings.customHeightMm = clampMm(el.inputCustomHeight.value, 80, 594, 220);
    persistSettings();
    syncHeaderAndOptions();
    renderPreviewSheet();
  };

  el.inputCustomWidth.addEventListener("change", handleCustomDimChange);
  el.inputCustomHeight.addEventListener("change", handleCustomDimChange);

  // History actions
  el.btnSaveHistory.addEventListener("click", () => saveCurrentToHistory({ silent: false }));
  el.historySearch.addEventListener("input", renderHistoryList);

  el.historyList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-history-action]");
    if (!btn) return;
    const card = btn.closest(".history-card");
    const id = card?.dataset.historyId;
    if (!id) return;
    const action = btn.dataset.historyAction;
    if (action === "open") loadHistoryEntry(id, { asDuplicate: false });
    else if (action === "duplicate") loadHistoryEntry(id, { asDuplicate: true });
    else if (action === "delete") deleteHistoryEntry(id);
  });

  // Sticky bar & Preview buttons -> open unified Export / Share Sheet
  el.btnStickyPreview.addEventListener("click", () => {
    setActiveTab(state.activeTab === "preview" ? "form" : "preview");
  });
  el.btnExportPdfSticky.addEventListener("click", openExportSheet);
  el.btnExportPdfInline.addEventListener("click", openExportSheet);
  el.btnQuickPdfShare.addEventListener("click", handleExportPdfShare);
  el.btnExportPng.addEventListener("click", handleExportPng);
  el.btnPrintInvoice.addEventListener("click", handlePrintInvoice);

  // Unified Export Sheet wiring
  el.btnCloseExportModal.addEventListener("click", closeExportSheet);
  el.exportSizePills.forEach((btn) => {
    btn.addEventListener("click", () => {
      haptic(8);
      state.settings.paperSize = btn.dataset.exportSize;
      persistSettings();
      syncHeaderAndOptions();
      renderPreviewSheet();
    });
  });
  el.exportActionButtons.forEach((btn) => {
    btn.addEventListener("click", () => runExportAction(btn.dataset.exportAction));
  });

  const handleFreshGestureShare = async () => {
    const payload = state.pendingSharePayload;
    if (!payload?.file) {
      closeShareRecoveryModal();
      setExportSheetView("options");
      return;
    }
    try {
      // Called synchronously inside fresh tap gesture!
      await navigator.share({
        files: [payload.file],
        title: payload.title,
        text: payload.text,
      });
      closeShareRecoveryModal();
      closeExportSheet();
      state.pendingSharePayload = null;
      showToast("تمت مشاركة الفاتورة بنجاح.", "success", 2400);
    } catch (err) {
      if (err?.name === "AbortError") {
        // Silent cancel
        return;
      }
      showToast("تعذرت المشاركة المباشرة — يمكنك الضغط على «حفظ على الجهاز».", "error", 3800);
    }
  };

  el.btnExportReadyShare.addEventListener("click", handleFreshGestureShare);
  el.btnExportReadyDownload.addEventListener("click", () => {
    const payload = state.pendingSharePayload;
    if (payload?.file) {
      downloadBlob(payload.file, payload.file.name);
      showToast(`تم تحميل ${payload.file.name}`, "success", 2800);
    }
    closeExportSheet();
  });
  el.btnExportReadyBack.addEventListener("click", () => setExportSheetView("options"));

  // Fresh-gesture recovery modal buttons (when triggered from direct quick buttons)
  el.btnShareNow.addEventListener("click", handleFreshGestureShare);

  el.btnShareFallbackDownload.addEventListener("click", () => {
    const payload = state.pendingSharePayload;
    if (payload?.file) {
      downloadBlob(payload.file, payload.file.name);
      showToast(`تم تحميل ${payload.file.name}`, "success", 2800);
    }
    closeShareRecoveryModal();
  });

  el.btnCloseShareModal.addEventListener("click", closeShareRecoveryModal);

  // Keep preview scaled cleanly on resize/orientation change
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(state.previewRaf);
      state.previewRaf = requestAnimationFrame(fitPreviewScale);
    });
    ro.observe(el.previewViewport);
  }
  window.addEventListener("resize", () => {
    cancelAnimationFrame(state.previewRaf);
    state.previewRaf = requestAnimationFrame(fitPreviewScale);
  });

  // Save draft right before page closes/backgrounded on Android Chrome
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      saveDraftImmediately();
    }
  });
}

// ---------------------------------------------------------------------------
// Init & Lightweight PWA Registration
// ---------------------------------------------------------------------------
function registerServiceWorker() {
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

mountFixedTopbarLogo();
refreshAll({ rebuildItems: true });
renderHistoryList();
bindEvents();
registerServiceWorker();
