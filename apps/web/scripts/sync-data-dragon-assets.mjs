import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argumentsMap = parseArguments(process.argv.slice(2));
const version = requireArgument(argumentsMap, "version");
const locale = argumentsMap.get("locale") ?? "en_US";

if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version)) {
  throw new Error("--version must use major.minor.build");
}
if (!/^[a-z]{2}_[A-Z]{2}$/.test(locale)) {
  throw new Error("--locale must use ll_CC");
}

const root = path.join(packageDirectory, "public", "assets", "ddragon", version);
const catalogDirectory = path.join(root, "data", locale);
const championDirectory = path.join(root, "champion");
const itemDirectory = path.join(root, "item");
const spellDirectory = path.join(root, "spell");
const perkDirectory = path.join(root, "perk");
const catalogUrl = `https://ddragon.leagueoflegends.com/cdn/${version}/data/${locale}/champion.json`;
const itemCatalogUrl = `https://ddragon.leagueoflegends.com/cdn/${version}/data/${locale}/item.json`;
const spellCatalogUrl = `https://ddragon.leagueoflegends.com/cdn/${version}/data/${locale}/summoner.json`;
const perkCatalogUrl = `https://ddragon.leagueoflegends.com/cdn/${version}/data/${locale}/runesReforged.json`;
const [catalogResponse, itemCatalogResponse, spellCatalogResponse, perkCatalogResponse] = await Promise.all([
  fetch(catalogUrl, { headers: { accept: "application/json" } }),
  fetch(itemCatalogUrl, { headers: { accept: "application/json" } }),
  fetch(spellCatalogUrl, { headers: { accept: "application/json" } }),
  fetch(perkCatalogUrl, { headers: { accept: "application/json" } }),
]);
if (!catalogResponse.ok) throw new Error(`Champion catalog returned ${catalogResponse.status}`);
if (!itemCatalogResponse.ok) throw new Error(`Item catalog returned ${itemCatalogResponse.status}`);
if (!spellCatalogResponse.ok) throw new Error(`Spell catalog returned ${spellCatalogResponse.status}`);
if (!perkCatalogResponse.ok) throw new Error(`Perk catalog returned ${perkCatalogResponse.status}`);

const catalogBytes = Buffer.from(await catalogResponse.arrayBuffer());
const itemCatalogBytes = Buffer.from(await itemCatalogResponse.arrayBuffer());
const spellCatalogBytes = Buffer.from(await spellCatalogResponse.arrayBuffer());
const perkCatalogBytes = Buffer.from(await perkCatalogResponse.arrayBuffer());
const catalog = JSON.parse(catalogBytes.toString("utf8"));
const itemCatalog = JSON.parse(itemCatalogBytes.toString("utf8"));
const spellCatalog = JSON.parse(spellCatalogBytes.toString("utf8"));
const perkCatalog = JSON.parse(perkCatalogBytes.toString("utf8"));
if (catalog.version !== version || typeof catalog.data !== "object" || catalog.data === null) {
  throw new Error("Champion catalog identity is invalid");
}
if (itemCatalog.version !== version || typeof itemCatalog.data !== "object" || itemCatalog.data === null) {
  throw new Error("Item catalog identity is invalid");
}
if (spellCatalog.version !== version || typeof spellCatalog.data !== "object" || spellCatalog.data === null) {
  throw new Error("Spell catalog identity is invalid");
}
if (!Array.isArray(perkCatalog)) throw new Error("Perk catalog identity is invalid");

await Promise.all([
  mkdir(catalogDirectory, { recursive: true }),
  mkdir(championDirectory, { recursive: true }),
  mkdir(itemDirectory, { recursive: true }),
  mkdir(spellDirectory, { recursive: true }),
  mkdir(perkDirectory, { recursive: true }),
]);
await Promise.all([
  atomicWrite(path.join(catalogDirectory, "champion.json"), catalogBytes),
  atomicWrite(path.join(catalogDirectory, "item.json"), itemCatalogBytes),
  atomicWrite(path.join(catalogDirectory, "summoner.json"), spellCatalogBytes),
  atomicWrite(path.join(catalogDirectory, "runesReforged.json"), perkCatalogBytes),
]);

const champions = Object.values(catalog.data)
  .map((entry) => {
    const imageFile = entry?.image?.full;
    if (typeof entry?.id !== "string" || !/^[A-Za-z0-9_.-]+\.png$/.test(imageFile)) {
      throw new Error("Champion catalog contains an unsafe asset entry");
    }
    return { dataDragonId: entry.id, imageFile };
  })
  .sort((left, right) => left.dataDragonId.localeCompare(right.dataDragonId, "en"));

const items = Object.entries(itemCatalog.data)
  .map(([itemId, entry]) => {
    const imageFile = entry?.image?.full;
    if (!/^[0-9]+$/.test(itemId) || !/^[A-Za-z0-9_.-]+\.png$/.test(imageFile)) {
      throw new Error("Item catalog contains an unsafe asset entry");
    }
    return { itemId, imageFile };
  })
  .sort((left, right) => Number(left.itemId) - Number(right.itemId));

const spells = Object.values(spellCatalog.data)
  .map((entry) => {
    const spellId = entry?.key;
    const imageFile = entry?.image?.full;
    if (!/^[0-9]+$/.test(spellId) || !/^[A-Za-z0-9_.-]+\.png$/.test(imageFile)) {
      throw new Error("Spell catalog contains an unsafe asset entry");
    }
    return { spellId, imageFile, destinationFile: `${spellId}.png` };
  })
  .sort((left, right) => Number(left.spellId) - Number(right.spellId));

