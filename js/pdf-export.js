// High-DPI Arabic PDF/PNG export (rasterized RTL DOM -> jsPDF) + Web Share API Level 2 flow
import { buildInvoiceSheetHtml, formatDisplayDate } from "./invoice-render.js";
import { buildInvoiceFilename, getResolvedPaperDimensions } from "./storage.js";
import { calculateInvoiceTotals, formatEgp, formatQuantityDisplay, tafqeetEgp } from "./arithmetic.js";

const MM_TO_PX = 96 / 25.4;

function getPaperBgHex(paperTheme) {
  if (paperTheme === "linen") return "#EFE8DC";
  if (paperTheme === "classic") return "#FFFFFF";
  return "#FCFBF8";
}

function waitWithTimeout(promise, ms = 2500) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(resolve, ms)),
  ]);
}

async function waitForAssetsReady(rootEl) {
  if (document.fonts && document.fonts.ready) {
    await waitWithTimeout(document.fonts.ready.catch(() => {}), 2500);
  }
  const imgs = Array.from(rootEl.querySelectorAll("img"));
  await Promise.all(
    imgs.map(async (img) => {
      if (img.style.display === "none") return;
      try {
        if (!img.complete) {
          await waitWithTimeout(
            new Promise((resolve) => {
              img.addEventListener("load", resolve, { once: true });
              img.addEventListener("error", resolve, { once: true });
            }),
            2500
          );
        }
        if (typeof img.decode === "function" && img.complete && img.naturalWidth > 0) {
          await waitWithTimeout(img.decode().catch(() => {}), 1500);
        }
      } catch {
        // Fallback SVG will display automatically on image error
      }
    })
  );
  // Give the layout engine one frame to settle fonts & line heights
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}

/**
 * Computes safe render scale bounded to Android Chrome canvas limits (~16M px area / 4096-8192 edge).
 */
function computeSafeScale(cssWidth, cssHeight, targetScale = 2.5) {
  const maxEdge = 4096;
  const maxArea = 14_000_000;
  let scale = targetScale;
  if (cssWidth * scale > maxEdge) scale = maxEdge / cssWidth;
  if (cssHeight * scale > maxEdge) scale = Math.min(scale, maxEdge / cssHeight);
  if (cssWidth * cssHeight * scale * scale > maxArea) {
    scale = Math.min(scale, Math.sqrt(maxArea / (cssWidth * cssHeight)));
  }
  return Math.max(1.25, Math.round(scale * 100) / 100);
}

/**
 * Creates a dedicated offscreen unscaled RTL DOM node and captures it via html2canvas.
 */
export async function captureInvoiceCanvas(draft, settings) {
  if (typeof globalThis.html2canvas !== "function") {
    throw new Error("مكتبة html2canvas غير محملة.");
  }

  const dims = getResolvedPaperDimensions(settings);
  const bgHex = getPaperBgHex(settings.paperTheme);

  const stage = document.createElement("div");
  stage.className = "inv-capture-stage";
  stage.setAttribute("dir", "rtl");
  stage.setAttribute("aria-hidden", "true");
  stage.style.cssText = [
    "position:fixed",
    "left:-10000px",
    "top:0",
    "margin:0",
    "padding:0",
    "opacity:1",
    "visibility:visible",
    "pointer-events:none",
    `width:${dims.widthMm}mm`,
    "background:transparent",
    "transform:none",
    "z-index:-1",
  ].join(";");

  stage.innerHTML = buildInvoiceSheetHtml(draft, settings);
  document.body.appendChild(stage);

  try {
    const sheetEl = stage.querySelector(".inv-sheet");
    if (!sheetEl) throw new Error("تعذر تجهيز قالب الفاتورة.");

    await waitForAssetsReady(sheetEl);

    const sheetRect = sheetEl.getBoundingClientRect();
    const cssWidth = Math.max(1, sheetRect.width);
    const cssHeight = Math.max(1, sheetRect.height);

    // Collect row and block bottom boundaries in CSS px relative to sheetEl
    const breakElements = Array.from(
      sheetEl.querySelectorAll("[data-invoice-row], [data-invoice-summary], [data-invoice-block]")
    );
    const blocks = breakElements
      .map((el) => {
        const r = el.getBoundingClientRect();
        return {
          top: Math.max(0, r.top - sheetRect.top),
          bottom: Math.max(0, r.bottom - sheetRect.top),
        };
      })
      .filter((b) => b.bottom > b.top);

    const desiredScale = dims.key === "A4" ? 2.5 : 3;
    const scale = computeSafeScale(cssWidth, cssHeight, desiredScale);

    const canvas = await globalThis.html2canvas(sheetEl, {
      scale,
      useCORS: true,
      allowTaint: false,
      backgroundColor: bgHex,
      logging: false,
      width: Math.ceil(cssWidth),
      height: Math.ceil(cssHeight),
      windowWidth: Math.max(Math.ceil(cssWidth), 1200),
      scrollX: 0,
      scrollY: 0,
    });

    return { canvas, cssWidth, cssHeight, scale, blocks, dims, bgHex };
  } finally {
    stage.remove();
  }
}

