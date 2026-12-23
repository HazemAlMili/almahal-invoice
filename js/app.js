// Al-Mahal Coffee Shop Invoice App — Clean Mobile-First Controller
import { ALMAHAL_LOGO_DATA_URL, ALMAHAL_LOGO_SVG_FALLBACK } from "./logo-data.js";
import {
  calculateInvoiceTotals,
  calculateLineTotalPiastres,
  formatEgp,
  splitEgp,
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
  downloadBlob,
  executeShareDecision,
  generateInvoiceImage,
  generateInvoicePdf,
  MM_TO_PX,
} from "./pdf-export.js";

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const state = {
  settings: loadSettings(),
  history: loadHistory(),
  draft: null,
  activeTab: "form",
  pendingSharePayload: null,
  pendingConfirmAction: null,
  deferredInstallPrompt: null,
  draftSaveTimer: null,
  previewRaf: null,
};

state.draft = loadDraft(state.settings.nextInvoiceNumber);

// ---------------------------------------------------------------------------
// DOM Refs
// ---------------------------------------------------------------------------
const el = {
  topbarLogo: document.getElementById("topbar-logo-container"),
  topbarShopName: document.getElementById("topbar-shop-name"),
  btnInstallApp: document.getElementById("btn-install-app"),
  workspace: document.getElementById("workspace"),
  tabButtons: Array.from(document.querySelectorAll(".tab-btn")),
  historyCountBadge: document.getElementById("history-count-badge"),

  editingBanner: document.getElementById("editing-banner"),
  editingBannerNum: document.getElementById("editing-banner-num"),
  btnCancelEdit: document.getElementById("btn-cancel-edit"),

  inputInvoiceNumber: document.getElementById("input-invoice-number"),
  inputDate: document.getElementById("input-date"),
  inputCustomerName: document.getElementById("input-customer-name"),

  itemsList: document.getElementById("items-list"),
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
  btnExportOpenSticky: document.getElementById("btn-export-open-sticky"),
  btnExportOpenPreview: document.getElementById("btn-export-open-preview"),
  btnPrintInvoice: document.getElementById("btn-print-invoice"),

  historySearch: document.getElementById("input-history-search"),
  historyList: document.getElementById("history-list"),

  exportModal: document.getElementById("export-modal"),
  exportViewOptions: document.getElementById("export-view-options"),
  exportViewLoading: document.getElementById("export-view-loading"),
  exportLoadingText: document.getElementById("export-loading-text"),
  exportViewReady: document.getElementById("export-view-ready"),
  exportReadyFileName: document.getElementById("export-ready-file-name"),
  btnCloseExportModal: document.getElementById("btn-close-export-modal"),
  btnExportReadyShare: document.getElementById("btn-export-ready-share"),
  btnExportReadyDownload: document.getElementById("btn-export-ready-download"),
  exportActionButtons: Array.from(document.querySelectorAll("[data-export-action]")),

  installModal: document.getElementById("install-modal"),
  installModalDesc: document.getElementById("install-modal-desc"),
  btnCloseInstallModal: document.getElementById("btn-close-install-modal"),

  settingsModal: document.getElementById("settings-modal"),
  btnOpenSettings: document.getElementById("btn-open-settings"),
  btnCloseSettings: document.getElementById("btn-close-settings"),
  settingShopName: document.getElementById("setting-shop-name"),
  settingInvoiceTitle: document.getElementById("setting-invoice-title"),
  settingNextNumber: document.getElementById("setting-next-number"),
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
// Helpers
// ---------------------------------------------------------------------------
function haptic(ms = 12) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore on unsupported devices
  }
}

function showToast(message, type = "info", duration = 2800) {
  const toast = document.createElement("div");
  toast.className = `toast ${type === "error" ? "toast-error" : type === "success" ? "toast-success" : ""}`;
  toast.textContent = message;
  el.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 0.22s ease";
    setTimeout(() => toast.remove(), 240);
  }, duration);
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
// PWA Add to Home Screen
// ---------------------------------------------------------------------------
function isStandaloneMode() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

function updateInstallButtonVisibility() {
  if (!el.btnInstallApp) return;
  el.btnInstallApp.hidden = isStandaloneMode();
}

function isIosDevice() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent || "");
}

