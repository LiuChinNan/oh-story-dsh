/**
 * 把具現書裡由工具寫出的 tracking 檔案 copy 回 fixture（overlay）。
 * 底册自己的檔案不 copy（fixture 只存 overlay 差異）。
 */
import { readFileSync, readdirSync, statSync, copyFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
const [fixture, materialized] = process.argv.slice(2).map((x) => resolve(x));
const base = join(dirname(fixture), JSON.parse(readFileSync(join(fixture, "overlay.json"), "utf8")).base);
let copied = 0, skipped = 0;
const walk = (dir, rel) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const r = rel ? join(rel, name) : name;
    if (statSync(p).isDirectory()) { walk(p, r); continue; }
    if (!/\.(md|json)$/.test(name)) continue;
    if (!existsSync(join(fixture, r))) {
      if (existsSync(join(base, r))) { skipped++; continue; }
    }
    if (existsSync(join(base, r)) && !existsSync(join(fixture, r))) { skipped++; continue; }
    const target = join(fixture, r);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(p, target);
    copied++;
  }
};
walk(join(materialized, "tracking"), "tracking");
console.log("copy back", copied, "檔案；略過底册檔案", skipped);
