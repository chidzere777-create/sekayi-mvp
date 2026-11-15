import { lookup } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";
import { request as httpsRequest } from "node:https";

const MAX_HTML_BYTES = 1_000_000;
const REQUEST_TIMEOUT_MS = 7_000;
const MAX_PRODUCTS = 10;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export type ImportedProductCandidate = {
  name: string;
  description: string;
  price: number | null;
  currency: string | null;
  category: string | null;
  imageUrls: string[];
  sourceUrl: string;
  sourceId: string | null;
};

export class CatalogueImportError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "CatalogueImportError";
  }
}

const decodeEntities = (value: string): string =>
  value
    .replace(/&#x([0-9a-f]+);?/gi, (_match, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_match, decimal: string) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");

const cleanText = (value: unknown, limit: number): string =>
  typeof value === "string"
    ? decodeEntities(value.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, limit)
    : "";

const metaContent = (html: string, key: string): string => {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const attrs = new Map<string, string>();
    for (const match of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      attrs.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? "");
    }
    if ([attrs.get("property"), attrs.get("name"), attrs.get("itemprop")].some((value) => value?.toLowerCase() === key.toLowerCase())) {
      return cleanText(attrs.get("content"), 4_000);
    }
  }
  return "";
};

const pageTitle = (html: string): string => {
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] ?? "";
  return cleanText(title, 160);
};

const productType = (value: unknown): boolean => {
  if (typeof value === "string") return value === "Product" || value.endsWith("/Product");
  return Array.isArray(value) && value.some(productType);
};

const collectProducts = (value: unknown, found: Record<string, any>[], depth = 0): void => {
  if (depth > 12 || found.length >= MAX_PRODUCTS || value == null) return;
  if (Array.isArray(value)) {
    for (const item of value) collectProducts(item, found, depth + 1);
    return;
  }
  if (typeof value !== "object") return;
  const item = value as Record<string, any>;
  if (productType(item["@type"])) found.push(item);
  for (const [key, child] of Object.entries(item)) {
    if (key !== "@context" && child && typeof child === "object") collectProducts(child, found, depth + 1);
  }
};

const offersFor = (value: unknown): Record<string, any> => {
  const offers = Array.isArray(value) ? value[0] : value;
  return offers && typeof offers === "object" ? offers as Record<string, any> : {};
};

const numericPrice = (value: unknown): number | null => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const match = String(value).replace(/,/g, "").match(/\d+(?:\.\d{1,4})?/);
  if (!match) return null;
  const price = Number(match[0]);
  return Number.isFinite(price) && price >= 0 && price <= 1_000_000_000 ? price : null;
};

const normalizeCurrency = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : null;
};

const imageCandidates = (value: unknown): string[] => {
  const values = Array.isArray(value) ? value : [value];
  return values.slice(0, 3).flatMap((image) => {
    const candidate = typeof image === "string"
      ? image
      : image && typeof image === "object" && typeof (image as any).url === "string"
        ? (image as any).url
        : "";
    return candidate ? [candidate] : [];
  });
};

const absolutizeImage = (raw: string, base: string): string | null => {
  try {
    const url = new URL(raw, base);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (isIP(url.hostname.replace(/^\[|\]$/g, ""))) return null;
    if (!url.hostname.includes(".") || /\.(?:localhost|local|internal|test)$/i.test(url.hostname)) return null;
    url.hash = "";
    return url.toString().slice(0, 2048);
  } catch {
    return null;
  }
};