const perks = perkCatalog
  .flatMap((tree) => tree?.slots ?? [])
  .flatMap((slot) => slot?.runes ?? [])
  .map((entry) => {
    const perkId = String(entry?.id ?? "");
    const iconPath = entry?.icon;
    if (!/^[0-9]+$/.test(perkId) || typeof iconPath !== "string" || !iconPath.split("/").every((part) => /^[A-Za-z0-9_.-]+$/.test(part))) {
      throw new Error("Perk catalog contains an unsafe asset entry");
    }
    return { perkId, iconPath, destinationFile: `${perkId}.png` };
  })
  .sort((left, right) => Number(left.perkId) - Number(right.perkId));

const championFiles = await syncAssets(champions, championDirectory, "champion", (champion) => ({
  dataDragonId: champion.dataDragonId,
  imageFile: champion.imageFile,
}));
const itemFiles = await syncAssets(items, itemDirectory, "item", (item) => ({
  itemId: item.itemId,
  imageFile: item.imageFile,
}));
const spellFiles = await syncMappedAssets(
  spells,
  spellDirectory,
  (spell) => `https://ddragon.leagueoflegends.com/cdn/${version}/img/spell/${encodeURIComponent(spell.imageFile)}`,
  (spell) => ({ spellId: spell.spellId, imageFile: spell.destinationFile }),
);
const perkFiles = await syncMappedAssets(
  perks,
  perkDirectory,
  (perk) => `https://ddragon.leagueoflegends.com/cdn/img/${perk.iconPath.split("/").map(encodeURIComponent).join("/")}`,
  (perk) => ({ perkId: perk.perkId, imageFile: perk.destinationFile }),
);

async function syncAssets(entries, directory, assetType, describe) {
  const files = new Array(entries.length);
  let nextIndex = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (nextIndex < entries.length) {
      const index = nextIndex;
      nextIndex += 1;
      const entry = entries[index];
      const destination = path.join(directory, entry.imageFile);
    let bytes;
    try {
      bytes = await readFile(destination);
        assertPng(bytes, entry.imageFile);
    } catch {
        const assetUrl = `https://ddragon.leagueoflegends.com/cdn/${version}/img/${assetType}/${encodeURIComponent(entry.imageFile)}`;
      const response = await fetch(assetUrl, { headers: { accept: "image/png" } });
        if (!response.ok) throw new Error(`${entry.imageFile} returned ${response.status}`);
      bytes = Buffer.from(await response.arrayBuffer());
        assertPng(bytes, entry.imageFile);
      await atomicWrite(destination, bytes);
    }
      files[index] = { ...describe(entry), byteSize: bytes.length, sha256: checksum(bytes) };
    }
  }));
  return files;
}

async function syncMappedAssets(entries, directory, resolveUrl, describe) {
  const files = new Array(entries.length);
  let nextIndex = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (nextIndex < entries.length) {
      const index = nextIndex;
      nextIndex += 1;
      const entry = entries[index];
      const destination = path.join(directory, entry.destinationFile);
      let bytes;
      try {
        bytes = await readFile(destination);
        assertPng(bytes, entry.destinationFile);
      } catch {
        const response = await fetch(resolveUrl(entry), { headers: { accept: "image/png" } });
        if (!response.ok) throw new Error(`${entry.destinationFile} returned ${response.status}`);
        bytes = Buffer.from(await response.arrayBuffer());
        assertPng(bytes, entry.destinationFile);
        await atomicWrite(destination, bytes);
      }
      files[index] = { ...describe(entry), byteSize: bytes.length, sha256: checksum(bytes) };
    }
  }));
  return files;
}

const manifest = {
  schemaVersion: 2,
  source: "riot-data-dragon",
  version,
  locale,
  catalog: {
    url: catalogUrl,
    byteSize: catalogBytes.length,
    sha256: checksum(catalogBytes),
  },
  itemCatalog: {
    url: itemCatalogUrl,
    byteSize: itemCatalogBytes.length,
    sha256: checksum(itemCatalogBytes),
  },
  spellCatalog: {
    url: spellCatalogUrl,
    byteSize: spellCatalogBytes.length,
    sha256: checksum(spellCatalogBytes),
  },
  perkCatalog: {
    url: perkCatalogUrl,
    byteSize: perkCatalogBytes.length,
    sha256: checksum(perkCatalogBytes),
  },
  assetCount: championFiles.length + itemFiles.length + spellFiles.length + perkFiles.length,
  champions: championFiles,
  items: itemFiles,
  spells: spellFiles,
  perks: perkFiles,
};
const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
await atomicWrite(path.join(root, "manifest.json"), manifestBytes);
process.stdout.write(`${JSON.stringify({ version, locale, championCount: championFiles.length, itemCount: itemFiles.length, spellCount: spellFiles.length, perkCount: perkFiles.length })}\n`);

function parseArguments(values) {
  const parsed = new Map();
  for (let index = 0; index < values.length; index += 2) {
    const key = values[index];
    const value = values[index + 1];
    if (!key?.startsWith("--") || value === undefined) throw new Error("Expected --key value arguments");
    parsed.set(key.slice(2), value);
  }
  return parsed;
}

function requireArgument(values, name) {
  const value = values.get(name);
  if (!value) throw new Error(`--${name} is required`);
  return value;
}

function assertPng(bytes, fileName) {
  const signature = "89504e470d0a1a0a";
  if (bytes.length < 8 || bytes.subarray(0, 8).toString("hex") !== signature) {
    throw new Error(`${fileName} is not a valid PNG`);
  }
}

function checksum(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function atomicWrite(destination, bytes) {
  const temporary = `${destination}.tmp-${process.pid}`;
  await writeFile(temporary, bytes);
  try {
    await rename(temporary, destination);
  } catch (error) {
    if (error?.code !== "EEXIST" && error?.code !== "EPERM") throw error;
    await rm(destination, { force: true });
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
}
