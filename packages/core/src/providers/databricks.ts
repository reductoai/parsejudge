import { Effect, Option, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import { decodeBody, sendJson } from "../http.ts";
import { array, decodeJson, isRecord, joinNonEmpty, record, string } from "../json.ts";
import {
  type Credentials,
  credential,
  done,
  failure,
  jobFailure,
  type ParseOutput,
  type ProviderAdapter,
  pending,
} from "../provider.ts";

const ID = "databricks";
const DEFAULT_WAIT_TIMEOUT = "50s";
const RUNNING = new Set(["PENDING", "RUNNING"]);
const HEADING_PREFIX: Readonly<Record<string, string>> = {
  title: "# ",
  section_header: "## ",
};

const StatementError = Schema.Struct({
  error_code: Schema.optional(Schema.NullOr(Schema.String)),
  message: Schema.optional(Schema.NullOr(Schema.String)),
});

const StatementStatus = Schema.Struct({
  state: Schema.String,
  error: Schema.optional(Schema.NullOr(StatementError)),
});

const StatementResult = Schema.Struct({
  data_array: Schema.optional(Schema.NullOr(Schema.Array(Schema.Array(Schema.NullOr(Schema.String))))),
});

const StatementResponse = Schema.Struct({
  statement_id: Schema.optional(Schema.String),
  status: StatementStatus,
  result: Schema.optional(Schema.NullOr(StatementResult)),
});

const Warehouse = Schema.Struct({
  id: Schema.optional(Schema.String),
  state: Schema.optional(Schema.String),
  warehouse_type: Schema.optional(Schema.String),
  enable_serverless_compute: Schema.optional(Schema.Boolean),
});

const WarehousesResponse = Schema.Struct({
  warehouses: Schema.optional(Schema.Array(Warehouse)),
});

const JobRef = Schema.Struct({
  statementId: Schema.String,
  stagedPath: Schema.String,
});

interface DatabricksSettings {
  readonly host: string;
  readonly token: string;
  readonly volumePath: string;
  readonly warehouseId: string;
}

const normalizeHost = (rawHost: string) =>
  Effect.gen(function* () {
    const host = rawHost.replace(/\/+$/, "");
    if (!host.startsWith("https://")) {
      return yield* failure(ID, "DATABRICKS_HOST must use https://");
    }
    return host;
  });

const pickWarehouseId = (warehouses: ReadonlyArray<typeof Warehouse.Type>): string | undefined => {
  const valid = warehouses.filter((w): w is typeof Warehouse.Type & { readonly id: string } => Boolean(w.id));
  const isPreferred = (w: typeof Warehouse.Type) =>
    w.enable_serverless_compute === true || w.warehouse_type?.toUpperCase() === "PRO";
  const isRunning = (w: typeof Warehouse.Type) => w.state?.toUpperCase() === "RUNNING";
  return (
    valid.find((w) => isRunning(w) && isPreferred(w))?.id ??
    valid.find(isRunning)?.id ??
    valid.find(isPreferred)?.id ??
    valid[0]?.id
  );
};

const discoverWarehouseId = (host: string, token: string) =>
  Effect.gen(function* () {
    const response = yield* sendJson(
      ID,
      HttpClientRequest.get(`${host}/api/2.0/sql/warehouses`).pipe(HttpClientRequest.bearerToken(token)),
    );
    const body = yield* decodeBody(ID, WarehousesResponse, response.body);
    const id = pickWarehouseId(body.warehouses ?? []);
    if (id === undefined) {
      return yield* failure(ID, "no SQL warehouse in the Databricks workspace; set DATABRICKS_WAREHOUSE_ID");
    }
    return id;
  });

const settingsFrom = (credentials: Credentials, configWarehouseId?: string) =>
  Effect.gen(function* () {
    const host = yield* normalizeHost(yield* credential(ID, credentials, "DATABRICKS_HOST"));
    const token = yield* credential(ID, credentials, "DATABRICKS_TOKEN");
    const rawVolumePath = yield* credential(ID, credentials, "DATABRICKS_VOLUME_PATH");
    const configured = configWarehouseId?.trim() || credentials.DATABRICKS_WAREHOUSE_ID?.trim();
    const warehouseId = configured && configured.length > 0 ? configured : yield* discoverWarehouseId(host, token);
    const volumePath = rawVolumePath.replace(/\/+$/, "");
    return { host, token, volumePath, warehouseId } satisfies DatabricksSettings;
  });

const readOptions = (config: Readonly<Record<string, unknown>>): Readonly<Record<string, string>> => {
  if (!isRecord(config.options)) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(config.options)) {
    if (value !== undefined && value !== null) result[key] = String(value);
  }
  return result;
};

