export const DATA_DRAGON_VERSION = "16.13.1";
export const DATA_DRAGON_PATCH = DATA_DRAGON_VERSION.split(".").slice(0, 2).join(".");

const championAssetIds: Readonly<Record<string, string>> = {
  Ahri: "Ahri",
  Aurora: "Aurora",
  Jinx: "Jinx",
  "Kai'Sa": "Kaisa",
  Nautilus: "Nautilus",
  Orianna: "Orianna",
  Rell: "Rell",
  Rumble: "Rumble",
  Vi: "Vi",
  Wukong: "MonkeyKing",
};

export function championPortraitPath(champion: string): string {
  const assetId = championAssetIds[champion] ?? champion.replace(/[^a-zA-Z0-9]/g, "");

  return championPortraitAssetPath(assetId);
}

export function championPortraitAssetPath(assetId: string): string {
  return `/assets/ddragon/${DATA_DRAGON_VERSION}/champion/${encodeURIComponent(assetId)}.png`;
}

export function itemPortraitAssetPath(itemId: number): string {
  return `/assets/ddragon/${DATA_DRAGON_VERSION}/item/${itemId}.png`;
}
