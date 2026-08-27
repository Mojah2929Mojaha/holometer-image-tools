import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ignored = new Set([".git", "node_modules"]);

function filesUnder(directory) {
  const output = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (ignored.has(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) output.push(...filesUnder(absolute));
    else output.push(absolute);
  }
  return output;
}

const files = filesUnder(root);
const sourceFiles = files.filter((file) => /\.(?:html|js|css|mjs)$/.test(file) && !file.startsWith(path.join(root, "tests")));
const forbidden = /analytics_loader|G-ZLNPM3P42B|e9dbce1b-783d-4c8c-9b0f-7a9d17aad432|ca-pub-7895237390356646|adsbygoogle|brand_wordmark\.php|samples\/tiles|builtinSampleButton/;

for (const file of sourceFiles) {
  const source = fs.readFileSync(file, "utf8");
  assert.doesNotMatch(source, forbidden, `${path.relative(root, file)} contains site-only or excluded material`);
  assert.doesNotMatch(source, /AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, `${path.relative(root, file)} looks like it contains a secret`);
}

for (const file of files.filter((item) => /\.js$/.test(item))) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  assert.equal(result.status, 0, `${path.relative(root, file)} syntax error:\n${result.stderr}`);
}

for (const file of files.filter((item) => /index\.html$/.test(item))) {
  const html = fs.readFileSync(file, "utf8");
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(ids.length, new Set(ids).size, `${path.relative(root, file)} contains duplicate IDs`);
  for (const match of html.matchAll(/<(?:script|link)\b[^>]+(?:src|href)="([^"]+)"/g)) {
    const reference = match[1].split(/[?#]/)[0];
    if (!reference || /^(?:https?:)?\/\//.test(reference)) continue;
    assert.ok(!reference.startsWith("/"), `${path.relative(root, file)} uses site-root dependency ${reference}`);
    const target = path.resolve(path.dirname(file), reference);
    assert.ok(fs.existsSync(target), `${path.relative(root, file)} references missing ${reference}`);
  }
}

const media = files.filter((file) => /\.(?:avif|gif|jpe?g|png|webp|woff2?|ttf|otf)$/i.test(file));
assert.deepEqual(media, [], "the functionality repository must not include photos, generated sample images or fonts");

const mosaicSource = fs.readFileSync(path.join(root, "pixel-mosaic/pixel-mosaic.js"), "utf8");
assert.doesNotMatch(mosaicSource, /\bfetch\s*\(/, "the open-source mosaic must not fetch an omitted sample library");

console.log(`repository smoke checks: ok (${files.length} files)`);