export const sqlLiteral = (value: string): string => value.replaceAll("\\", "\\\\").replaceAll("'", "\\'");

const globLiteral = (value: string): string => value.replace(/[\\*?[\]{}]/g, "\\$&");

export const databricksStatement = (volumeFile: string, options: Readonly<Record<string, string>>): string => {
  const entries = Object.entries(options).sort(([a], [b]) => a.localeCompare(b));
  const pairs = entries.map(([key, value]) => `'${sqlLiteral(key)}', '${sqlLiteral(value)}'`).join(", ");
  const call = pairs.length > 0 ? `ai_parse_document(content, map(${pairs}))` : "ai_parse_document(content)";
  return `SELECT to_json(${call}) AS parsed FROM read_files('${sqlLiteral(globLiteral(volumeFile))}', format => 'binaryFile')`;
};

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: "\u00a0",
  quot: '"',
};

const unescapeHtml = (text: string): string =>
  text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isNaN(code) ? match : String.fromCodePoint(code);
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isNaN(code) ? match : String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[entity] ?? match;
  });

const elementMarkdown = (element: Readonly<Record<string, unknown>>): string => {
  const kind = string(element.type) ?? "text";
  const content = (string(element.content) ?? "").trim();
  if (kind === "table") {
    return content.startsWith("&lt;") ? unescapeHtml(content) : content;
  }
  if (kind === "figure") {
    const description = (string(element.description) ?? "").trim();
    return content || (description.length > 0 ? `![${description}]()` : "");
  }
  return content.length > 0 ? `${HEADING_PREFIX[kind] ?? ""}${content}` : "";
};

/** Formats Databricks `ai_parse_document` v2.0 `document.elements` as Markdown (tables arrive as HTML). */
export const databricksMarkdown = (raw: unknown): string =>
  joinNonEmpty(
    array(record(record(raw).document).elements)
      .filter(isRecord)
      .map(elementMarkdown),
  );

const formatStatementError = (status: typeof StatementStatus.Type): string | undefined => {
  const err = status.error;
  if (err === undefined || err === null) return undefined;
  const text = `${err.error_code ?? ""} ${err.message ?? ""}`.trim();
  return text.length > 0 ? text.slice(0, 500) : undefined;
};

