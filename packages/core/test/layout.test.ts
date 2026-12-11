import { describe, expect, it } from "vitest";
import { extractLayoutBlocks, normalizeBlockType } from "../src/layout.ts";

describe("normalizeBlockType", () => {
  it("normalizes provider-specific layout block types across all providers", () => {
    expect(normalizeBlockType("Title")).toBe("Title");
    expect(normalizeBlockType("LAYOUT_TITLE")).toBe("Title");
    expect(normalizeBlockType("LAYOUT_SECTION_HEADER")).toBe("Section Header");
    expect(normalizeBlockType("sectionHeading")).toBe("Section Header");
    expect(normalizeBlockType("heading-2")).toBe("Section Header");
    expect(normalizeBlockType("SectionHeader")).toBe("Section Header");
    expect(normalizeBlockType("pageHeader")).toBe("Header");
    expect(normalizeBlockType("LAYOUT_FOOTER")).toBe("Footer");
    expect(normalizeBlockType("pageNumber")).toBe("Page Number");
    expect(normalizeBlockType("LAYOUT_LIST")).toBe("List");
    expect(normalizeBlockType("ListItem")).toBe("List Item");
    expect(normalizeBlockType("Key Value")).toBe("Key Value");
    expect(normalizeBlockType("key_value")).toBe("Key Value");
    expect(normalizeBlockType("Picture")).toBe("Figure");
    expect(normalizeBlockType("Equation")).toBe("Formula");
    expect(normalizeBlockType("formulaBlock")).toBe("Formula");
    expect(normalizeBlockType("SELECTION_ELEMENT")).toBe("Checkbox");
    expect(normalizeBlockType("Signature")).toBe("Signature");
    expect(normalizeBlockType("custom_callout")).toBe("Custom Callout");
    expect(normalizeBlockType(undefined)).toBe("Text");
  });
});

