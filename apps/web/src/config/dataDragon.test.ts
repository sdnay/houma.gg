import { describe, expect, it } from "vitest";

import { championPortraitAssetPath, DATA_DRAGON_VERSION, championPortraitPath } from "./dataDragon";

describe("Data Dragon champion portraits", () => {
  it("pins the static asset version", () => {
    expect(DATA_DRAGON_VERSION).toBe("16.13.1");
  });

  it("maps champions whose display name differs from the Riot asset id", () => {
    expect(championPortraitPath("Kai'Sa")).toContain("/Kaisa.png");
    expect(championPortraitPath("Wukong")).toContain("/MonkeyKing.png");
  });

  it("builds a versioned path from the API asset id", () => {
    expect(championPortraitAssetPath("MonkeyKing"))
      .toBe("/assets/ddragon/16.13.1/champion/MonkeyKing.png");
  });
});
