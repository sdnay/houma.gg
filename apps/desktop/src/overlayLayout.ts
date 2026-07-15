export const HUD_BASE_WIDTH = 1_920;
export const HUD_BASE_HEIGHT = 1_080;

export const overlayModuleIds = ["status", "champion", "teams", "build", "augments", "cards"] as const;
export type OverlayModuleId = (typeof overlayModuleIds)[number];

export interface OverlayModuleState {
  readonly enabled: boolean;
  readonly x: number;
  readonly y: number;
}

export interface OverlayLayout {
  readonly schemaVersion: 1;
  readonly modules: Readonly<Record<OverlayModuleId, OverlayModuleState>>;
}

export interface OverlayModuleSpec {
  readonly label: string;
  readonly width: number;
  readonly height: number;
}

export const overlayModuleSpecs: Readonly<Record<OverlayModuleId, OverlayModuleSpec>> = {
  status: { label: "Etat de l'overlay", width: 190, height: 46 },
  champion: { label: "Champion et inventaire", width: 316, height: 158 },
  teams: { label: "Compositions", width: 690, height: 54 },
  build: { label: "Plans et objets", width: 524, height: 300 },
  augments: { label: "Augments observes", width: 350, height: 310 },
  cards: { label: "Tiers sous les cartes", width: 910, height: 58 },
};

const STORAGE_KEY = "houma.overlay-layout.v1";

export function createDefaultOverlayLayout(width = HUD_BASE_WIDTH): OverlayLayout {
  return {
    schemaVersion: 1,
    modules: {
      status: { enabled: true, x: Math.max(14, width - 204), y: 12 },
      champion: { enabled: true, x: 16, y: 16 },
      teams: { enabled: true, x: Math.max(16, (width - 690) / 2), y: 14 },
      build: { enabled: true, x: 16, y: 762 },
      augments: { enabled: true, x: Math.max(16, width - 366), y: 126 },
      cards: { enabled: true, x: Math.max(16, (width - 910) / 2), y: 704 },
    },
  };
}

export function loadOverlayLayout(
  storage: Pick<Storage, "getItem"> | undefined = typeof window === "undefined" ? undefined : window.localStorage,
  width = HUD_BASE_WIDTH,
  height = HUD_BASE_HEIGHT,
): OverlayLayout {
  const fallback = createDefaultOverlayLayout(width);
  if (!storage) return clampOverlayLayout(fallback, width, height);
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return clampOverlayLayout(fallback, width, height);
    const candidate = JSON.parse(raw) as Partial<OverlayLayout>;
    if (candidate.schemaVersion !== 1 || !candidate.modules) return clampOverlayLayout(fallback, width, height);
    const modules = Object.fromEntries(overlayModuleIds.map((id) => {
      const value = candidate.modules?.[id];
      const defaultValue = fallback.modules[id];
      return [id, {
        enabled: typeof value?.enabled === "boolean" ? value.enabled : defaultValue.enabled,
        x: finiteNumber(value?.x, defaultValue.x),
        y: finiteNumber(value?.y, defaultValue.y),
      }];
    })) as Record<OverlayModuleId, OverlayModuleState>;
    return clampOverlayLayout({ schemaVersion: 1, modules }, width, height);
  } catch {
    return clampOverlayLayout(fallback, width, height);
  }
}

export function saveOverlayLayout(layout: OverlayLayout, storage: Pick<Storage, "setItem"> | undefined = typeof window === "undefined" ? undefined : window.localStorage) {
  storage?.setItem(STORAGE_KEY, JSON.stringify(layout));
}

export function clampOverlayLayout(layout: OverlayLayout, width: number, height: number): OverlayLayout {
  const modules = Object.fromEntries(overlayModuleIds.map((id) => {
    const state = layout.modules[id];
    const spec = overlayModuleSpecs[id];
    return [id, {
      ...state,
      x: clamp(state.x, 0, Math.max(0, width - spec.width)),
      y: clamp(state.y, 0, Math.max(0, height - spec.height)),
    }];
  })) as Record<OverlayModuleId, OverlayModuleState>;
  return { schemaVersion: 1, modules };
}

export function moveOverlayModule(layout: OverlayLayout, id: OverlayModuleId, x: number, y: number, width: number, height: number): OverlayLayout {
  return clampOverlayLayout({
    ...layout,
    modules: { ...layout.modules, [id]: { ...layout.modules[id], x, y } },
  }, width, height);
}

export function toggleOverlayModule(layout: OverlayLayout, id: OverlayModuleId, enabled: boolean): OverlayLayout {
  return { ...layout, modules: { ...layout.modules, [id]: { ...layout.modules[id], enabled } } };
}

function finiteNumber(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}
