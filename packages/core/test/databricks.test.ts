import { Effect, Layer, Option } from "effect";
import { FetchHttpClient } from "effect/http";
import { describe, expect, it } from "vitest";
import { databricks, databricksMarkdown, databricksStatement, sqlLiteral } from "../src/providers/databricks.ts";

const CREDS = {
  DATABRICKS_HOST: "https://dbc-test.cloud.databricks.com/",
  DATABRICKS_TOKEN: "dapi-secret",
  DATABRICKS_VOLUME_PATH: "/Volumes/workspace/default/staging/",
  DATABRICKS_WAREHOUSE_ID: "wh-123",
};

const runSubmit = (
  fetchImpl: typeof globalThis.fetch,
  credentials: Record<string, string> = CREDS,
  config: Record<string, unknown> = { options: { version: "2.0", descriptionElementTypes: "figure" } },
) =>
  Effect.runPromise(
    databricks
      .submit(
        { imageUrl: "https://example.test/page.png", image: Effect.succeed(new Uint8Array([137, 80, 78, 71])) },
        config,
        credentials,
      )
      .pipe(Effect.provide(Layer.mergeAll(FetchHttpClient.layer, Layer.succeed(FetchHttpClient.Fetch, fetchImpl)))),
  );

const runPoll = (fetchImpl: typeof globalThis.fetch, job: string, credentials: Record<string, string> = CREDS) =>
  Effect.runPromise(
    (databricks.poll ?? (() => Effect.die("missing poll")))(job, credentials).pipe(
      Effect.provide(Layer.mergeAll(FetchHttpClient.layer, Layer.succeed(FetchHttpClient.Fetch, fetchImpl))),
    ),
  );