/**
 * Slices a tall canvas height into page ranges [startPx, endPx] avoiding cuts through rows/blocks.
 */
export function computePageSlices(totalHeightCss, pageHeightCss, blocks) {
  const safePageH = Math.max(100, pageHeightCss);
  if (totalHeightCss <= safePageH * 1.06) {
    // Small overflow fits cleanly onto a single page with gentle scaling
    return [{ start: 0, end: totalHeightCss, fitSingle: true }];
  }

  const slices = [];
  let cursor = 0;
  const safetyLimit = 100;

  while (cursor < totalHeightCss - 2 && slices.length < safetyLimit) {
    const rawEnd = Math.min(totalHeightCss, cursor + safePageH);
    if (rawEnd >= totalHeightCss - 2) {
      slices.push({ start: cursor, end: totalHeightCss, fitSingle: false });
      break;
    }

    // Find the lowest block that straddles rawEnd; cut right before it if reasonable
    let chosenEnd = rawEnd;
    for (const blk of blocks) {
      if (blk.top > cursor + safePageH * 0.45 && blk.top < rawEnd && blk.bottom > rawEnd) {
        chosenEnd = Math.min(chosenEnd, blk.top);
      }
    }

    // Prevent zero-progress loops on extra-tall elements
    if (chosenEnd <= cursor + 40) {
      chosenEnd = rawEnd;
    }

    slices.push({ start: cursor, end: chosenEnd, fitSingle: false });
    cursor = chosenEnd;
  }

  return slices;
}

/**
 * Generates a crisp PDF Blob sized strictly to the selected paper dimensions.
 */
