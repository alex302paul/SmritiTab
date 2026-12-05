#!/usr/bin/env node
/**
 * SmritiTab Wallpaper Migration Script (Node.js 20+, zero dependencies)
 * Generated for: alex302paul/SmritiTab@4f506e1
 * Mode: Safe Drop-In (assets/rapidfile-wallpapers.js)
 *
 * Replaces legacy cdn.rapidfile.cc wallpapers with entries from docs/wallplist.txt.
 * Usage: node scripts/migrate-wallpapers.mjs
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = fs.existsSync(path.join(process.cwd(), "manifest.json"))
  ? process.cwd()
  : path.resolve(scriptDir, "..");

const OPTIONS = {
  cleanRename: false,
  retainLegacyUnsplash: true,
  unsplashFirstFallback: false,
  fixPathTypos: true,
  deduplicate: true,
  patchOgBundle: true,
  updateTests: true,
  idPrefix: "wallp-",
  titleStyle: "sequential",
  targetBasename: "rapidfile-wallpapers.js",
  globalVar: "__SMRITI_RAPIDFILE_WALLPAPERS__",
};

function formatCredit(host) {
  const lower = host.toLowerCase();
  if (lower === "erowall.com") return "Erowall";
  if (lower === "zoomgirls.net") return "Zoomgirls";
  return lower.replace(/^www\./, "");
}

function formatTitle(url, index, hostCount) {
  const parsed = new URL(url);
  if (OPTIONS.titleStyle === "domain-index") {
    return `${formatCredit(parsed.hostname)} #${hostCount}`;
  }
  if (OPTIONS.titleStyle === "slug") {
    const file = parsed.pathname.split("/").pop() || "";
    const base = file.replace(/\.[a-z0-9]+$/i, "").replace(/-\d{3,4}x\d{3,4}$/i, "");
    if (/^\d+$/.test(base)) return `Wallpaper #${base}`;
    const words = base.split(/[-_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1));
    return words.length ? words.join(" ") : `Wallpaper ${index + 1}`;
  }
  return `Wallpaper ${index + 1}`;
}

// 1. Read, validate, and optionally auto-fix docs/wallplist.txt
const listPath = path.join(root, "docs", "wallplist.txt");
if (!fs.existsSync(listPath)) {
  throw new Error(`Missing docs/wallplist.txt at ${listPath}`);
}

let rawList = fs.readFileSync(listPath, "utf8");
let typoFixedCount = 0;
if (OPTIONS.fixPathTypos && rawList.includes("://zoomgirls.net/wallapers/")) {
  typoFixedCount = rawList.split("://zoomgirls.net/wallapers/").length - 1;
  rawList = rawList.replaceAll("://zoomgirls.net/wallapers/", "://zoomgirls.net/wallpapers/");
  fs.writeFileSync(listPath, rawList, "utf8");
  console.log(`Fixed ${typoFixedCount} /wallapers/ typo(s) in docs/wallplist.txt.`);
}

const seen = new Set();
const urls = [];
for (const line of rawList.split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed) continue;
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Unsupported protocol in docs/wallplist.txt: ${trimmed}`);
  }
  if (OPTIONS.deduplicate && seen.has(trimmed)) continue;
  seen.add(trimmed);
  urls.push(trimmed);
}

if (urls.length === 0) {
  throw new Error("docs/wallplist.txt contains zero valid HTTP(S) wallpaper URLs.");
}

// 2. Extract retained legacy Unsplash IDs (idempotent across re-runs)
const oldCatalogPath = path.join(root, "assets", "rapidfile-wallpapers.js");
const targetCatalogPath = path.join(root, "assets", OPTIONS.targetBasename);
const existingCatalogPath = fs.existsSync(oldCatalogPath)
  ? oldCatalogPath
  : fs.existsSync(targetCatalogPath)
    ? targetCatalogPath
    : null;

let legacyUnsplash = [];
if (OPTIONS.retainLegacyUnsplash && existingCatalogPath) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(existingCatalogPath, "utf8"), ctx);
  const existingArr =
    ctx.window.__SMRITI_RAPIDFILE_WALLPAPERS__ || ctx.window.__SMRITI_WALLPAPERS__ || [];
  legacyUnsplash = existingArr.filter(
    (item) => typeof item?.id === "string" && item.id.startsWith("ext-unsplash-")
  );
}

// 3. Build schema-compatible wallpaper catalog
const perHostCounter = new Map();
const entries = urls.map((url, idx) => {
  const host = new URL(url).hostname.toLowerCase();
  const nextCount = (perHostCounter.get(host) || 0) + 1;
  perHostCounter.set(host, nextCount);
  return {
    id: `${OPTIONS.idPrefix}${idx + 1}`,
    title: formatTitle(url, idx, nextCount),
    src: url,
    source: "external",
    credit: formatCredit(host),
  };
});

let fullCatalog = entries;
if (OPTIONS.retainLegacyUnsplash && legacyUnsplash.length > 0) {
  fullCatalog = OPTIONS.unsplashFirstFallback
    ? [legacyUnsplash[0], ...entries, ...legacyUnsplash.slice(1)]
    : [...entries, ...legacyUnsplash];
}

const header = OPTIONS.retainLegacyUnsplash
  ? "/* Wallpaper catalog generated from docs/wallplist.txt + legacy Unsplash IDs retained for saved preference compatibility. */"
  : "/* Wallpaper catalog generated from docs/wallplist.txt. */";