export const parseCatalogueHtml = (html: string, sourceUrl: string): ImportedProductCandidate[] => {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  const structured: Record<string, any>[] = [];
  for (const [, attrs, content] of scripts) {
    if (!/\btype\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json)/i.test(attrs)) continue;
    try {
      collectProducts(JSON.parse(content), structured);
    } catch {
      // Invalid structured metadata is ignored; Open Graph fallback may still work.
    }
    if (structured.length >= MAX_PRODUCTS) break;
  }

  const candidates = structured.slice(0, MAX_PRODUCTS).map((product): ImportedProductCandidate => {
    const offer = offersFor(product.offers);
    const images = imageCandidates(product.image)
      .map((image) => absolutizeImage(image, sourceUrl))
      .filter((image): image is string => image !== null);
    return {
      name: cleanText(product.name, 160),
      description: cleanText(product.description, 2_000),
      price: numericPrice(offer.price ?? offer.lowPrice),
      currency: normalizeCurrency(offer.priceCurrency),
      category: cleanText(product.category, 120) || null,
      imageUrls: [...new Set(images)].slice(0, 3),
      sourceUrl,
      sourceId: cleanText(product.sku ?? product.productID ?? product.mpn, 160) || null,
    };
  }).filter((product) => product.name);

  if (candidates.length) return candidates;

  const name = metaContent(html, "og:title") || metaContent(html, "twitter:title") || pageTitle(html);
  if (!name) return [];
  const image = metaContent(html, "og:image") || metaContent(html, "twitter:image");
  const absoluteImage = image ? absolutizeImage(image, sourceUrl) : null;
  const rawPrice = metaContent(html, "product:price:amount") || metaContent(html, "og:price:amount");
  const currency = normalizeCurrency(metaContent(html, "product:price:currency") || metaContent(html, "og:price:currency"));
  return [{
    name,
    description: metaContent(html, "og:description") || metaContent(html, "description"),
    price: numericPrice(rawPrice),
    currency,
    category: null,
    imageUrls: absoluteImage ? [absoluteImage] : [],
    sourceUrl,
    sourceId: null,
  }];
};

export const isPublicAddress = (address: string): boolean => {
  const family = isIP(address);
  if (family === 4) {
    const octets = address.split(".").map(Number);
    const [a, b] = octets;
    if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168)) ||
      (a === 192 && b === 88 && octets[2] === 99) ||
      (a === 198 && (b === 18 || b === 19 || b === 51 && octets[2] === 100)) ||
      (a === 203 && b === 0 && octets[2] === 113) ||
      a >= 240
    );
  }
  if (family !== 6) return false;
  const lower = address.toLowerCase();
  if (lower.startsWith("::") || lower.startsWith("fc") || lower.startsWith("fd") ||
      lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") ||
      lower.startsWith("feb") || lower.startsWith("ff") || lower.startsWith("2002:") ||
      lower.startsWith("2001:db8:") || lower.startsWith("2001:0:")) return false;
  const firstHextet = Number.parseInt(lower.split(":")[0] || "0", 16);
  return (firstHextet & 0xe000) === 0x2000;
};

export const resolvePublicHost = async (hostname: string) => {
  if (!hostname || hostname.length > 253 || hostname.endsWith(".") ||
      !hostname.includes(".") || /\.(?:localhost|local|internal|test)$/i.test(hostname) ||
      isIP(hostname.replace(/^\[|\]$/g, ""))) {
    throw new CatalogueImportError("Use a public HTTPS catalogue link.", 400);
  }
  let addresses;
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new CatalogueImportError("That catalogue domain could not be reached.", 422);
  }
  if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new CatalogueImportError("That catalogue link resolves to a restricted network address.", 400);
  }
  return addresses[0];
};

export const validateCatalogueUrl = (raw: string): URL => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CatalogueImportError("Enter a valid catalogue URL.", 400);
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    throw new CatalogueImportError("Only public HTTPS links on the standard port are supported.", 400);
  }
  if (!url.hostname.includes(".") || isIP(url.hostname.replace(/^\[|\]$/g, "")) ||
      /\.(?:localhost|local|internal|test)$/i.test(url.hostname)) {
    throw new CatalogueImportError("Use a public HTTPS catalogue link.", 400);
  }
  url.hash = "";
  return url;
};

