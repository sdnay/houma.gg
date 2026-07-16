// Verifie la derniere version Data Dragon et met a jour les JSON embarques
// (champion.json + item.json) si une nouvelle version existe. Les images
// (/assets/ddragon/<version>) sont rafraichies separement.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const RES = "apps/desktop/src-tauri/resources";
const versions = await (await fetch("https://ddragon.leagueoflegends.com/api/versions.json")).json();
const latest = versions[0];
const current = readFileSync(`${RES}/ddragon-data-version.txt`, "utf8").trim();
const output = process.env.GITHUB_OUTPUT;
const emit = (line) => { if (output) writeFileSync(output, `${line}\n`, { flag: "a" }); };

if (latest === current) {
  console.log(`Data Dragon a jour: ${current}`);
  emit("updated=false");
  emit(`version=${current}`);
  process.exit(0);
}

console.log(`Data Dragon: ${current} -> ${latest}`);
const base = `https://ddragon.leagueoflegends.com/cdn/${latest}/data/en_US`;
const files = { "ddragon-champion.json": `${base}/champion.json`, "ddragon-item.json": `${base}/item.json` };
const manifestPath = `${RES}/manifest.json`;
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
for (const [file, url] of Object.entries(files)) {
  const buffer = Buffer.from(await (await fetch(url)).arrayBuffer());
  JSON.parse(buffer.toString("utf8"));
  writeFileSync(`${RES}/${file}`, buffer);
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  const entry = manifest.sources.find((source) => source.file === file);
  if (entry) { entry.sha256 = sha256; entry.sourceUrl = url; entry.retrievedAt = new Date().toISOString().slice(0, 10); }
  console.log(`  ${file}: ${buffer.length} octets`);
}
writeFileSync(`${RES}/ddragon-data-version.txt`, `${latest}\n`);
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
emit("updated=true");
emit(`version=${latest}`);
console.log("Termine.");
