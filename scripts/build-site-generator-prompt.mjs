// Build the runtime prompt modules from prompts/*.md.
// Edge functions cannot read repo files at runtime, so each prompt lives in a
// generated module next to the other shared website modules.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const prompts = [
  {
    source: resolve("prompts/site-generator.md"),
    target: resolve("supabase/functions/_shared/jd-site-design-prompt.mjs"),
    name: "SITE_GENERATOR_PROMPT",
  },
  {
    source: resolve("prompts/element-edit.md"),
    target: resolve("supabase/functions/_shared/jd-element-edit-prompt.mjs"),
    name: "ELEMENT_EDIT_PROMPT",
  },
];

for (const { source, target, name } of prompts) {
  const prompt = readFileSync(source, "utf8");
  writeFileSync(
    target,
    `// Generated from ${source.slice(source.lastIndexOf("prompts")).replace(/\\/g, "/")} by scripts/build-site-generator-prompt.mjs. Do not edit by hand.\nexport const ${name} = ${JSON.stringify(prompt)};\n`,
  );
  console.log(`Wrote ${target} (${prompt.length} chars)`);
}
