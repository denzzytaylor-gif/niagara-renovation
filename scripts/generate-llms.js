// Writes llms.txt (a plain-text map of the site for AI assistants: ChatGPT, Claude, Perplexity,
// Google AI) from the built HTML. Everything in it comes from the pages themselves (title, meta
// description, canonical URL, JSON-LD contact + areas), so it never says anything the site doesn't.
// Usage: node scripts/generate-llms.js [builtDir=out]
const fs = require("fs");
const path = require("path");

const dir = path.resolve(process.argv[2] || "out");
const dec = s => (s || "").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
const pick = (h, re) => dec((h.match(re) || [])[1]);

const pages = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) { if (!/^(_next|node_modules|\.git|tools|scripts|images|fonts)$/.test(f)) walk(p); continue; }
    if (!f.endsWith(".html") || /^(404|500)/.test(f)) continue;
    const h = fs.readFileSync(p, "utf8");
    if (/<meta name="robots" content="[^"]*noindex/i.test(h)) continue;
    const url = pick(h, /<link rel="canonical" href="([^"]+)"/);
    if (!url || /thank-you|privacy|terms/.test(url)) continue;
    pages.push({ url, html: h, title: pick(h, /<title>([^<]*)/), desc: pick(h, /<meta name="description" content="([^"]*)"/), h1: dec(pick(h, /<h1[^>]*>([\s\S]*?)<\/h1>/).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([,.])/g, "$1")) });
  }
})(dir);
if (!pages.length) { console.error("generate-llms: no indexable pages found in", dir); process.exit(0); }

const origin = new URL(pages[0].url).origin;
const segs = u => new URL(u).pathname.split("/").filter(Boolean).map(s => s.replace(/\.html$/, ""));
pages.sort((a, b) => segs(a.url).length - segs(b.url).length || a.url.localeCompare(b.url));
const home = pages.find(p => segs(p.url).length === 0) || pages[0];

// Business facts from the JSON-LD the site already publishes.
const ld = [];
for (const m of home.html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
  try { const j = JSON.parse(m[1]); ld.push(...(Array.isArray(j) ? j : j["@graph"] || [j])); } catch {}
}
const find = k => { for (const o of ld) { const v = o[k] ?? o.contactPoint?.[k] ?? o.provider?.[k]; if (v) return v; } };
const brand = (find("name") || home.title.split(" | ").pop()).trim();
const phone = find("telephone");
const email = find("email");
const areaList = ld.map(o => o.areaServed).find(a => Array.isArray(a)) || [];
const areas = [...new Set(areaList.map(a => (typeof a === "string" ? a : a.name)).filter(Boolean))];

const label = p => (p.h1 && p.h1.length < 90 ? p.h1 : p.title.split(" | ")[0]);
const line = p => `- [${label(p)}](${p.url})${p.desc ? `: ${p.desc}` : ""}`;

const groups = new Map();
for (const p of pages) {
  if (p === home) continue;
  const s = segs(p.url);
  const key = s.length === 1 ? "Main pages" : s[0];
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(p);
}
const nice = k => ({ services: "Services", blog: "Guides and articles", guides: "Guides and articles", commercial: "Commercial work", areas: "Service areas" }[k] || null);

let out = `# ${brand}\n\n> ${home.desc}\n\n`;
out += `Website: ${origin}/\n`;
if (phone) out += `Phone: ${phone}\n`;
if (email) out += `Email: ${email}\n`;
if (areas.length) out += `Areas served: ${areas.join(", ")}\n`;
out += `Free estimates: ${pages.find(p => /estimate|contact|quote/.test(p.url))?.url || origin + "/"}\n\n`;

const main = groups.get("Main pages") || [];
const isTown = p => groups.has(segs(p.url)[0]) && !nice(segs(p.url)[0]);
const towns = main.filter(isTown), other = main.filter(p => !isTown(p) && !(groups.has(segs(p.url)[0]) && nice(segs(p.url)[0])));
if (other.length) out += `## Main pages\n\n${other.map(line).join("\n")}\n\n`;
if (towns.length) out += `## Towns and cities\n\n${towns.map(line).join("\n")}\n\n`;

let townService = 0;
for (const [k, list] of groups) {
  if (k === "Main pages") continue;
  if (nice(k)) { const idx = main.filter(p => segs(p.url)[0] === k); out += `## ${nice(k)}\n\n${[...idx, ...list].map(line).join("\n")}\n\n`; continue; }
  townService += list.length; // /<town>/<service>/ pages: summarised below, not listed one by one
}
if (townService) out += `## Town + service pages\n\nThere are ${townService} more pages, one for each service in each town, at ${origin}/<town>/<service>/. Each town page above links to its service pages.\n`;

fs.writeFileSync(path.join(dir, "llms.txt"), out);
console.log(`generate-llms: ${path.join(dir, "llms.txt")} (${pages.length} pages, ${out.length} chars)`);