describe("extractLayoutBlocks", () => {
  it("extracts Reducto chunks and blocks with normalized bboxes", () => {
    const raw = {
      result: {
        type: "full",
        chunks: [
          {
            content: "# Annual Report\n\nRevenue grew 20%.",
            blocks: [
              { type: "Title", content: "# Annual Report", bbox: { left: 0.1, top: 0.05, width: 0.8, height: 0.06, page: 1 } },
              { type: "Text", content: "Revenue grew 20%.", bbox: { left: 0.1, top: 0.15, width: 0.8, height: 0.1, page: 1 } },
              { type: "Key Value", content: "FY: 2026", bbox: { left: 0.1, top: 0.3, width: 0.3, height: 0.04, page: 1 } },
              { type: "Signature", content: "Signed", bbox: { left: 0.6, top: 0.85, width: 0.25, height: 0.08, page: 1 } },
            ],
          },
        ],
      },
    };
    const blocks = extractLayoutBlocks("reducto", raw);
    expect(blocks).toHaveLength(4);
    expect(blocks[0]).toEqual({
      id: "b-0",
      type: "Title",
      content: "# Annual Report",
      bbox: { left: 0.1, top: 0.05, width: 0.8, height: 0.06 },
    });
    expect(blocks[2]?.type).toBe("Key Value");
    expect(blocks[3]?.type).toBe("Signature");
  });

  it("extracts Azure Document Intelligence paragraphs, tables, figures and formulas normalized by page size", () => {
    const content = "Header\n\n# Summary\n\n<table><tr><td>A</td></tr></table>\n\nFooter";
    const raw = {
      analyzeResult: {
        content,
        pages: [{ pageNumber: 1, width: 1000, height: 2000, unit: "pixel" }],
        paragraphs: [
          {
            content: "Header",
            role: "pageHeader",
            boundingRegions: [{ pageNumber: 1, polygon: [100, 40, 500, 40, 500, 100, 100, 100] }],
            spans: [{ offset: 0, length: 6 }],
          },
          {
            content: "Summary",
            role: "sectionHeading",
            boundingRegions: [{ pageNumber: 1, polygon: [100, 200, 400, 200, 400, 260, 100, 260] }],
            spans: [{ offset: 8, length: 9 }],
          },
          // Inside table span: should be deduplicated
          {
            content: "A",
            boundingRegions: [{ pageNumber: 1, polygon: [120, 420, 200, 420, 200, 460, 120, 460] }],
            spans: [{ offset: 34, length: 1 }],
          },
          {
            content: "Footer",
            role: "pageFooter",
            boundingRegions: [{ pageNumber: 1, polygon: [100, 1900, 300, 1900, 300, 1960, 100, 1960] }],
            spans: [{ offset: content.indexOf("Footer"), length: 6 }],
          },
        ],
        tables: [
          {
            boundingRegions: [{ pageNumber: 1, polygon: [100, 400, 900, 400, 900, 800, 100, 800] }],
            spans: [{ offset: 19, length: 34 }],
          },
        ],
        figures: [
          {
            boundingRegions: [{ pageNumber: 1, polygon: [100, 900, 500, 900, 500, 1300, 100, 1300] }],
            caption: { content: "Chart 1" },
            spans: [],
          },
        ],
      },
    };
    const blocks = extractLayoutBlocks("azure_document_intelligence", raw);
    expect(blocks.map((b) => b.type)).toEqual(["Header", "Section Header", "Table", "Footer", "Figure"]);
    expect(blocks[0]?.bbox).toEqual({ left: 0.1, top: 0.02, width: 0.4, height: 0.03 });
    expect(blocks[2]?.bbox).toEqual({ left: 0.1, top: 0.2, width: 0.8, height: 0.2 });
    expect(blocks[2]?.content).toBe("<table><tr><td>A</td></tr></table>");
    expect(blocks[4]?.content).toBe("Chart 1");
  });

  it("extracts AWS Textract layout blocks, list items, and tables", () => {
    const raw = {
      Blocks: [
        { BlockType: "PAGE", Id: "p1", Relationships: [{ Type: "CHILD", Ids: ["l1", "l2", "l3"] }] },
        {
          BlockType: "LAYOUT_TITLE",
          Id: "l1",
          Geometry: { BoundingBox: { Left: 0.1, Top: 0.05, Width: 0.5, Height: 0.04 } },
          Relationships: [{ Type: "CHILD", Ids: ["line1"] }],
        },
        {
          BlockType: "LAYOUT_LIST",
          Id: "l2",
          Geometry: { BoundingBox: { Left: 0.1, Top: 0.2, Width: 0.6, Height: 0.2 } },
          Relationships: [{ Type: "CHILD", Ids: ["li1"] }],
        },
        {
          BlockType: "LAYOUT_TEXT",
          Id: "li1",
          Geometry: { BoundingBox: { Left: 0.12, Top: 0.22, Width: 0.5, Height: 0.05 } },
          Relationships: [{ Type: "CHILD", Ids: ["line2"] }],
        },
        {
          BlockType: "LAYOUT_FIGURE",
          Id: "l3",
          Geometry: { BoundingBox: { Left: 0.1, Top: 0.5, Width: 0.4, Height: 0.3 } },
        },
        { BlockType: "LINE", Id: "line1", Text: "Invoice" },
        { BlockType: "LINE", Id: "line2", Text: "First item" },
      ],
    };
    const blocks = extractLayoutBlocks("aws_textract", raw);
    expect(blocks.map((b) => [b.type, b.content])).toEqual([
      ["Title", "# Invoice"],
      ["List Item", "- First item"],
      ["Figure", ""],
    ]);
    expect(blocks[0]?.bbox).toEqual({ left: 0.1, top: 0.05, width: 0.5, height: 0.04 });
    expect(blocks[1]?.bbox).toEqual({ left: 0.12, top: 0.22, width: 0.5, height: 0.05 });
  });

  it("extracts Google Document AI documentLayout blocks with normalizedVertices", () => {
    const raw = {
      document: {
        documentLayout: {
          blocks: [
            {
              boundingBox: {
                normalizedVertices: [
                  { x: 0.1, y: 0.1 },
                  { x: 0.6, y: 0.1 },
                  { x: 0.6, y: 0.15 },
                  { x: 0.1, y: 0.15 },
                ],
              },
              textBlock: { type: "heading-1", text: "Overview" },
            },
            {
              boundingBox: {
                normalizedVertices: [
                  { x: 0.1, y: 0.2 },
                  { x: 0.9, y: 0.2 },
                  { x: 0.9, y: 0.5 },
                  { x: 0.1, y: 0.5 },
                ],
              },
              tableBlock: {
                bodyRows: [{ cells: [{ blocks: [{ textBlock: { text: "Cell" } }] }] }],
              },
            },
          ],
        },
      },
    };
    const blocks = extractLayoutBlocks("google_document_ai", raw);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.type).toBe("Section Header");
    expect(blocks[0]?.content).toBe("# Overview");
    expect(blocks[0]?.bbox).toEqual({ left: 0.1, top: 0.1, width: 0.5, height: 0.05 });
    expect(blocks[1]?.type).toBe("Table");
    expect(blocks[1]?.content).toBe("<table><tr><td>Cell</td></tr></table>");
  });

  it("extracts Extend blocks with pixel polygons normalized by page metadata", () => {
    const raw = {
      output: {
        chunks: [
          {
            content: "Hello",
            metadata: { page: { width: 1000, height: 1000 } },
            blocks: [
              {
                type: "section_heading",
                content: "## Hello",
                polygon: [
                  { x: 100, y: 200 },
                  { x: 500, y: 200 },
                  { x: 500, y: 250 },
                  { x: 100, y: 250 },
                ],
              },
            ],
          },
        ],
      },
    };
    const blocks = extractLayoutBlocks("extend", raw);
    expect(blocks).toEqual([
      {
        id: "b-0",
        type: "Section Header",
        content: "## Hello",
        bbox: { left: 0.1, top: 0.2, width: 0.4, height: 0.05 },
      },
    ]);
  });

  it("extracts Datalab, LlamaParse, Pulse, Cohere, Mistral, and generic provider boxes", () => {
    const datalab = extractLayoutBlocks("datalab", {
      json: {
        block_type: "Document",
        children: [
          {
            block_type: "Page",
            bbox: [0, 0, 800, 1000],
            children: [{ block_type: "SectionHeader", html: "<h2>Intro</h2>", bbox: [80, 100, 400, 150] }],
          },
        ],
      },
    });
    expect(datalab[0]?.type).toBe("Section Header");
    expect(datalab[0]?.bbox).toEqual({ left: 0.1, top: 0.1, width: 0.4, height: 0.05 });

    const llama = extractLayoutBlocks("llamaparse", {
      items: {
        pages: [
          {
            page_width: 500,
            page_height: 1000,
            items: [{ type: "heading", md: "# Hi", bBox: { x: 50, y: 100, w: 200, h: 50 } }],
          },
        ],
      },
    });
    expect(llama[0]?.type).toBe("Section Header");
    expect(llama[0]?.bbox).toEqual({ left: 0.1, top: 0.1, width: 0.4, height: 0.05 });

    const pulse = extractLayoutBlocks("pulse", {
      result: { bounding_boxes: { Table: [{ content: "| a |", bbox: { left: 0.2, top: 0.3, width: 0.5, height: 0.2 } }] } },
    });
    expect(pulse[0]?.type).toBe("Table");
    expect(pulse[0]?.bbox).toEqual({ left: 0.2, top: 0.3, width: 0.5, height: 0.2 });

    const cohere = extractLayoutBlocks("cohere", {
      pages: [{ width: 1000, height: 1000, blocks: [{ type: "text", text: { content: "Body" }, bbox: [100, 200, 600, 300] }] }],
    });
    expect(cohere[0]?.type).toBe("Text");
    expect(cohere[0]?.bbox).toEqual({ left: 0.1, top: 0.2, width: 0.5, height: 0.1 });

    const mistral = extractLayoutBlocks("mistral_ocr", {
      pages: [
        {
          dimensions: { width: 1000, height: 2000 },
          images: [{ id: "img-0", top_left_x: 100, top_left_y: 200, bottom_right_x: 500, bottom_right_y: 800 }],
        },
      ],
    });
    expect(mistral[0]?.type).toBe("Figure");
    expect(mistral[0]?.bbox).toEqual({ left: 0.1, top: 0.1, width: 0.4, height: 0.3 });

    const nutrient = extractLayoutBlocks("nutrient", {
      output: {
        markdown: "Note",
        blocks: [{ type: "footnote", content: "Note", bbox: { left: 0.1, top: 0.9, width: 0.8, height: 0.05 } }],
      },
    });
    expect(nutrient[0]?.type).toBe("Footnote");
    expect(nutrient[0]?.bbox).toEqual({ left: 0.1, top: 0.9, width: 0.8, height: 0.05 });
  });

  it("decodes Azure spans accurately after non-BMP Unicode characters", () => {
    const content = "🚀\n\n<table><tr><td>A</td></tr></table>";
    // "🚀" is 1 text element (grapheme) but 2 UTF-16 code units.
    const textElementsRaw = {
      analyzeResult: {
        content,
        pages: [{ pageNumber: 1, width: 10, height: 10 }],
        tables: [
          {
            spans: [{ offset: 3, length: 34 }],
            boundingRegions: [{ pageNumber: 1, polygon: [1, 2, 9, 2, 9, 5, 1, 5] }],
          },
        ],
      },
    };
    const utf16Raw = {
      analyzeResult: {
        content,
        stringIndexType: "utf16CodeUnit",
        pages: [{ pageNumber: 1, width: 10, height: 10 }],
        tables: [
          {
            spans: [{ offset: 4, length: 34 }],
            boundingRegions: [{ pageNumber: 1, polygon: [1, 2, 9, 2, 9, 5, 1, 5] }],
          },
        ],
      },
    };
    expect(extractLayoutBlocks("azure_document_intelligence", textElementsRaw)[0]?.content).toBe(
      "<table><tr><td>A</td></tr></table>",
    );
    expect(extractLayoutBlocks("azure_document_intelligence", utf16Raw)[0]?.content).toBe("<table><tr><td>A</td></tr></table>");
  });

  it("returns empty array when raw response has no bounding boxes", () => {
    expect(extractLayoutBlocks("cohere", { pages: [{ markdown: { content: "hello" } }] })).toEqual([]);
    expect(extractLayoutBlocks("reducto", null)).toEqual([]);
  });
});
