import { formatIDR } from "@/lib/escpos";
import { renderReceiptRaster } from "@/lib/receiptRaster";
import type { DraftInvoiceEscPosInput } from "@/lib/receiptEscPos";
import type { PrinterConfig } from "@/lib/thermalPrinter";

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c] || c));

/** One layout shared by draft preview and thermal output. */
export function draftInvoicePreviewHtml(data: DraftInvoiceEscPosInput): string {
  const row = (label: string, amount: number) => `<tr><td style="padding:2px 0">${escape(label)}</td><td style="text-align:right;white-space:nowrap;padding:2px 0">${amount < 0 ? "-" : ""}Rp ${formatIDR(Math.abs(amount))}</td></tr>`;
  const divider = '<div style="border-top:1px dashed #999;margin:8px 0"></div>';
  return `<div data-receipt style="font-family:monospace;font-weight:700;width:300px;padding:16px;box-sizing:border-box;background:#fff;color:#000">
    <div style="text-align:center;margin-bottom:8px"><strong>${escape(data.storeName)}</strong><br><small>${escape(data.dateLabel)}</small></div>
    ${divider}<p style="text-align:center;font-weight:bold;margin:4px 0">INVOICE</p>
    ${data.customerName ? `<p style="font-size:11px;margin:4px 0">Pelanggan: ${escape(data.customerName)}</p>` : ""}
    ${divider}<table style="width:100%;border-collapse:collapse">${data.products.map((p) => row(`${p.name} x${p.quantity}`, p.subtotal)).join("")}${data.discount ? row(data.discount.label, -data.discount.amount) : ""}</table>
    ${divider}<table style="width:100%;font-weight:bold;font-size:14px">${row("TOTAL", data.total)}</table>
    ${divider}<p style="text-align:center;font-size:9px;color:#000;margin-top:12px">Powered by ANKA PMS</p></div>`;
}

export async function renderDraftInvoiceRaster(data: DraftInvoiceEscPosInput, config: PrinterConfig): Promise<Uint8Array> {
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0";
  host.innerHTML = draftInvoicePreviewHtml(data);
  document.body.append(host);
  try {
    const receipt = host.querySelector<HTMLElement>("[data-receipt]");
    if (!receipt) throw new Error("Preview invoice belum siap.");
    return await renderReceiptRaster(receipt, config);
  } finally { host.remove(); }
}