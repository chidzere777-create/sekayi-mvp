import { describe, expect, it } from "vitest";
import {
  isPublicAddress,
  parseCatalogueHtml,
  validateCatalogueUrl,
} from "../src/lib/catalogueImport";

describe("public catalogue URL safety", () => {
  it.each([
    "http://shop.example.com/item",
    "https://user:secret@shop.example.com/item",
    "https://shop.example.com:8443/item",
    "https://localhost/item",
  ])("rejects unsupported or unsafe URL %s", (value) => {
    expect(() => validateCatalogueUrl(value)).toThrow();
  });

  it.each([
    ["127.0.0.1", false],
    ["10.0.0.8", false],
    ["172.20.0.4", false],
    ["192.168.1.1", false],
    ["169.254.169.254", false],
    ["100.64.0.1", false],
    ["8.8.8.8", true],
    ["1.1.1.1", true],
    ["::1", false],
    ["fc00::1", false],
    ["fe80::1", false],
    ["2606:4700:4700::1111", true],
  ])("classifies network address %s", (address, expected) => {
    expect(isPublicAddress(address)).toBe(expected);
  });

  it("extracts product details, retailer identifier, price, currency, category and images from JSON-LD", () => {
    const html = `<html><head><script type="application/ld+json">
      {"@context":"https://schema.org","@type":"Product","name":"Garden Spade",
      "description":"Steel hand tool","sku":"SPADE-88","category":"Garden & Outdoor",
      "image":["https://cdn.example.com/spade.jpg"],
      "offers":{"@type":"Offer","price":"12.50","priceCurrency":"USD"}}
    </script></head></html>`;
    expect(parseCatalogueHtml(html, "https://shop.example.com/products/spade")).toEqual([{
      name: "Garden Spade",
      description: "Steel hand tool",
      price: 12.5,
      currency: "USD",
      category: "Garden & Outdoor",
      imageUrls: ["https://cdn.example.com/spade.jpg"],
      sourceUrl: "https://shop.example.com/products/spade",
      sourceId: "SPADE-88",
    }]);
  });

  it("falls back to Open Graph metadata and tolerates missing price", () => {
    const html = `<html><head>
      <meta property="og:title" content="Blue Notebook">
      <meta property="og:description" content="A ruled notebook">
      <meta property="og:image" content="/assets/notebook.jpg">
    </head></html>`;
    expect(parseCatalogueHtml(html, "https://shop.example.com/notebook")).toEqual([{
      name: "Blue Notebook",
      description: "A ruled notebook",
      price: null,
      currency: null,
      category: null,
      imageUrls: ["https://shop.example.com/assets/notebook.jpg"],
      sourceUrl: "https://shop.example.com/notebook",
      sourceId: null,
    }]);
  });

  it("ignores private image URLs embedded in catalogue metadata", () => {
    const html = `<meta property="og:title" content="Private image test">
      <meta property="og:image" content="https://127.0.0.1/admin.png">`;
    expect(parseCatalogueHtml(html, "https://shop.example.com/item")[0].imageUrls).toEqual([]);
  });
});
