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

  it("registers Cohere Parse 5.1 and LlamaParse Agentic / Cost Effective presets", () => {
    expect(findPreset("cohere_parse_v5")).toBeUndefined();
    expect(findPreset("cohere_parse_v5_1")).toMatchObject({
      provider: "cohere",
      label: "Cohere Parse 5.1",
      mode: "Parse 5.1",
      config: { model: "parse-v5.1", output_format: "markdown" },
      listPriceUsdPerPage: 0.001,
      hosted: false,
    });
    expect(findPreset("llamaparse_agentic")).toMatchObject({
      provider: "llamaparse",
      listPriceUsdPerPage: 0.0125,
      hosted: false,
    });
    expect(findPreset("llamaparse_cost_effective")).toMatchObject({
      provider: "llamaparse",
      listPriceUsdPerPage: 0.00375,
      hosted: false,
    });
  });
});
