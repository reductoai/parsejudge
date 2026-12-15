import { describe, expect, it } from "vitest";
import { DEFAULT_PRESET_IDS, findPreset } from "../src/presets.ts";

describe("presets", () => {
  it("leave opt-in hosted presets out of the default selection", () => {
    expect(findPreset("google_layout_parser")).toMatchObject({ hosted: true, optIn: true });
    expect(DEFAULT_PRESET_IDS).not.toContain("google_layout_parser");
    expect(DEFAULT_PRESET_IDS).toContain("aws_textract");
  });

  it("registers Databricks AI Parse v2 as a non-default BYOK preset", () => {
    expect(findPreset("databricks_ai_parse_v2")).toMatchObject({
      provider: "databricks",
      label: "Databricks AI Parse v2",
      mode: "v2.0",
      listPriceUsdPerPage: 0.0044,
      hosted: false,
    });
    expect(DEFAULT_PRESET_IDS).not.toContain("databricks_ai_parse_v2");
  });
});