fs.writeFileSync(
  targetCatalogPath,
  `${header}\nwindow.${OPTIONS.globalVar} = ${JSON.stringify(fullCatalog)};\n`,
  "utf8"
);
console.log(`Wrote assets/${OPTIONS.targetBasename} (${entries.length} wallplist + ${OPTIONS.retainLegacyUnsplash ? legacyUnsplash.length : 0} legacy = ${fullCatalog.length} items).`);

// 4. If Clean Rename mode, update index.html, index-Dovv645t.js, and verify-extension.mjs
if (OPTIONS.cleanRename) {
  if (fs.existsSync(oldCatalogPath) && oldCatalogPath !== targetCatalogPath) {
    fs.unlinkSync(oldCatalogPath);
  }
  const indexPath = path.join(root, "index.html");
  fs.writeFileSync(
    indexPath,
    fs.readFileSync(indexPath, "utf8").replaceAll(
      "./assets/rapidfile-wallpapers.js",
      `./assets/${OPTIONS.targetBasename}`
    ),
    "utf8"
  );
  const rawBundlePath = path.join(root, "assets", "index-Dovv645t.js");
  fs.writeFileSync(
    rawBundlePath,
    fs.readFileSync(rawBundlePath, "utf8").replaceAll(
      "__SMRITI_RAPIDFILE_WALLPAPERS__",
      OPTIONS.globalVar
    ),
    "utf8"
  );
  const verifyPath = path.join(root, "scripts", "verify-extension.mjs");
  fs.writeFileSync(
    verifyPath,
    fs.readFileSync(verifyPath, "utf8")
      .replaceAll("assets/rapidfile-wallpapers.js", `assets/${OPTIONS.targetBasename}`)
      .replace("the Rapidfile wallpaper catalog.", "the wallpaper catalog."),
    "utf8"
  );
  console.log("Renamed catalog references in index.html, assets/index-Dovv645t.js, and scripts/verify-extension.mjs.");
}

