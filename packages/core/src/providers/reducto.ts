import { Effect, Option, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import { decodeBody, sendJson } from "../http.ts";
import { joinNonEmpty, number, record } from "../json.ts";
import { credential, jobFailure, type ParseOutput, type ProviderAdapter, pending } from "../provider.ts";

const BASE_URL = "https://platform.reducto.ai";
const CREDIT_USD = 0.015;
const RUNNING = new Set(["Idle", "Pending", "InProgress", "Completing"]);

const Created = Schema.Struct({ job_id: Schema.String });
const Job = Schema.Struct({ status: Schema.String, reason: Schema.optional(Schema.NullOr(Schema.String)) });
const Chunks = Schema.Array(Schema.Struct({ content: Schema.String }));
/** A large result comes back as a URL to the chunks instead of the chunks. */
const Parsed = Schema.Struct({
  result: Schema.Union([Schema.Struct({ type: Schema.Literal("url"), url: Schema.String }), Schema.Struct({ chunks: Chunks })]),
});

const request = (key: string, req: HttpClientRequest.HttpClientRequest) => req.pipe(HttpClientRequest.bearerToken(key));

const output = Effect.fn("reducto.output")(function* (raw: unknown) {
  const { result } = yield* decodeBody("reducto", Parsed, raw);
  let resolvedRaw = raw;
  let chunks: ReadonlyArray<{ readonly content: string }>;
  if ("url" in result) {
    const fetched = (yield* sendJson("reducto", HttpClientRequest.get(result.url))).body;
    chunks = yield* decodeBody("reducto", Chunks, fetched);
    resolvedRaw = { ...record(raw), result: { type: "full", chunks: fetched } };
  } else {
    chunks = result.chunks;
  }
  const credits = number(record(record(raw).usage).credits);
  return {
    markdown: joinNonEmpty(chunks.map((chunk) => chunk.content)),
    raw: resolvedRaw,
    ...(credits === undefined ? {} : { reportedCost: { usd: credits * CREDIT_USD, source: "provider" } }),
  } satisfies ParseOutput;
});

export const reducto: ProviderAdapter = {
  id: "reducto",
  credentialKeys: ["REDUCTO_API_KEY"],
  submit: Effect.fn("reducto.submit")(function* (page, config, credentials) {
    const key = yield* credential("reducto", credentials, "REDUCTO_API_KEY");
    const response = yield* sendJson(
      "reducto",
      request(key, HttpClientRequest.post(`${BASE_URL}/parse_async`)).pipe(
        HttpClientRequest.bodyJsonUnsafe({ ...config, input: page.imageUrl }),
      ),
    );
    return pending((yield* decodeBody("reducto", Created, response.body)).job_id);
  }),
  poll: Effect.fn("reducto.poll")(function* (job, credentials) {
    const key = yield* credential("reducto", credentials, "REDUCTO_API_KEY");
    const response = yield* sendJson("reducto", request(key, HttpClientRequest.get(`${BASE_URL}/job/${job}`)));
    const { status, reason } = yield* decodeBody("reducto", Job, response.body);
    if (RUNNING.has(status)) return Option.none();
    if (status !== "Completed") return yield* jobFailure("reducto", status, reason);
    return Option.some(yield* output(record(response.body).result));
  }),
};
