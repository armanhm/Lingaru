import { describe, it, expect } from "vitest";
import { scenePicture } from "../scenePictures";
import { THEMES } from "../themes";

describe("scenePicture", () => {
  it("has a wide and a tall picture for the day and the night of every painted theme", () => {
    const scenes = THEMES.filter((theme) => theme.scene);
    expect(scenes.length).toBeGreaterThan(0);
    const files = scenes.flatMap(({ id }) => ["day", "night"].flatMap((time) => {
      const picture = scenePicture(`${id}-${time}`);
      expect(picture.wide).toContain(`${id}-${time}-wide`);
      expect(picture.tall).toContain(`${id}-${time}-tall`);
      return [picture.wide, picture.tall];
    }));
    // A file of its own each, never in the JavaScript.
    expect(new Set(files).size).toBe(files.length);
    for (const file of files) expect(file).not.toMatch(/^data:/);
  });

  it("has none for a phase of the sky, a theme of one colour or anything unknown", () => {
    for (const phase of ["day", "night", "garden", "mountains", "mountains-noon", "toString", "", undefined]) {
      expect(scenePicture(phase), String(phase)).toBeNull();
    }
  });
});
