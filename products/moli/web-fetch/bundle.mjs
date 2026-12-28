// Emit a portable, readable shell installer. Only runtime files leave this directory.
import { readFileSync } from 'node:fs';

console.log(`#!/bin/sh
set -eu
work=$(mktemp -d)
trap 'rm -f "$work/install.sh" "$work/setup.mjs" "$work/server.mjs"; rmdir "$work"' EXIT`);
for (const name of ['server.mjs','setup.mjs','install.sh']) {
  const content = readFileSync(new URL(name,import.meta.url),'utf8');
  if (content.split('\n').includes('MOLI_END')) throw new Error('Unexpected delimiter');
  console.log(`cat > "$work/${name}" <<'MOLI_END'\n${content}\nMOLI_END`);
}
console.log('sh "$work/install.sh" "$@"');