describe("databricks", () => {
  it("escapes SQL string literals and builds ai_parse_document statements", () => {
    expect(sqlLiteral("a\\b'c")).toBe("a\\\\b\\'c");
    expect(databricksStatement("/Volumes/w/d/p.png", { version: "2.0", descriptionElementTypes: "figure" })).toBe(
      "SELECT to_json(ai_parse_document(content, map('descriptionElementTypes', 'figure', 'version', '2.0'))) AS parsed FROM read_files('/Volumes/w/d/p.png', format => 'binaryFile')",
    );
    expect(databricksStatement("/Volumes/w/d/p.png", {})).toBe(
      "SELECT to_json(ai_parse_document(content)) AS parsed FROM read_files('/Volumes/w/d/p.png', format => 'binaryFile')",
    );
    expect(databricksStatement("/Volumes/w/d/Batch[1]/p.png", {})).toBe(
      "SELECT to_json(ai_parse_document(content)) AS parsed FROM read_files('/Volumes/w/d/Batch\\\\[1\\\\]/p.png', format => 'binaryFile')",
    );
  });

  it("formats ai_parse_document v2.0 elements into markdown", () => {
    const raw = {
      document: {
        elements: [
          { type: "title", content: "Annual Report" },
          { type: "section_header", content: "Summary" },
          { type: "text", content: "Revenue grew 20%." },
          { type: "table", content: "&lt;table&gt;&lt;tr&gt;&lt;td&gt;A &amp; B&lt;/td&gt;&lt;/tr&gt;&lt;/table&gt;" },
          { type: "figure", content: "", description: "Bar chart of revenue" },
          { type: "figure", content: "Figure 2 caption", description: "Ignored when content exists" },
        ],
      },
    };
    expect(databricksMarkdown(raw)).toBe(
      [
        "# Annual Report",
        "## Summary",
        "Revenue grew 20%.",
        "<table><tr><td>A & B</td></tr></table>",
        "![Bar chart of revenue]()",
        "Figure 2 caption",
      ].join("\n\n"),
    );
  });

  it("stages the PNG, runs an inline-succeeded statement, and deletes the staged file", async () => {
    const calls: Array<{ method: string; url: string; auth: string | null }> = [];
    const parsedDoc = {
      document: {
        elements: [
          { type: "title", content: "Invoice" },
          { type: "text", content: "Total: $42.00" },
        ],
      },
      metadata: { version: "2.0" },
    };

    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? "GET";
      const auth = new Headers(init?.headers).get("authorization");
      calls.push({ method, url, auth });
      if (method === "PUT") return new Response(null, { status: 204 });
      if (method === "POST") {
        return new Response(
          JSON.stringify({
            statement_id: "stmt-1",
            status: { state: "SUCCEEDED" },
            result: { data_array: [[JSON.stringify(parsedDoc)]] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (method === "DELETE") return new Response(null, { status: 204 });
      throw new Error(`Unexpected ${method} ${url}`);
    }) as typeof globalThis.fetch;

    const result = await runSubmit(fakeFetch);
    expect(result._tag).toBe("Done");
    if (result._tag === "Done") {
      expect(result.output.markdown).toBe("# Invoice\n\nTotal: $42.00");
    }
    expect(calls.map((c) => c.method)).toEqual(["PUT", "POST", "DELETE"]);
    expect(calls.every((c) => c.auth === "Bearer dapi-secret")).toBe(true);
    expect(calls[0]?.url).toContain("/api/2.0/fs/files/Volumes/workspace/default/staging/parsejudge/");
    expect(calls[0]?.url).toContain(".png?overwrite=true");
    expect(calls[2]?.url).toBe(calls[0]?.url.replace("?overwrite=true", ""));
  });

  it("returns Pending when the statement is still running, then polls and deletes on completion", async () => {
    const methods: Array<string> = [];
    let pollCount = 0;

    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? "GET";
      methods.push(method);
      if (method === "PUT") return new Response(null, { status: 204 });
      if (method === "POST") {
        return new Response(JSON.stringify({ statement_id: "stmt-async", status: { state: "RUNNING" } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (method === "GET") {
        expect(url).toBe("https://dbc-test.cloud.databricks.com/api/2.0/sql/statements/stmt-async");
        pollCount += 1;
        if (pollCount === 1) {
          return new Response(JSON.stringify({ statement_id: "stmt-async", status: { state: "RUNNING" } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            statement_id: "stmt-async",
            status: { state: "SUCCEEDED" },
            result: {
              data_array: [[JSON.stringify({ document: { elements: [{ type: "text", content: "Done" }] } })]],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (method === "DELETE") return new Response(null, { status: 204 });
      throw new Error(`Unexpected ${method} ${url}`);
    }) as typeof globalThis.fetch;

    const submitted = await runSubmit(fakeFetch);
    expect(submitted._tag).toBe("Pending");
    if (submitted._tag !== "Pending") return;

    const firstPoll = await runPoll(fakeFetch, submitted.job);
    expect(Option.isNone(firstPoll)).toBe(true);

    const secondPoll = await runPoll(fakeFetch, submitted.job);
    expect(Option.isSome(secondPoll)).toBe(true);
    if (Option.isSome(secondPoll)) {
      expect(secondPoll.value.markdown).toBe("Done");
    }
    expect(methods).toEqual(["PUT", "POST", "GET", "GET", "DELETE"]);
  });

  it("deletes the staged file when the statement fails", async () => {
    const methods: Array<string> = [];
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      methods.push(method);
      if (method === "PUT") return new Response(null, { status: 204 });
      if (method === "POST") {
        return new Response(
          JSON.stringify({
            statement_id: "stmt-fail",
            status: { state: "FAILED", error: { error_code: "BAD_REQUEST", message: "warehouse stopped" } },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (method === "DELETE") return new Response(null, { status: 204 });
      throw new Error(`Unexpected ${method}`);
    }) as typeof globalThis.fetch;

    await expect(runSubmit(fakeFetch)).rejects.toThrow("warehouse stopped");
    expect(methods).toEqual(["PUT", "POST", "DELETE"]);
  });

  it("rejects non-HTTPS Databricks workspace URLs", async () => {
    const fakeFetch = (async () => {
      throw new Error("should not send credentials over HTTP");
    }) as typeof globalThis.fetch;

    const httpCreds = { ...CREDS, DATABRICKS_HOST: "http://dbc-test.cloud.databricks.com" };
    await expect(runSubmit(fakeFetch, httpCreds)).rejects.toThrow("https://");
    await expect(runPoll(fakeFetch, "stmt-1", httpCreds)).rejects.toThrow("https://");
  });

  it("percent-encodes special characters in volume paths for Files API upload and cleanup", async () => {
    const urls: Array<string> = [];
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? "GET";
      urls.push(`${method} ${url}`);
      if (method === "PUT" || method === "DELETE") return new Response(null, { status: 204 });
      if (method === "POST") {
        return new Response(
          JSON.stringify({
            statement_id: "stmt-enc",
            status: { state: "SUCCEEDED" },
            result: { data_array: [[JSON.stringify({ document: { elements: [{ type: "text", content: "ok" }] } })]] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      throw new Error(`Unexpected ${method}`);
    }) as typeof globalThis.fetch;

    await runSubmit(fakeFetch, { ...CREDS, DATABRICKS_VOLUME_PATH: "/Volumes/cat/sch/dir#1/sub?2" });
    expect(urls[0]).toContain("/api/2.0/fs/files/Volumes/cat/sch/dir%231/sub%3F2/parsejudge/");
    expect(urls[2]).toContain("/api/2.0/fs/files/Volumes/cat/sch/dir%231/sub%3F2/parsejudge/");
  });

  it("auto-discovers a SQL warehouse when DATABRICKS_WAREHOUSE_ID is omitted", async () => {
    let submittedWarehouse = "";
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? "GET";
      if (method === "GET" && url.endsWith("/api/2.0/sql/warehouses")) {
        return new Response(
          JSON.stringify({
            warehouses: [
              { id: "wh-running-classic", state: "RUNNING", warehouse_type: "CLASSIC" },
              { id: "wh-stopped-pro", state: "STOPPED", warehouse_type: "PRO" },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (method === "PUT" || method === "DELETE") return new Response(null, { status: 204 });
      if (method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { warehouse_id?: string };
        submittedWarehouse = body.warehouse_id ?? "";
        return new Response(
          JSON.stringify({
            statement_id: "stmt-auto",
            status: { state: "SUCCEEDED" },
            result: { data_array: [[JSON.stringify({ document: { elements: [{ type: "text", content: "auto" }] } })]] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      throw new Error(`Unexpected ${method} ${url}`);
    }) as typeof globalThis.fetch;

    const { DATABRICKS_WAREHOUSE_ID: _, ...threeFieldCreds } = CREDS;
    const result = await runSubmit(fakeFetch, threeFieldCreds);
    expect(result._tag).toBe("Done");
    expect(submittedWarehouse).toBe("wh-stopped-pro");
  });

  it("fails clearly when DATABRICKS_WAREHOUSE_ID is omitted and the workspace has no warehouses", async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ warehouses: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof globalThis.fetch;

    const { DATABRICKS_WAREHOUSE_ID: _, ...threeFieldCreds } = CREDS;
    await expect(runSubmit(fakeFetch, threeFieldCreds)).rejects.toThrow("no SQL warehouse");
  });
});
