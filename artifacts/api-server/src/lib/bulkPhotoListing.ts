const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const SUPPORTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
]);

export class BulkPhotoValidationError extends Error {}

const matchesImageSignature = (contentType: string, bytes: Buffer): boolean => {
  if (contentType === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === "image/gif") return bytes.subarray(0, 6).toString("ascii").match(/^GIF8[79]a$/) !== null;
  if (contentType === "image/bmp") return bytes.length >= 2 && bytes.subarray(0, 2).toString("ascii") === "BM";
  if (contentType === "image/webp") return bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  if (contentType === "image/avif") {
    return bytes.length >= 12 && bytes.subarray(4, 8).toString("ascii") === "ftyp" &&
      ["avif", "avis"].includes(bytes.subarray(8, 12).toString("ascii"));
  }
  return false;
};

export const validateBulkPhotoDataUrl = (value: string): Buffer => {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
  if (!match) throw new BulkPhotoValidationError("Each product photo must be a supported base64 image.");
  const contentType = match[1].toLowerCase();
  if (!SUPPORTED_IMAGE_TYPES.has(contentType)) {
    throw new BulkPhotoValidationError("The product photo format is not supported.");
  }
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES || bytes.toString("base64") !== match[2]) {
    throw new BulkPhotoValidationError("Each product photo must be no larger than 2 MB.");
  }
  if (!matchesImageSignature(contentType, bytes)) {
    throw new BulkPhotoValidationError("The product photo contents do not match their image format.");
  }
  return bytes;
};
