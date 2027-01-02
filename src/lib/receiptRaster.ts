import html2canvas from "html2canvas";
import { EscPosBuilder } from "@/lib/escpos";
import type { PrinterConfig } from "@/lib/thermalPrinter";

/** Printable head width, not the width of the paper roll (203 dpi). */
export function receiptRasterWidth(paper: number): number {
  if (paper <= 52) return 336;
  if (paper <= 58) return 384;
  if (paper <= 76) return 504;
  return 576;
}

/** Raster stripes avoid printer font/column defaults and bounded printer buffers. */
export function encodeReceiptRaster(
  pixels: { width: number; height: number; data: Uint8ClampedArray },
  config: PrinterConfig,
): Uint8Array {
  const { width, height, data } = pixels;
  if (width !== receiptRasterWidth(config.paper) || data.length !== width * height * 4) {
    throw new Error("Ukuran gambar nota tidak sesuai dengan kertas printer.");
  }
  const b = new EscPosBuilder();
  b.align("left").size(1, 1);
  // Clear inherited margins before sending a full-width bitmap.
  b.raw([0x1d, 0x4c, 0, 0]);
  b.raw([0x1d, 0x57, width & 0xff, (width >> 8) & 0xff]);
  const bytesPerRow = Math.ceil(width / 8);
  for (let top = 0; top < height; top += 24) {
    const rows = Math.min(24, height - top);
    const stripe = new Array<number>(bytesPerRow * rows).fill(0);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < width; x++) {
        const offset = ((top + y) * width + x) * 4;
        const alpha = data[offset + 3]! / 255;
        const luminance = (0.299 * data[offset]! + 0.587 * data[offset + 1]! + 0.114 * data[offset + 2]!) * alpha + 255 * (1 - alpha);
        // Preserve pale dashed rules and colored status text, without gray backgrounds.
        if (luminance < 210) stripe[y * bytesPerRow + (x >> 3)]! |= 0x80 >> (x & 7);
      }
    }
    b.raw([0x1d, 0x76, 0x30, 0, bytesPerRow & 0xff, bytesPerRow >> 8, rows, 0, ...stripe]);
  }
  if (config.openDrawer) b.openDrawer();
  if (config.autoCut) b.cut();
  else b.feed(3);
  return b.build();
}

/** Capture the actual preview, including logo, rules and right-aligned values. */
export async function renderReceiptRaster(element: HTMLElement, config: PrinterConfig): Promise<Uint8Array> {
  await element.ownerDocument.fonts.ready;
  await Promise.all(Array.from(element.querySelectorAll("img")).map(async (image) => {
    try { await image.decode(); } catch { /* The preview also tolerates a missing logo. */ }
  }));
  const sourceWidth = element.getBoundingClientRect().width;
  if (sourceWidth <= 0) throw new Error("Preview nota belum siap dicetak.");
  const width = receiptRasterWidth(config.paper);
  const canvas = await html2canvas(element, {
    scale: width / sourceWidth,
    backgroundColor: "#ffffff",
    useCORS: true,
    logging: false,
    onclone: (_document, clone) => {
      clone.style.boxShadow = "none";
      clone.style.maxWidth = "none";
      clone.style.width = `${sourceWidth}px`;
      clone.style.margin = "0";
    },
  });
  // Canvas dimensions are rounded by html2canvas; normalize to the exact head width.
  const normalized = element.ownerDocument.createElement("canvas");
  normalized.width = width;
  normalized.height = canvas.height;
  const ctx = normalized.getContext("2d");
  if (!ctx) throw new Error("Gambar nota tidak dapat disiapkan.");
  ctx.drawImage(canvas, 0, 0, width, canvas.height);
  return encodeReceiptRaster(ctx.getImageData(0, 0, width, canvas.height), config);
}

/** Load the same authenticated receipt off-screen, never a new browser tab. */
export async function renderReceiptUrlRaster(url: string, config: PrinterConfig): Promise<Uint8Array> {
  const frame = document.createElement("iframe");
  frame.title = "Nota cetak";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:900px;height:1600px;border:0;pointer-events:none";
  const receiptUrl = new URL(url, window.location.origin);
  if (receiptUrl.origin !== window.location.origin) throw new Error("Alamat nota tidak valid.");
  receiptUrl.searchParams.set("render", "1");
  frame.src = receiptUrl.href;
  document.body.append(frame);
  try {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const element = frame.contentDocument?.querySelector<HTMLElement>("[data-receipt]");
      if (element) return await renderReceiptRaster(element, config);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("Preview nota belum dapat dimuat. Silakan coba kembali.");
  } finally {
    frame.remove();
  }
}