// 5. Patch legacy OG assets/dashboard.bundle.js dy=[...] array
if (OPTIONS.patchOgBundle) {
  const ogPath = path.join(root, "assets", "dashboard.bundle.js");
  const ogSrc = fs.readFileSync(ogPath, "utf8");
  const dyRegex = /dy=\[\{"id":"(?:rapidfile|wallp)-1"[\s\S]*?\}\],fy=\[\{id:"ext-unsplash-01"/;
  if (!dyRegex.test(ogSrc)) {
    throw new Error("Could not locate wallpaper dy=[...] array in assets/dashboard.bundle.js");
  }
  const patchedOg = ogSrc.replace(
    dyRegex,
    `dy=${JSON.stringify(entries)},fy=[{id:"ext-unsplash-01"`
  );
  fs.writeFileSync(ogPath, patchedOg, "utf8");
  console.log(`Patched assets/dashboard.bundle.js dy=[...] (${entries.length} entries, 0 Rapidfile URLs remaining).`);
}

// 6. Update tests/extension.test.mjs assertions
if (OPTIONS.updateTests) {
  const testPath = path.join(root, "tests", "extension.test.mjs");
  let testSrc = fs.readFileSync(testPath, "utf8");

  const ogTestOld = `  it("includes the complete Rapidfile wallpaper catalog and keeps last-wallpaper tracking", () => {
    const bundle = fs.readFileSync(path.join(projectRoot, "assets", "dashboard.bundle.js"), "utf8");
    const urls = bundle.match(/https:\\/\\/cdn\\.rapidfile\\.cc\\/[A-Za-z0-9]+\\/\\(\\d+\\)\\.jpg/g) || [];
    assert.equal(urls.length, 1217, "Expected all 1,217 Rapidfile wallpapers to be embedded");
    assert.equal(new Set(urls).size, 1217, "Rapidfile wallpaper URLs must be unique");`;

  const ogTestNew = `  it("includes the complete wallplist.txt wallpaper catalog and removes Rapidfile links", () => {
    const bundle = fs.readFileSync(path.join(projectRoot, "assets", "dashboard.bundle.js"), "utf8");
    const expected = fs.readFileSync(path.join(projectRoot, "docs", "wallplist.txt"), "utf8").split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean);
    assert.equal(bundle.includes("cdn.rapidfile.cc"), false, "Legacy Rapidfile CDN URLs must be removed from dashboard.bundle.js");
    assert.equal(new Set(expected).size, expected.length, "docs/wallplist.txt URLs must be unique");
    for (const url of expected) assert.ok(bundle.includes(url), \`Missing wallpaper URL in OG bundle: \${url}\`);`;

  if (OPTIONS.patchOgBundle && testSrc.includes(ogTestOld)) {
    testSrc = testSrc.replace(ogTestOld, ogTestNew);
  }

  const rawHeaderOld = `  it("loads the user's Quick Links categories and Rapidfile wallpaper catalog", () => {
    const seed = fs.readFileSync(path.join(projectRoot, "assets", "quick-links-seed.js"), "utf8");
    const wallpapers = fs.readFileSync(path.join(projectRoot, "assets", "rapidfile-wallpapers.js"), "utf8");
    const bundle = fs.readFileSync(path.join(projectRoot, "assets", "index-Dovv645t.js"), "utf8");
    const html = fs.readFileSync(path.join(projectRoot, "index.html"), "utf8");
    assert.ok(html.indexOf("rapidfile-wallpapers.js") < html.indexOf("index-Dovv645t.js"), "Wallpaper catalog must load before the app bundle");`;

  const rawHeaderNew = `  it("loads the user's Quick Links categories and wallplist.txt wallpaper catalog", () => {
    const seed = fs.readFileSync(path.join(projectRoot, "assets", "quick-links-seed.js"), "utf8");
    const wallpapers = fs.readFileSync(path.join(projectRoot, "assets", "${OPTIONS.targetBasename}"), "utf8");
    const bundle = fs.readFileSync(path.join(projectRoot, "assets", "index-Dovv645t.js"), "utf8");
    const html = fs.readFileSync(path.join(projectRoot, "index.html"), "utf8");
    assert.ok(html.indexOf("${OPTIONS.targetBasename}") < html.indexOf("index-Dovv645t.js"), "Wallpaper catalog must load before the app bundle");`;

  if (testSrc.includes(rawHeaderOld)) {
    testSrc = testSrc.replace(rawHeaderOld, rawHeaderNew);
  }

  const rawBodyOld = `    assert.ok(wallpapers.includes("cdn.rapidfile.cc"), "Rapidfile CDN links must be bundled");
    assert.ok((wallpapers.split("https://cdn.rapidfile.cc/").length - 1) > 1000, "The full wallpaper list should be bundled");
    assert.ok(bundle.includes("window.__SMRITI_RAPIDFILE_WALLPAPERS__"), "The wallpaper hook must use the Rapidfile catalog");`;

  const rawBodyNew = `    const expectedList = fs.readFileSync(path.join(projectRoot, "docs", "wallplist.txt"), "utf8").split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean);
    assert.equal(wallpapers.includes("cdn.rapidfile.cc"), false, "Legacy Rapidfile CDN links must be removed");
    const catalogCtx = { window: {} };
    vm.runInNewContext(wallpapers, catalogCtx);
    const catalog = catalogCtx.window.${OPTIONS.globalVar};
    assert.ok(Array.isArray(catalog) && catalog.length >= expectedList.length, "Full wallplist.txt catalog should be bundled");
    for (const url of expectedList) assert.ok(catalog.some((item) => item.src === url), \`Missing wallpaper URL in catalog: \${url}\`);
    assert.ok(bundle.includes("window.${OPTIONS.globalVar}"), "The wallpaper hook must use the external wallpaper catalog");`;

  if (testSrc.includes(rawBodyOld)) {
    testSrc = testSrc.replace(rawBodyOld, rawBodyNew);
  }

  fs.writeFileSync(testPath, testSrc, "utf8");
  console.log("Updated tests/extension.test.mjs regression assertions.");
}

console.log("\nDone! Next run: npm test && npm run verify && npm run build && npm run verify:dist");
