import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// CodeMirror loads only with the editor (U28 part 2, owner's choice 2026-11-29): no file outside
// this folder imports it, ListEditor.tsx or extensions.ts directly; screens use LazyListEditor,
// which imports ListEditor only when it's first shown.

const HERE = "app/recipes/listEditor";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Every `import … from "…"` and `export … from "…"` (not `import("…")`, which is lazy). */
const staticImports = (source: string) =>
  [...source.matchAll(/^\s*(?:import|export)\s[^;]*?\sfrom\s+["']([^"']+)["']/gms)]
    .filter((m) => !/^\s*(?:import|export)\s+type\s/.test(m[0]))
    .map((m) => m[1]!);

describe("the editor's box is loaded lazily", () => {
  it("only listEditor's own files import CodeMirror, ListEditor or extensions", () => {
    const offending: string[] = [];
    for (const file of [...files("app"), ...files("shared")]) {
      if (file.startsWith(HERE)) continue;
      for (const from of staticImports(readFileSync(file, "utf8"))) {
        if (/^@codemirror\//.test(from) || /listEditor\/(ListEditor|extensions)$/.test(from)) {
          offending.push(`${file}: ${from}`);
        }
      }
    }
    expect(offending).toEqual([]);
  });

  it("LazyListEditor imports ListEditor only when it's shown", () => {
    const lazy = readFileSync(join(HERE, "LazyListEditor.tsx"), "utf8");
    expect(staticImports(lazy)).not.toContain("./ListEditor");
    expect(lazy).toMatch(/import\("\.\/ListEditor"\)/);
    // Nothing else in the folder that a screen imports brings CodeMirror with it.
    for (const name of ["lineLooks.ts", "linkFinder.ts", "textHistory.ts"]) {
      const imports = staticImports(readFileSync(join(HERE, name), "utf8"));
      expect(imports.filter((f) => /codemirror|ListEditor|extensions/.test(f))).toEqual([]);
    }
  });
});
