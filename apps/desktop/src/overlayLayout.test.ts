import { describe, expect, it } from "vitest";

import { createDefaultOverlayLayout, loadOverlayLayout, moveOverlayModule, saveOverlayLayout, toggleOverlayModule } from "./overlayLayout";

function memoryStorage(initial: string | null = null) {
  let value = initial;
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => { value = next; },
  };
}

describe("overlay layout", () => {
  it("persists module visibility and position", () => {
    const storage = memoryStorage();
    const initial = createDefaultOverlayLayout();
    const moved = toggleOverlayModule(moveOverlayModule(initial, "build", 920, 610, 1_920, 1_080), "teams", false);
    saveOverlayLayout(moved, storage);

    const loaded = loadOverlayLayout(storage, 1_920, 1_080);
    expect(loaded.modules.build).toMatchObject({ x: 920, y: 610 });
    expect(loaded.modules.teams.enabled).toBe(false);
  });

  it("repairs malformed data and keeps modules inside the viewport", () => {
    const storage = memoryStorage(JSON.stringify({
      schemaVersion: 1,
      modules: { build: { enabled: true, x: 99_999, y: -50 } },
    }));
    const loaded = loadOverlayLayout(storage, 1_280, 720);
    expect(loaded.modules.build.x).toBe(756);
    expect(loaded.modules.build.y).toBe(0);
    expect(loaded.modules.status.enabled).toBe(true);
  });
});