export async function generateInvoicePdf(draft, settings) {
  const jsPdfCtor = globalThis.jspdf?.jsPDF;
  if (typeof jsPdfCtor !== "function") {
    throw new Error("مكتبة jsPDF غير محملة.");
  }

  const { canvas, cssWidth, cssHeight, blocks, dims, bgHex } = await captureInvoiceCanvas(
    draft,
    settings
  );

  const pxToCanvasRatio = canvas.height / cssHeight;
  const filename = buildInvoiceFilename(draft.invoiceNumber, draft.date, "pdf");

  // 80mm thermal receipt: dynamic exact height
  if (dims.dynamicHeight) {
    const receiptHeightMm = Math.max(85, (canvas.height / canvas.width) * dims.widthMm);
    const orientation = receiptHeightMm >= dims.widthMm ? "p" : "l";
    const pdf = new jsPdfCtor({
      orientation,
      unit: "mm",
      format: [dims.widthMm, receiptHeightMm],
      compress: true,
    });
    const imgData = canvas.toDataURL("image/png");
    pdf.addImage(imgData, "PNG", 0, 0, dims.widthMm, receiptHeightMm, undefined, "FAST");
    const blob = pdf.output("blob");
    return {
      blob,
      file: new File([blob], filename, { type: "application/pdf" }),
      filename,
      pageCount: 1,
      dims,
    };
  }

  // Fixed-height pages (A4, A5, custom mm)
  const pageWidthMm = dims.widthMm;
  const pageHeightMm = dims.heightMm;
  const orientation = pageWidthMm > pageHeightMm ? "l" : "p";
  const pageHeightCss = (pageHeightMm / pageWidthMm) * cssWidth;
  const slices = computePageSlices(cssHeight, pageHeightCss, blocks);

  const pdf = new jsPdfCtor({
    orientation,
    unit: "mm",
    format: [pageWidthMm, pageHeightMm],
    compress: true,
  });

  slices.forEach((slice, idx) => {
    if (idx > 0) pdf.addPage([pageWidthMm, pageHeightMm], orientation);

    // Fill page background with matching paper tone so no white gaps appear
    pdf.setFillColor(bgHex);
    pdf.rect(0, 0, pageWidthMm, pageHeightMm, "F");

    if (slice.fitSingle) {
      const naturalHeightMm = (canvas.height / canvas.width) * pageWidthMm;
      const drawWidthMm =
        naturalHeightMm > pageHeightMm
          ? pageWidthMm * (pageHeightMm / naturalHeightMm)
          : pageWidthMm;
      const drawHeightMm =
        naturalHeightMm > pageHeightMm ? pageHeightMm : naturalHeightMm;
      const offsetX = (pageWidthMm - drawWidthMm) / 2;
      const imgData = canvas.toDataURL("image/png");
      pdf.addImage(imgData, "PNG", offsetX, 0, drawWidthMm, drawHeightMm, undefined, "FAST");
      return;
    }

    const srcY = Math.max(0, Math.round(slice.start * pxToCanvasRatio));
    const srcBottom = Math.min(canvas.height, Math.round(slice.end * pxToCanvasRatio));
    const srcH = Math.max(1, srcBottom - srcY);

    const sliceCanvas = document.createElement("canvas");
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = srcH;
    const sCtx = sliceCanvas.getContext("2d");
    sCtx.fillStyle = bgHex;
    sCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
    sCtx.drawImage(canvas, 0, srcY, canvas.width, srcH, 0, 0, canvas.width, srcH);

    const drawHeightMm = (srcH / sliceCanvas.width) * pageWidthMm;
    const sliceDataUrl = sliceCanvas.toDataURL("image/png");
    pdf.addImage(sliceDataUrl, "PNG", 0, 0, pageWidthMm, Math.min(drawHeightMm, pageHeightMm), undefined, "FAST");
  });

  const blob = pdf.output("blob");
  return {
    blob,
    file: new File([blob], filename, { type: "application/pdf" }),
    filename,
    pageCount: slices.length,
    dims,
  };
}

/**
 * Generates a high-DPI PNG or lightweight JPG image Blob/File for WhatsApp & gallery saving.
 */
export async function generateInvoiceImage(draft, settings, format = "png") {
  const isJpeg = format === "jpeg" || format === "jpg";
  const mime = isJpeg ? "image/jpeg" : "image/png";
  const ext = isJpeg ? "jpg" : "png";
  const quality = isJpeg ? 0.88 : undefined;

  const { canvas, dims } = await captureInvoiceCanvas(draft, settings);
  const filename = buildInvoiceFilename(draft.invoiceNumber, draft.date, ext);
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error("تعذر تحويل الفاتورة إلى صورة."));
      },
      mime,
      quality
    );
  });
  return {
    blob,
    file: new File([blob], filename, { type: mime }),
    filename,
    dims,
    format: ext,
  };
}

export async function generateInvoicePng(draft, settings) {
  return generateInvoiceImage(draft, settings, "png");
}

/**
 * Formats a clean Arabic WhatsApp-ready text summary of the invoice.
 */
