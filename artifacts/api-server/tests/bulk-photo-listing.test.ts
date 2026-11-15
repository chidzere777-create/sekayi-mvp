import { describe, expect, it } from "vitest";
import {
  BulkPhotoValidationError,
  validateBulkPhotoDataUrl,
} from "../src/lib/bulkPhotoListing";

const dataUrl = (type: string, bytes: Buffer) =>
  `data:${type};base64,${bytes.toString("base64")}`;

describe("bulk photo validation", () => {
  it("accepts a supported PNG under the existing 2 MB limit", () => {
    const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(validateBulkPhotoDataUrl(dataUrl("image/png", pngSignature))).toEqual(pngSignature);
  });

  it("rejects unsupported formats", () => {
    expect(() => validateBulkPhotoDataUrl(dataUrl("image/svg+xml", Buffer.from("<svg/>"))))
      .toThrow(BulkPhotoValidationError);
  });

  it("rejects content that does not match the declared format", () => {
    expect(() => validateBulkPhotoDataUrl(dataUrl("image/png", Buffer.from("not a png"))))
      .toThrow(/do not match/);
  });

  it("rejects payloads larger than 2 MB", () => {
    const bytes = Buffer.alloc(2 * 1024 * 1024 + 1);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(() => validateBulkPhotoDataUrl(dataUrl("image/png", bytes)))
      .toThrow(/no larger than 2 MB/);
  });
});