const downloadHtml = async (url: URL, address: string, family: number): Promise<string> => {
  const pinnedLookup: LookupFunction = (_hostname, options, callback) => {
    const cb = callback as unknown as (...args: any[]) => void;
    if (options?.all) cb(null, [{ address, family }]);
    else cb(null, address, family);
  };
  return new Promise((resolve, reject) => {
    const request = httpsRequest(url, {
      method: "GET",
      agent: false,
      lookup: pinnedLookup,
      servername: url.hostname,
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9",
        "User-Agent": "SekayiQuickImport/1.0 (+https://sekayi.co.zw)",
      },
    }, (response) => {
      request.on("close", () => clearTimeout(totalTimeout));
      if (response.statusCode !== 200) {
        response.resume();
        reject(new CatalogueImportError(
          response.statusCode && response.statusCode >= 300 && response.statusCode < 400
            ? "Catalogue redirects are not followed for security."
            : "The catalogue page could not be read.",
          422,
        ));
        return;
      }
      const contentType = String(response.headers["content-type"] ?? "").toLowerCase();
      if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
        response.resume();
        reject(new CatalogueImportError("The link did not return an HTML product page.", 422));
        return;
      }
      const advertisedLength = Number(response.headers["content-length"] ?? 0);
      if (advertisedLength > MAX_HTML_BYTES) {
        response.destroy();
        reject(new CatalogueImportError("The catalogue page is too large to import.", 422));
        return;
      }
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      response.on("data", (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_HTML_BYTES) {
          response.destroy(new Error("Catalogue response exceeded the size limit."));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      response.on("error", () => reject(new CatalogueImportError("The catalogue page could not be read.", 422)));
    });
    const totalTimeout = setTimeout(() => request.destroy(new Error("Catalogue request timed out.")), REQUEST_TIMEOUT_MS);
    totalTimeout.unref();
    request.setTimeout(REQUEST_TIMEOUT_MS, () => request.destroy(new Error("Catalogue request timed out.")));
    request.on("error", () => reject(new CatalogueImportError("The catalogue page could not be reached safely.", 422)));
    request.end();
  });
};

export const previewCatalogueImage = async (raw: string): Promise<{ contentType: string; bytes: Buffer }> => {
  const url = validateCatalogueUrl(raw);
  const { address, family } = await resolvePublicHost(url.hostname);
  const pinnedLookup: LookupFunction = (_hostname, options, callback) => {
    const cb = callback as unknown as (...args: any[]) => void;
    if (options?.all) cb(null, [{ address, family }]);
    else cb(null, address, family);
  };
  return new Promise((resolve, reject) => {
    const request = httpsRequest(url, {
      method: "GET",
      agent: false,
      lookup: pinnedLookup,
      servername: url.hostname,
      headers: {
        Accept: "image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp",
        "User-Agent": "SekayiQuickImport/1.0 (+https://sekayi.co.zw)",
      },
    }, (response) => {
      request.on("close", () => clearTimeout(totalTimeout));
      if (response.statusCode !== 200) {
        response.resume();
        reject(new CatalogueImportError("The catalogue image could not be read safely.", 422));
        return;
      }
      const contentType = String(response.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
      if (!["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/bmp"].includes(contentType)) {
        response.resume();
        reject(new CatalogueImportError("The catalogue link did not return a supported image.", 422));
        return;
      }
      const advertisedLength = Number(response.headers["content-length"] ?? 0);
      if (advertisedLength > MAX_IMAGE_BYTES) {
        response.destroy();
        reject(new CatalogueImportError("The catalogue image exceeds the 2 MB limit.", 422));
        return;
      }
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      response.on("data", (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_IMAGE_BYTES) {
          response.destroy(new Error("Catalogue image exceeded the size limit."));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => resolve({ contentType, bytes: Buffer.concat(chunks) }));
      response.on("error", () => reject(new CatalogueImportError("The catalogue image could not be read.", 422)));
    });
    const totalTimeout = setTimeout(() => request.destroy(new Error("Catalogue image request timed out.")), REQUEST_TIMEOUT_MS);
    totalTimeout.unref();
    request.setTimeout(REQUEST_TIMEOUT_MS, () => request.destroy(new Error("Catalogue image request timed out.")));
    request.on("error", () => reject(new CatalogueImportError("The catalogue image could not be reached safely.", 422)));
    request.end();
  });
};

export const previewCatalogueUrl = async (raw: string): Promise<ImportedProductCandidate[]> => {
  const url = validateCatalogueUrl(raw);
  const { address, family } = await resolvePublicHost(url.hostname);
  const html = await downloadHtml(url, address, family);
  const candidates = parseCatalogueHtml(html, url.toString()).slice(0, MAX_PRODUCTS);
  for (const product of candidates) {
    const safeImages: string[] = [];
    for (const image of product.imageUrls) {
      try {
        const imageUrl = validateCatalogueUrl(image);
        await resolvePublicHost(imageUrl.hostname);
        safeImages.push(imageUrl.toString());
      } catch {
        // Do not return images that might point to a private or otherwise unsafe destination.
      }
    }
    product.imageUrls = safeImages;
  }
  return candidates;
};
