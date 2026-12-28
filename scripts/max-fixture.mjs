import { mkdir, writeFile } from "node:fs/promises";
const headers = [
  "Category",
  "Date",
  "X",
  "Y",
  ...Array.from({ length: 26 }, (_, i) => `Measure${i + 1}`),
];
const rows = Array.from({ length: 10000 }, (_, i) => [
  `Category ${i % 60}`,
  new Date(Date.UTC(2000, 0, i + 1)).toISOString().slice(0, 10),
  i,
  i * 2 - 100,
  ...Array.from({ length: 26 }, (_, j) => (i + j) % 1000),
]);
await mkdir(".local/fixtures", { recursive: true });
await writeFile(
  ".local/fixtures/maximum.csv",
  [headers, ...rows].map((r) => r.join(",")).join("\n"),
);
console.log(
  ".local/fixtures/maximum.csv: 10000 rows / 30 columns; X sum=49995000, Y sum=98990000.",
);