async function handleInstallClick() {
  haptic(10);
  if (state.deferredInstallPrompt) {
    state.deferredInstallPrompt.prompt();
    try {
      const choice = await state.deferredInstallPrompt.userChoice;
      if (choice?.outcome === "accepted") {
        el.btnInstallApp.hidden = true;
        showToast("تمت إضافة التطبيق للشاشة الرئيسية.", "success");
      }
    } catch {
      // Ignored
    }
    state.deferredInstallPrompt = null;
    return;
  }

  // Helpful short guide when browser doesn't trigger native prompt (e.g. iOS Safari or Chrome desktop)
  if (isIosDevice()) {
    el.installModalDesc.innerHTML =
      'اضغط زر المشاركة <strong>↑</strong> في المتصفح ثم اختر <strong>«إضافة إلى الشاشة الرئيسية»</strong>.';
  } else {
    el.installModalDesc.innerHTML =
      'من قائمة المتصفح (<strong>⋮</strong>) اختر <strong>«إضافة إلى الشاشة الرئيسية»</strong> أو <strong>«تثبيت التطبيق»</strong>.';
  }
  el.installModal.hidden = false;
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------
function persistSettings() {
  const res = saveSettings(state.settings);
  state.settings = res.value;
}

function scheduleDraftSave() {
  clearTimeout(state.draftSaveTimer);
  state.draftSaveTimer = setTimeout(() => {
    const res = saveDraft(state.draft, state.settings.nextInvoiceNumber);
    if (!res.ok && res.reason === "quota") {
      showToast("المساحة ممتلئة — احذف فواتير قديمة من السجل.", "error");
    }
  }, 180);
}

function saveDraftImmediately() {
  clearTimeout(state.draftSaveTimer);
  saveDraft(state.draft, state.settings.nextInvoiceNumber);
}

function hasUnsavedDraftContent() {
  if (String(state.draft.customerName || "").trim()) return true;
  if (String(state.draft.discount || "").trim()) return true;
  if (String(state.draft.notes || "").trim()) return true;
  return state.draft.items.some(
    (it) => String(it.name || "").trim() !== "" || String(it.unitPrice || "").trim() !== ""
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

  if (tab === "history") renderHistoryList();
}

function syncHeaderAndOptions() {
  if (el.topbarShopName) el.topbarShopName.textContent = state.settings.shopName;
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
  el.btnQuickSplitEgp.classList.toggle("is-active", state.settings.splitEgp);

  const dims = getResolvedPaperDimensions(state.settings);
  el.previewSizePill.textContent =
    dims.key === "80mm" ? "80mm" : dims.key === "custom" ? `${dims.widthMm}×${dims.heightMm}` : dims.key;

  updatePrintPageStyle(dims);
}

function updatePrintPageStyle(dims) {
  el.dynamicPrintPage.textContent = dims.dynamicHeight
    ? `@page { size: ${dims.widthMm}mm auto; margin: 0; }`
    : `@page { size: ${dims.widthMm}mm ${dims.heightMm}mm; margin: 0; }`;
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
  el.itemsList.innerHTML = state.draft.items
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
            placeholder="الصنف"
            value="${escapeHtml(item.name)}"
          />
          <button
            type="button"
            class="btn-remove-item"
            data-action="remove"
            aria-label="حذف"
            ${canRemove ? "" : "disabled"}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
            </svg>
          </button>
        </div>

        <div class="item-card-bottom">
          <div>
            <span class="item-mini-label">الإجمالي</span>
            <div class="item-line-total-box">
              <span class="item-line-total-val" data-line-total>${escapeHtml(formatEgp(linePiastres))}</span>
              <span class="item-line-total-sub" data-line-split ${state.settings.splitEgp ? "" : "hidden"}>${escapeHtml(pounds)} ج | ${escapeHtml(piastres)} ق</span>
            </div>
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
            <span class="item-mini-label">الفئة</span>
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
        </div>
      </div>`;
    })
    .join("");
}

function updateLiveTotalsUI() {
  const totals = calculateInvoiceTotals(
    state.draft.items,
    state.draft.discount,
    state.settings.showDiscount
  );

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
}

function renderPreviewSheet() {
  renderInvoiceInto(el.previewSheetHost, state.draft, state.settings);
  cancelAnimationFrame(state.previewRaf);
  state.previewRaf = requestAnimationFrame(fitPreviewScale);
}

function fitPreviewScale() {
  const sheet = el.previewSheetHost.querySelector(".inv-sheet");
  if (!sheet) return;
  const dims = getResolvedPaperDimensions(state.settings);
  const availableWidth = Math.max(200, el.previewViewport.clientWidth - 20);
  const sheetNaturalWidthPx = sheet.offsetWidth || dims.widthMm * MM_TO_PX;
  const sheetNaturalHeightPx = sheet.offsetHeight || 500;

  const scale = Math.min(1, availableWidth / sheetNaturalWidthPx);
  el.previewScaleBox.style.width = `${Math.round(sheetNaturalWidthPx * scale)}px`;
  el.previewScaleBox.style.height = `${Math.round(sheetNaturalHeightPx * scale)}px`;
  el.previewSheetHost.style.width = `${sheetNaturalWidthPx}px`;
  el.previewSheetHost.style.transform = `scale(${scale})`;
  el.previewSheetHost.style.transformOrigin = "top right";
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
    return (
      String(entry.invoiceNumber || "").toLowerCase().includes(query) ||
      String(entry.customerName || "").toLowerCase().includes(query)
    );
  });

  if (filtered.length === 0) {
    el.historyList.innerHTML = `<div class="history-empty">${
      state.history.length === 0 ? "لا توجد فواتير محفوظة." : "لا توجد نتائج."
    }</div>`;
    return;
  }

  el.historyList.innerHTML = filtered
    .map((entry) => {
      const customer = String(entry.customerName || "").trim() || "عميل نقدي";
      return `<article class="history-card" data-history-id="${escapeHtml(entry.id)}">
        <div class="history-card-top">
          <div>
            <h3 class="history-card-title">#${escapeHtml(entry.invoiceNumber)} — ${escapeHtml(customer)}</h3>
            <div class="history-card-meta"><span dir="ltr">${escapeHtml(formatDisplayDate(entry.date))}</span></div>
          </div>
          <div class="history-card-total">${escapeHtml(formatEgp(entry.grandTotalPiastres || 0))} ج.م</div>
        </div>
        <div class="history-card-actions">
          <button type="button" class="btn btn-secondary" data-history-action="open">فتح</button>
          <button type="button" class="btn btn-secondary" data-history-action="duplicate">نسخ</button>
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
// History & Draft Actions
// ---------------------------------------------------------------------------
function saveCurrentToHistory({ silent = false } = {}) {
  const totals = calculateInvoiceTotals(
    state.draft.items,
    state.draft.discount,
    state.settings.showDiscount
  );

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
    savedAt: new Date().toISOString(),
  };

  if (existingIdx >= 0) state.history[existingIdx] = record;
  else state.history.unshift(record);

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

  if (!silent) {
    showToast(res.ok ? `تم حفظ #${record.invoiceNumber}` : "تعذر الحفظ", res.ok ? "success" : "error");
  }
}

function startNewInvoice({ force = false } = {}) {
  const execute = () => {
    const nextNum = computeNextInvoiceNumber("", state.history, state.settings.nextInvoiceNumber);
    state.settings.nextInvoiceNumber = nextNum;
    state.draft = createDefaultDraft(nextNum);
    persistSettings();
    saveDraftImmediately();
    refreshAll({ rebuildItems: true });
    setActiveTab("form");
  };

  if (!force && hasUnsavedDraftContent() && !state.draft.editingHistoryId) {
    openConfirm("فاتورة جديدة؟", "سيتم مسح البيانات الحالية.", execute);
    return;
  }
  execute();
}

function loadHistoryEntry(id, { asDuplicate = false } = {}) {
  const entry = state.history.find((h) => h.id === id);
  if (!entry) return;

  if (asDuplicate) {
    const nextNum = computeNextInvoiceNumber("", state.history, state.settings.nextInvoiceNumber);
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
  }

  saveDraftImmediately();
  refreshAll({ rebuildItems: true });
  setActiveTab("form");
}

function deleteHistoryEntry(id) {
  const entry = state.history.find((h) => h.id === id);
  if (!entry) return;
  openConfirm(`حذف #${entry.invoiceNumber}؟`, "لا يمكن التراجع بعد الحذف.", () => {
    state.history = state.history.filter((h) => h.id !== id);
    if (state.draft.editingHistoryId === id) {
      state.draft.editingHistoryId = null;
      saveDraftImmediately();
      syncFormMetaInputs();
    }
    saveHistory(state.history);
    renderHistoryList();
  });
}

// ---------------------------------------------------------------------------
// Simple 2-Option Export Sheet (PDF or Image)
// ---------------------------------------------------------------------------
function setExportSheetView(mode, message = "") {
  el.exportViewOptions.hidden = mode !== "options";
  el.exportViewLoading.hidden = mode !== "loading";
  el.exportViewReady.hidden = mode !== "ready";
  if (mode === "loading" && message) {
    el.exportLoadingText.textContent = message;
  }
}

function openExportSheet() {
  haptic(10);
  setExportSheetView("options");
  el.exportModal.hidden = false;
}

function closeExportSheet() {
  el.exportModal.hidden = true;
}

async function runExportAction(action) {
  haptic(12);
  if (action === "print") {
    closeExportSheet();
    handlePrintInvoice();
    return;
  }

  saveCurrentToHistory({ silent: true });
  const isPdf = action === "share-pdf";
  setExportSheetView("loading", isPdf ? "جارٍ تجهيز PDF..." : "جارٍ تجهيز الصورة...");

  try {
    const result = isPdf
      ? await generateInvoicePdf(state.draft, state.settings)
      : await generateInvoiceImage(state.draft, state.settings, "png");

    // Share strictly as a file without caption/text for images so WhatsApp leaves caption empty
    const shareOpts = isPdf
      ? { file: result.file, title: `فاتورة ${state.settings.shopName} #${state.draft.invoiceNumber}` }
      : { file: result.file };
    const outcome = await executeShareDecision(shareOpts);

    if (outcome.status === "aborted") {
      setExportSheetView("options");
      return;
    }

    if (outcome.status === "needs_gesture") {
      state.pendingSharePayload = outcome;
      el.exportReadyFileName.textContent = outcome.file.name;
      setExportSheetView("ready");
      return;
    }

    closeExportSheet();
    if (outcome.status === "downloaded_fallback") {
      showToast(`تم تحميل ${result.filename}`, "success");
    } else if (outcome.status === "shared") {
      showToast("تمت المشاركة.", "success", 2000);
    }
  } catch (err) {
    setExportSheetView("options");
    console.error(err);
    showToast("تعذر التصدير.", "error");
  }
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
  el.settingsModal.hidden = false;
}

function closeSettingsModal() {
  el.settingsModal.hidden = true;
}

function saveSettingsFromModal() {
  state.settings.shopName = el.settingShopName.value.trim() || "المحل";
  state.settings.invoiceTitle = el.settingInvoiceTitle.value.trim() || "فاتورة مبيعات";
  state.settings.nextInvoiceNumber = Math.max(1, Math.floor(Number(el.settingNextNumber.value) || 1));
  persistSettings();
  closeSettingsModal();
  refreshAll({ rebuildItems: false });
  showToast("تم الحفظ.", "success", 1800);
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
function bindEvents() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    updateInstallButtonVisibility();
  });
  window.addEventListener("appinstalled", () => {
    state.deferredInstallPrompt = null;
    if (el.btnInstallApp) el.btnInstallApp.hidden = true;
  });

  el.btnInstallApp?.addEventListener("click", handleInstallClick);
  el.btnCloseInstallModal?.addEventListener("click", () => {
    el.installModal.hidden = true;
  });

  el.tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => setActiveTab(btn.dataset.tab));
  });

  el.btnOpenHistoryDesktop?.addEventListener("click", () => setActiveTab("history"));
  el.btnCloseHistoryDesktop?.addEventListener("click", () => setActiveTab("preview"));

  el.btnNewInvoice.addEventListener("click", () => startNewInvoice());
  el.btnCancelEdit.addEventListener("click", () => startNewInvoice({ force: true }));
  el.btnOpenSettings.addEventListener("click", openSettingsModal);
  el.btnCloseSettings.addEventListener("click", closeSettingsModal);
  el.btnSaveSettings.addEventListener("click", saveSettingsFromModal);

  [el.settingsModal, el.confirmModal, el.exportModal, el.installModal].forEach((backdrop) => {
    backdrop?.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.hidden = true;
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      [el.settingsModal, el.confirmModal, el.exportModal, el.installModal].forEach((m) => {
        if (m && !m.hidden) m.hidden = true;
      });
    }
  });

  el.btnConfirmCancel.addEventListener("click", closeConfirm);
  el.btnConfirmOk.addEventListener("click", () => {
    const fn = state.pendingConfirmAction;
    closeConfirm();
    if (typeof fn === "function") fn();
  });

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

  el.itemsList.addEventListener("input", (e) => {
    const input = e.target.closest("input[data-field]");
    if (!input) return;
    const card = input.closest(".item-card");
    const item = state.draft.items.find((x) => x.id === card?.dataset.itemId);
    if (!item) return;
    item[input.dataset.field] = input.value;
    updateLiveTotalsUI();
    scheduleDraftSave();
    renderPreviewSheet();
  });

  el.itemsList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action='remove']");
    if (!btn || state.draft.items.length <= 1) return;
    const id = btn.closest(".item-card")?.dataset.itemId;
    state.draft.items = state.draft.items.filter((x) => x.id !== id);
    renderItemsList();
    updateLiveTotalsUI();
    scheduleDraftSave();
    renderPreviewSheet();
  });

  el.itemsList.addEventListener("focusin", (e) => {
    const input = e.target.closest("input[data-field='quantity']");
    if (input && input.value.trim() === "1") {
      setTimeout(() => input.select(), 0);
    }
  });

  el.itemsList.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const input = e.target.closest("input[data-field]");
    if (!input) return;
    const card = input.closest(".item-card");
    if (!card) return;
    e.preventDefault();
    if (input.dataset.field === "name") card.querySelector("input[data-field='unitPrice']")?.focus();
    else if (input.dataset.field === "unitPrice") card.querySelector("input[data-field='quantity']")?.focus();
    else {
      const nextCard = card.nextElementSibling;
      if (nextCard) nextCard.querySelector("input[data-field='name']")?.focus();
      else el.btnAddItem.click();
    }
  });

  el.btnAddItem.addEventListener("click", () => {
    haptic(10);
    const newItem = createEmptyItem();
    state.draft.items.push(newItem);
    renderItemsList();
    updateLiveTotalsUI();
    scheduleDraftSave();
    renderPreviewSheet();
    el.itemsList.querySelector(`[data-item-id="${newItem.id}"] input[data-field="name"]`)?.focus();
  });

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

  el.themeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.settings.paperTheme = btn.dataset.theme;
      persistSettings();
      syncHeaderAndOptions();
      renderPreviewSheet();
    });
  });

  el.selectPaperSize.addEventListener("change", () => {
    state.settings.paperSize = el.selectPaperSize.value;
    persistSettings();
    syncHeaderAndOptions();
    renderPreviewSheet();
  });

  const handleCustomDimChange = () => {
    state.settings.customWidthMm = clampMm(el.inputCustomWidth.value, 58, 420, 148);
    state.settings.customHeightMm = clampMm(el.inputCustomHeight.value, 80, 594, 210);
    persistSettings();
    syncHeaderAndOptions();
    renderPreviewSheet();
  };
  el.inputCustomWidth.addEventListener("change", handleCustomDimChange);
  el.inputCustomHeight.addEventListener("change", handleCustomDimChange);

  el.btnSaveHistory.addEventListener("click", () => saveCurrentToHistory({ silent: false }));
  el.historySearch.addEventListener("input", renderHistoryList);
  el.historyList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-history-action]");
    if (!btn) return;
    const id = btn.closest(".history-card")?.dataset.historyId;
    if (!id) return;
    const action = btn.dataset.historyAction;
    if (action === "open") loadHistoryEntry(id, { asDuplicate: false });
    else if (action === "duplicate") loadHistoryEntry(id, { asDuplicate: true });
    else if (action === "delete") deleteHistoryEntry(id);
  });

  el.btnStickyPreview.addEventListener("click", () => {
    setActiveTab(state.activeTab === "preview" ? "form" : "preview");
  });
  el.btnExportOpenSticky.addEventListener("click", openExportSheet);
  el.btnExportOpenPreview.addEventListener("click", openExportSheet);
  el.btnPrintInvoice.addEventListener("click", handlePrintInvoice);

  el.btnCloseExportModal.addEventListener("click", closeExportSheet);
  el.exportActionButtons.forEach((btn) => {
    btn.addEventListener("click", () => runExportAction(btn.dataset.exportAction));
  });

  el.btnExportReadyShare.addEventListener("click", async () => {
    const payload = state.pendingSharePayload;
    if (!payload?.file) return closeExportSheet();
    try {
      const shareData = { files: [payload.file] };
      if (payload.title) shareData.title = payload.title;
      if (payload.text) shareData.text = payload.text;
      await navigator.share(shareData);
      closeExportSheet();
      state.pendingSharePayload = null;
      showToast("تمت المشاركة.", "success", 2000);
    } catch (err) {
      if (err?.name !== "AbortError") showToast("اضغط تحميل.", "error");
    }
  });

  el.btnExportReadyDownload.addEventListener("click", () => {
    const payload = state.pendingSharePayload;
    if (payload?.file) {
      downloadBlob(payload.file, payload.file.name);
      showToast(`تم تحميل ${payload.file.name}`, "success");
    }
    closeExportSheet();
  });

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

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") saveDraftImmediately();
  });
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

mountFixedTopbarLogo();
updateInstallButtonVisibility();
refreshAll({ rebuildItems: true });
renderHistoryList();
bindEvents();
registerServiceWorker();
