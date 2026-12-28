// Writes the lucide icons the phone uses into the asset catalog, from the same
// package the desktop draws them with: node ios/scripts/lucide-icons.mjs
import fs from "node:fs";
import path from "node:path";

const ICONS = [
  "archive", "check", "chevron-down", "chevron-right", "circle-plus", "clock", "eye", "file-text",
  "folder-plus", "gauge", "hand", "laptop", "message-circle-question", "message-square", "minus",
  "octagon-alert", "pin", "plus", "settings", "triangle-alert", "undo-2", "wrench", "x",
];
const root = path.resolve(import.meta.dirname, "../..");
const out = path.join(root, "ios/App/Assets.xcassets/Lucide");
const info = { author: "xcode", version: 1 };
const json = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
json(path.join(out, "Contents.json"), { info });
for (const name of ICONS) {
  const source = fs.readFileSync(path.join(root, `node_modules/lucide-react/dist/esm/icons/${name}.js`), "utf8");
  // The icon's own data: [["path", { d: "…", key: "…" }], …]
  const nodes = new Function(`return ${source.match(/createLucideIcon\("\w+", (\[[\s\S]*?\])\);/)[1]}`)();
  const body = nodes
    .map(([tag, { key, ...attrs }]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(" ")}/>`)
    .join("");
  const dir = path.join(out, `lucide-${name}.imageset`);
  fs.mkdirSync(dir);
  fs.writeFileSync(
    path.join(dir, `${name}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${body}</svg>\n`,
  );
  json(path.join(dir, "Contents.json"), {
    images: [{ filename: `${name}.svg`, idiom: "universal" }],
    info,
    properties: { "preserves-vector-representation": true, "template-rendering-intent": "template" },
  });
}
console.log(`${ICONS.length} icons`);
