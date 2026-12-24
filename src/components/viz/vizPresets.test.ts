import { describe, expect, it } from "vitest";
import { CONFIG_FIELDS } from "./vizConfig";
import { VIZ_PRESETS, findPreset, presetConfig } from "./vizPresets";
import { decodeVizConfig, encodeVizConfig } from "./vizUrl";

describe("presets", () => {
  it("have unique ids", () => {
    const ids = VIZ_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(["orrery", "cathedral", "encore", "loom", "diorama", "flipside", "fillmore", "multitude"])("%s is offered, and every value is on its slider", (id) => {
    expect(findPreset(id).id).toBe(id);
    const config = presetConfig(id);
    for (const field of CONFIG_FIELDS) {
      const value = field.get(config);
      expect(value, field.path).toBeGreaterThanOrEqual(field.min);
      expect(value, field.path).toBeLessThanOrEqual(field.max);
    }
  });

  it.each(["post.dials", "post.glass", "post.echo", "post.weave", "post.strata", "post.flip", "post.aura", "post.mosaic", "collage"])("%s survives a shared link", (path) => {
    const field = CONFIG_FIELDS.find((entry) => entry.path === path)!;
    const base = presetConfig("dissolve");
    const config = presetConfig("dissolve");
    field.set(config, 0.5);
    const decoded = decodeVizConfig(encodeVizConfig(config, base)!, base);
    expect(decoded && field.get(decoded)).toBeCloseTo(0.5, 6);
  });
});
