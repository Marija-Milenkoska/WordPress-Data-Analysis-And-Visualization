import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
const tools = {
  phpcs: "4b010cd21d8bc8a17e2504792e3c77ef8259126f24caf7eafe7eddef1fa871e9",
  phpcbf: "0b3b8c5571543e94452f6edec0d7e924b287a64c13b73d8dcf3d25f0ee004948",
};
await mkdir(".local/tools", { recursive: true });
for (const [name, hash] of Object.entries(tools)) {
  const path = `.local/tools/${name}.phar`;
  let bytes;
  try {
    bytes = await readFile(path);
  } catch {
    const response = await fetch(
      `https://github.com/PHPCSStandards/PHP_CodeSniffer/releases/download/4.0.4/${name}.phar`,
    );
    if (!response.ok) throw Error("PHPCS download " + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  if (createHash("sha256").update(bytes).digest("hex") !== hash)
    throw Error("PHPCS checksum mismatch");
  await writeFile(path, bytes);
}
console.log("PHP_CodeSniffer 4.0.4: verified SHA-256");