export function buildWhatsappText(draft, settings) {
  const items = Array.isArray(draft.items) ? draft.items : [];
  const totals = calculateInvoiceTotals(items, draft.discount, settings.showDiscount);
  const customer = String(draft.customerName || "").trim() || "عميل نقدي";
  const lines = [
    `*${settings.shopName} — ${settings.invoiceTitle}*`,
    `رقم الفاتورة: #${draft.invoiceNumber || "1"}`,
    `التاريخ: ${formatDisplayDate(draft.date)}`,
    `العميل: ${customer}`,
    `──────────`,
  ];

  let added = 0;
  items.forEach((item, idx) => {
    const name = String(item.name || "").trim();
    const price = String(item.unitPrice || "").trim();
    if (!name && !price) return;
    added++;
    const qty = formatQuantityDisplay(item.quantity) || "1";
    const lineTotal = formatEgp(totals.lineTotalsPiastres[idx] ?? 0);
    lines.push(`${added}) ${name || "صنف"} — ${qty} × ${price || "0"} = *${lineTotal} ج.م*`);
  });

  if (added === 0) {
    lines.push("لا توجد أصناف مسجلة.");
  }

  lines.push(`──────────`);
  if (settings.showDiscount && totals.discountPiastres > 0) {
    lines.push(`المجموع الفرعي: ${formatEgp(totals.subtotalPiastres)} ج.م`);
    lines.push(`الخصم: −${formatEgp(totals.discountPiastres)} ج.م`);
  }
  lines.push(`*الإجمالي النهائي: ${formatEgp(totals.grandTotalPiastres)} ج.م*`);
  if (settings.showTafqeet) {
    lines.push(tafqeetEgp(totals.grandTotalPiastres));
  }
  if (settings.showNotes && String(draft.notes || "").trim()) {
    lines.push(`ملاحظات: ${draft.notes.trim()}`);
  }
  lines.push(`شكراً لتعاملكم مع «${settings.shopName}» ☕`);
  return lines.join("\n");
}

export async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function" && globalThis.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  if (!ok) throw new Error("Clipboard copy unavailable");
  return true;
}

/**
 * Triggers a standard browser file download cleanly.
 */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Checks if Web Share API Level 2 supports sharing the given File.
 */
export function canNativeShareFile(file, nav = globalThis.navigator) {
  if (!nav || typeof nav.share !== "function") return false;
  if (typeof nav.canShare === "function") {
    try {
      return Boolean(nav.canShare({ files: [file] }));
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Pure testable decision handler for native Android Web Share API Level 2.
 * Handles AbortError (silent), NotAllowedError (fresh-gesture modal), and unsupported fallback (download).
 */
export async function executeShareDecision({
  file,
  title,
  text,
  nav = globalThis.navigator,
  isSecureContext = Boolean(globalThis.isSecureContext),
  downloadFn = downloadBlob,
}) {
  if (!canNativeShareFile(file, nav)) {
    downloadFn(file, file.name);
    return {
      status: "downloaded_fallback",
      reason: isSecureContext ? "unsupported" : "insecure_context",
    };
  }

  try {
    const shareData = { files: [file] };
    if (title) shareData.title = title;
    if (text) shareData.text = text;
    await nav.share(shareData);
    return { status: "shared" };
  } catch (err) {
    const errName = err?.name || "";
    if (errName === "AbortError") {
      // User dismissed share sheet — handle silently with zero error toast or download
      return { status: "aborted" };
    }
    if (errName === "NotAllowedError") {
      // Transient user activation expired during canvas/PDF build — preserve File for 1-tap share
      return {
        status: "needs_gesture",
        file,
        title,
        text,
      };
    }
    // Unexpected Web Share failure: fallback safely to download
    downloadFn(file, file.name);
    return {
      status: "downloaded_fallback",
      reason: "share_error",
      errorMessage: err?.message || String(err),
    };
  }
}

export { MM_TO_PX };
