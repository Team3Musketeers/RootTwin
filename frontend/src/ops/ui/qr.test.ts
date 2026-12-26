import { describe, expect, it } from "vitest";
import { parity, qr } from "./qr";

describe("QR code", () => {
  it("computes the check words of the example in the standard", () => {          // ISO/IEC 18004, annex I: version 1-M, digits 01234567
    expect(parity([0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11], 10)).toEqual([0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
  });
  it("grows with the text and always has its three corners", () => {
    for (const [len, size] of [[10, 21], [40, 29], [84, 37], [150, 49], [213, 57]]) {
      const m = qr("x".repeat(len));
      expect(m.length).toBe(size);
      for (const [r, c] of [[0, 0], [0, size - 7], [size - 7, 0]]) { expect(m[r].slice(c, c + 7).every(Boolean)).toBe(true); expect(m[r + 1].slice(c + 1, c + 6).some(Boolean)).toBe(false); expect(m[r + 3][c + 3]).toBe(true); }
    }
    expect(() => qr("x".repeat(214))).toThrow();
  });
});
