import { mkdirSync, writeFileSync } from "node:fs";
const string = { type: "string", minLength: 1, maxLength: 200 };
const id = { ...string, pattern: "^c_[a-zA-Z0-9_-]+$" };
const integer = { type: "integer", minimum: 1, maximum: 2147483647 };
const ref = (name) => ({ $ref: name });
const list = (items, maxItems, minItems = 0) => ({
  type: "array",
  items,
  maxItems,
  minItems,
});
const object = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const choice = (values) => ({ type: "string", enum: values.split("|") });
const defs = {
  Transformation: object(
    {
      op: choice("trim|rename|exclude|deduplicate|drop-missing"),
      columnIds: list(id, 30),
      name: string,
    },
    ["op", "columnIds"],
  ),
  ColumnSchema: object({
    id,
    name: string,
    type: choice("number|date|boolean|category|text"),
    nullable: { type: "boolean" },
  }),
  Dataset: object(
    {
      schemaVersion: { const: 1 },
      title: string,
      columns: list(ref("ColumnSchema"), 30, 1),
      rows: list(
        {
          type: "object",
          additionalProperties: {
            type: ["string", "number", "boolean", "null"],
          },
        },
        10000,
        1,
      ),
      invalidCells: list(
        object({
          columnId: id,
          rows: list({ type: "integer", minimum: 0, maximum: 9999 }, 10000),
        }),
        30,
      ),
      preparation: object({
        sourceFingerprint: {
          type: "string",
          pattern: "^[a-f0-9]{64}$",
          maxLength: 64,
        },
        operations: list(ref("Transformation"), 100),
      }),
    },
    ["schemaVersion", "title", "columns", "rows"],
  ),
  Filter: object(
    {
      columnId: id,
      op: choice("in|contains|range|is-missing"),
      values: list({ type: ["string", "number", "boolean", "null"] }, 100),
      min: { type: ["number", "string", "null"] },
      max: { type: ["number", "string", "null"] },
    },
    ["columnId", "op"],
  ),
  Aggregation: object(
    { op: choice("count|sum|mean|median|min|max|stddev"), columnId: id },
    ["op"],
  ),
  ChartConfig: object(
    {
      type: choice("bar|line|scatter|histogram"),
      x: id,
      y: id,
      aggregation: ref("Aggregation"),
      title: string,
      unit: { type: "string", maxLength: 80 },
      series: id,
      bins: { type: "integer", minimum: 1, maximum: 50 },
      topN: { type: "integer", minimum: 1, maximum: 50 },
      other: { type: "boolean" },
      reduction: choice("none|sample"),
      period: choice("day|month|year"),
    },
    ["type", "x", "title"],
  ),
  Widget: object(
    {
      id: { ...string, pattern: "^w_[a-zA-Z0-9_-]+$" },
      kind: choice("chart|kpi|table|correlation"),
      chart: ref("ChartConfig"),
      aggregation: ref("Aggregation"),
      title: string,
      columns: list(id, 30, 1),
      unit: { type: "string", maxLength: 80 },
      width: choice("half|full"),
      description: { type: "string", maxLength: 1000 },
    },
    ["id", "kind", "title"],
  ),
  DashboardConfig: object(
    {
      configVersion: { const: 1 },
      title: string,
      datasetId: integer,
      datasetRevision: integer,
      widgets: list(ref("Widget"), 10, 1),
      filters: list(ref("Filter"), 20),
      description: { type: "string", maxLength: 2000 },
    },
    [
      "configVersion",
      "title",
      "datasetId",
      "datasetRevision",
      "widgets",
      "filters",
    ],
  ),
};
mkdirSync("plugin/datascope-wp/contracts", { recursive: true });
writeFileSync(
  "plugin/datascope-wp/contracts/schema.json",
  JSON.stringify(defs, null, 2) + "\n",
);
