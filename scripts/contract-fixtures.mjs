import { mkdirSync, writeFileSync } from "node:fs";
const dataset = {
  schemaVersion: 1,
  title: "Локални формати",
  columns: [
    { id: "c_id", name: "Код", type: "text", nullable: false },
    { id: "c_value", name: "Износ", type: "number", nullable: true },
    { id: "c_date", name: "Датум", type: "date", nullable: true },
    { id: "c_bool", name: "Активен", type: "boolean", nullable: true },
  ],
  rows: [
    { c_id: "00123", c_value: 1234.56, c_date: "2024-02-01", c_bool: true },
    { c_id: "00456", c_value: null, c_date: null, c_bool: false },
  ],
};
const aggregation = { op: "sum", columnId: "c_value" };
const chart = { type: "bar", x: "c_id", aggregation, title: "Износ" };
const widget = { id: "w_chart", kind: "chart", title: "Износ", chart };
const filter = { columnId: "c_value", op: "range", min: 0, max: 1500 };
const dashboard = {
  configVersion: 1,
  title: "Преглед",
  datasetId: 1,
  datasetRevision: 1,
  widgets: [widget],
  filters: [filter],
};
const cases = [];
const add = (name, kind, value, valid) =>
  cases.push({ name, kind, value, valid });
for (const [kind, value] of Object.entries({
  ColumnSchema: dataset.columns[0],
  Dataset: dataset,
  Filter: filter,
  Aggregation: aggregation,
  ChartConfig: chart,
  Widget: widget,
  DashboardConfig: dashboard,
})) {
  add(`${kind} valid`, kind, value, true);
  add(`${kind} unknown field`, kind, { ...value, unexpected: true }, false);
}
add(
  "unknown column type",
  "ColumnSchema",
  { ...dataset.columns[0], type: "money" },
  false,
);
add(
  "invalid reference",
  "DashboardConfig",
  {
    ...dashboard,
    widgets: [{ ...widget, chart: { ...chart, x: "c_missing" } }],
  },
  false,
);
add("rename keeps reference", "DashboardConfig", dashboard, true);
add("missing aggregation column", "Aggregation", { op: "sum" }, false);
add(
  "numeric operation on text",
  "Aggregation",
  { op: "mean", columnId: "c_id" },
  false,
);
add(
  "unknown filter column",
  "Filter",
  { ...filter, columnId: "c_missing" },
  false,
);
add("invalid filter interval", "Filter", { ...filter, min: 2, max: 1 }, false);
add(
  "date invalid leap day",
  "Dataset",
  { ...dataset, rows: [{ ...dataset.rows[0], c_date: "2023-02-29" }] },
  false,
);
add("unknown version", "Dataset", { ...dataset, schemaVersion: 99 }, false);
add(
  "missing row key",
  "Dataset",
  { ...dataset, rows: [{ c_id: "00123" }] },
  false,
);
add(
  "null prohibited",
  "Dataset",
  { ...dataset, rows: [{ ...dataset.rows[0], c_id: null }] },
  false,
);
add(
  "numeric string rejected",
  "Dataset",
  { ...dataset, rows: [{ ...dataset.rows[0], c_value: "1234.56" }] },
  false,
);
add(
  "duplicate IDs",
  "Dataset",
  { ...dataset, columns: [dataset.columns[0], dataset.columns[0]] },
  false,
);
add(
  "missing chart",
  "Widget",
  { id: "w_one", kind: "chart", title: "Test" },
  false,
);
add("line text axis", "ChartConfig", { ...chart, type: "line" }, false);
add(
  "scatter missing y",
  "ChartConfig",
  { type: "scatter", x: "c_value", title: "Test" },
  false,
);
add(
  "duplicate widgets",
  "DashboardConfig",
  { ...dashboard, widgets: [widget, widget] },
  false,
);
add(
  "unused invalid y reference",
  "ChartConfig",
  { ...chart, y: "c_missing" },
  false,
);
add(
  "table cannot hide chart config",
  "Widget",
  { ...widget, kind: "table" },
  false,
);
add("range cannot hide values", "Filter", { ...filter, values: [1] }, false);
mkdirSync("fixtures/contracts", { recursive: true });
const prepared = {
  ...dataset,
  invalidCells: [{ columnId: "c_value", rows: [1] }],
  preparation: {
    sourceFingerprint: "a".repeat(64),
    operations: [{ op: "trim", columnIds: ["c_id"] }],
  },
};
add("preparation and conversion provenance", "Dataset", prepared, true);
add(
  "out of range invalid cell",
  "Dataset",
  { ...prepared, invalidCells: [{ columnId: "c_value", rows: [9999] }] },
  false,
);
add(
  "invalid marker on nonnull cell",
  "Dataset",
  { ...prepared, invalidCells: [{ columnId: "c_value", rows: [0] }] },
  false,
);
add(
  "duplicate invalid markers",
  "Dataset",
  { ...prepared, invalidCells: [{ columnId: "c_value", rows: [1, 1] }] },
  false,
);
add(
  "malformed preparation operation",
  "Dataset",
  {
    ...prepared,
    preparation: {
      ...prepared.preparation,
      operations: [{ op: "drop-missing", columnIds: [] }],
    },
  },
  false,
);
add(
  "rename needs name",
  "Dataset",
  {
    ...prepared,
    preparation: {
      ...prepared.preparation,
      operations: [{ op: "rename", columnIds: ["c_id"] }],
    },
  },
  false,
);
add(
  "fingerprint format",
  "Dataset",
  {
    ...prepared,
    preparation: { ...prepared.preparation, sourceFingerprint: "bad" },
  },
  false,
);
add('chart series top N settings','ChartConfig',{...chart,series:'c_bool',topN:5,other:true,reduction:'none'},true);
add('histogram settings','ChartConfig',{type:'histogram',x:'c_value',title:'Bins',bins:10},true);
add('histogram invalid bins','ChartConfig',{type:'histogram',x:'c_value',title:'Bins',bins:0},false);
add('scatter cannot carry series','ChartConfig',{type:'scatter',x:'c_value',y:'c_value',title:'Scatter',series:'c_bool'},false);
add('Other requires top N','ChartConfig',{...chart,other:true},false);
add('correlation requires numeric columns','Widget',{id:'w_corr',kind:'correlation',title:'Correlation',columns:['c_id','c_value']},false);
add('widget layout and description','Widget',{...widget,width:'half',description:'Опис',unit:'EUR'},true);
add('dashboard ten unique widgets','DashboardConfig',{...dashboard,description:'Целосна табла',widgets:Array.from({length:10},(_,i)=>({...widget,id:'w_'+i,width:i%2?'half':'full'}))},true);
writeFileSync(
  "fixtures/contracts/cases.json",
  JSON.stringify({ dataset, dashboard, cases }, null, 2) + "\n",
);