const filesApiUrl = (host: string, stagedPath: string): string => {
  const encodedPath = stagedPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${host}/api/2.0/fs/files${encodedPath}`;
};

const deleteStagedFile = (host: string, token: string, stagedPath: string) =>
  sendJson(ID, HttpClientRequest.delete(filesApiUrl(host, stagedPath)).pipe(HttpClientRequest.bearerToken(token))).pipe(
    Effect.ignore,
  );

const parseStatementOutput = (statementId: string, statement: typeof StatementResponse.Type) =>
  Effect.gen(function* () {
    const row = statement.result?.data_array?.[0]?.[0];
    if (row === undefined || row === null) {
      return yield* failure(ID, `statement ${statementId} returned no parsed row`);
    }
    const raw = yield* decodeJson(row).pipe(Effect.mapError(() => failure(ID, `statement ${statementId} returned invalid JSON`)));
    const errorStatus = record(raw).error_status;
    if (errorStatus !== undefined && errorStatus !== null && errorStatus !== "") {
      return yield* failure(
        ID,
        `statement ${statementId}: ai_parse_document error_status: ${JSON.stringify(errorStatus).slice(0, 300)}`,
      );
    }
    return { markdown: databricksMarkdown(raw), raw } satisfies ParseOutput;
  });

const parseJobRef = (job: string) =>
  Schema.decodeUnknownEffect(Schema.fromJsonString(JobRef))(job).pipe(
    Effect.map((parsed): { readonly statementId: string; readonly stagedPath?: string } => parsed),
    Effect.orElseSucceed((): { readonly statementId: string; readonly stagedPath?: string } => ({ statementId: job })),
  );

/**
 * Databricks `ai_parse_document` via Unity Catalog Files API + SQL Statement Execution API.
 * Stages each page PNG in `DATABRICKS_VOLUME_PATH`, runs one `SELECT to_json(ai_parse_document(...))` statement
 * on `DATABRICKS_WAREHOUSE_ID`, polls when the 50s inline wait times out, and deletes the staged file on completion.
 */
export const databricks: ProviderAdapter = {
  id: ID,
  credentialKeys: ["DATABRICKS_HOST", "DATABRICKS_TOKEN", "DATABRICKS_VOLUME_PATH"],
  maxConcurrency: 8,
  submit: Effect.fn("databricks.submit")(function* (page, config, credentials) {
    const settings = yield* settingsFrom(credentials, string(config.warehouseId));
    const stagedPath = `${settings.volumePath}/parsejudge/${crypto.randomUUID()}.png`;
    const bytes = yield* page.image;
    yield* sendJson(
      ID,
      HttpClientRequest.put(`${filesApiUrl(settings.host, stagedPath)}?overwrite=true`).pipe(
        HttpClientRequest.bearerToken(settings.token),
        HttpClientRequest.bodyUint8Array(bytes, "application/octet-stream"),
      ),
    );
    const response = yield* sendJson(
      ID,
      HttpClientRequest.post(`${settings.host}/api/2.0/sql/statements`).pipe(
        HttpClientRequest.bearerToken(settings.token),
        HttpClientRequest.bodyJsonUnsafe({
          warehouse_id: settings.warehouseId,
          statement: databricksStatement(stagedPath, readOptions(config)),
          wait_timeout: DEFAULT_WAIT_TIMEOUT,
          on_wait_timeout: "CONTINUE",
          disposition: "INLINE",
          format: "JSON_ARRAY",
        }),
      ),
    ).pipe(Effect.tapError(() => deleteStagedFile(settings.host, settings.token, stagedPath)));
    const statement = yield* decodeBody(ID, StatementResponse, response.body).pipe(
      Effect.tapError(() => deleteStagedFile(settings.host, settings.token, stagedPath)),
    );
    const statementId = statement.statement_id;
    if (statementId === undefined || statementId.length === 0) {
      yield* deleteStagedFile(settings.host, settings.token, stagedPath);
      return yield* failure(ID, "statement response has no statement_id", true);
    }
    if (RUNNING.has(statement.status.state)) {
      return pending(JSON.stringify({ statementId, stagedPath }));
    }
    yield* deleteStagedFile(settings.host, settings.token, stagedPath);
    if (statement.status.state !== "SUCCEEDED") {
      return yield* jobFailure(ID, statement.status.state, formatStatementError(statement.status));
    }
    return done(yield* parseStatementOutput(statementId, statement));
  }),
  poll: Effect.fn("databricks.poll")(function* (job, credentials) {
    const host = yield* normalizeHost(yield* credential(ID, credentials, "DATABRICKS_HOST"));
    const token = yield* credential(ID, credentials, "DATABRICKS_TOKEN");
    const { statementId, stagedPath } = yield* parseJobRef(job);
    const response = yield* sendJson(
      ID,
      HttpClientRequest.get(`${host}/api/2.0/sql/statements/${encodeURIComponent(statementId)}`).pipe(
        HttpClientRequest.bearerToken(token),
      ),
    );
    const statement = yield* decodeBody(ID, StatementResponse, response.body);
    if (RUNNING.has(statement.status.state)) return Option.none<ParseOutput>();
    if (stagedPath !== undefined) {
      yield* deleteStagedFile(host, token, stagedPath);
    }
    if (statement.status.state !== "SUCCEEDED") {
      return yield* jobFailure(ID, statement.status.state, formatStatementError(statement.status));
    }
    return Option.some(yield* parseStatementOutput(statementId, statement));
  }),
};
