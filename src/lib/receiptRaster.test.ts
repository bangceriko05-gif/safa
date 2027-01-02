import { describe, expect, it } from "bun:test";
import { encodeReceiptRaster, receiptRasterWidth } from "@/lib/receiptRaster";
import { DEFAULT_PRINTER_CONFIG } from "@/lib/thermalPrinter";

describe("Receipt bitmap transport", () => {
  it("uses actual printable head widths for 52, 58 and 80 mm rolls", () => {
    expect(receiptRasterWidth(52)).toBe(336);
    expect(receiptRasterWidth(58)).toBe(384);
    expect(receiptRasterWidth(80)).toBe(576);
  });

  for (const paper of [52, 58, 80]) {
    it(`preserves pixels at both edges of every stripe on ${paper} mm paper`, () => {
      const width = receiptRasterWidth(paper);
      const height = 49;
      const data = new Uint8ClampedArray(width * height * 4).fill(255);
      for (let y = 0; y < height; y++) {
        for (const x of [0, width - 1]) {
          const offset = (y * width + x) * 4;
          data[offset] = data[offset + 1] = data[offset + 2] = 0;
        }
      }
      const bytes = encodeReceiptRaster({ width, height, data }, {
        ...DEFAULT_PRINTER_CONFIG, paper, autoCut: false,
      });
      let offset = 16; // Init, alignment, size, left margin, print width.
      let totalRows = 0;
      const rows = [];
      while (bytes[offset] === 0x1d && bytes[offset + 1] === 0x76) {
        const rowBytes = bytes[offset + 4]! + bytes[offset + 5]! * 256;
        const stripeRows = bytes[offset + 6]! + bytes[offset + 7]! * 256;
        expect(rowBytes).toBe(width / 8);
        for (let y = 0; y < stripeRows; y++) {
          expect(bytes[offset + 8 + y * rowBytes]).toBe(0x80);
          expect(bytes[offset + 8 + (y + 1) * rowBytes - 1]).toBe(0x01);
        }
        rows.push(stripeRows);
        totalRows += stripeRows;
        offset += 8 + rowBytes * stripeRows;
      }
      expect(rows).toEqual([24, 24, 1]);
      expect(totalRows).toBe(height);
    });
  }
});