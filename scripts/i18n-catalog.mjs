import { readFile, writeFile, readdir, mkdir } from "node:fs/promises";
import { parse } from "@babel/parser";
import traverseModule from "@babel/traverse";
const traverse = traverseModule.default ?? traverseModule;
const messages = new Set();
for (const name of await readdir("frontend")) {
  if (!/\.tsx?$/.test(name) || name === "i18n.ts") continue;
  const ast = parse(await readFile("frontend/" + name, "utf8"), {
    sourceType: "module",
    plugins: ["typescript", "jsx"],
  });
  traverse(ast, {
    CallExpression(p) {
      if (
        ["t", "format", "__"].includes(p.node.callee.name) &&
        p.node.arguments[0]?.type === "StringLiteral"
      )
        messages.add(p.node.arguments[0].value);
    },
  });
}
// PHP validation messages use central translation helpers; include their literals.
for (const name of await readdir("plugin/datascope-wp/includes")) {
  if (!name.endsWith(".php")) continue;
  const source = await readFile("plugin/datascope-wp/includes/" + name, "utf8");
  for (const match of source.matchAll(/'((?:[^'\\]|\\.)*)'/g)) {
    const value = match[1].replace(/\\'/g, "'").replace(/\\\\/g, "\\");
    if (/[А-Яа-яЃѓЌќЉљЊњЏџ]/u.test(value) && !/[<>]/.test(value))
      messages.add(value);
  }
  for (const match of source.matchAll(
    /(?:__|esc_html__|esc_attr__)\('([^']*)'/g,
  ))
    messages.add(match[1]);
  for (const match of source.matchAll(
    /(?:self|Store)::error\('[^']*',\s*'([^']*)'/g,
  ))
    messages.add(match[1]);
  if (name === "Contracts.php")
    for (const match of source.matchAll(/\$add\([^;]*?,\s*'([^']*)'\)/g))
      messages.add(match[1]);
}
const sorted = [...messages].sort();
await mkdir("plugin/datascope-wp/languages", { recursive: true });
await writeFile(
  "plugin/datascope-wp/languages/messages.json",
  JSON.stringify(sorted, null, 2) + "\n",
);
await writeFile(
  "plugin/datascope-wp/languages/datascope-wp.pot",
  'msgid ""\nmsgstr ""\n"Content-Type: text/plain; charset=UTF-8\\n"\n"X-Domain: datascope-wp\\n"\n\n' +
    sorted
      .map((s) => "msgid " + JSON.stringify(s) + '\nmsgstr ""\n')
      .join("\n"),
);
console.log(`Extracted ${sorted.length} UI messages.`);
for (const language of ["en", "mk"]) {
  const catalog = JSON.parse(
    await readFile(`plugin/datascope-wp/languages/${language}.json`, "utf8"),
  );
  for (const message of sorted) {
    if (typeof catalog[message] !== "string" || !catalog[message])
      throw Error(`Missing ${language} translation: ${message}`);
    const placeholders = (s) =>
      (s.match(/%\d+\$[sdf]/g) || []).sort().join(",");
    if (placeholders(message) !== placeholders(catalog[message]))
      throw Error(`Placeholder mismatch (${language}): ${message}`);
    if (language === "en" && /[\u0400-\u04ff]/.test(catalog[message]))
      throw Error(`Untranslated English message: ${message}`);
  }
}
