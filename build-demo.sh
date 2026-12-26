#!/usr/bin/env bash
# Puts the browser-only demo into one folder that any static host can serve: ./build-demo.sh [folder]
set -euo pipefail
cd "$(dirname "$0")"
out=${1:-demo}
mkdir -p "$out"/shared "$out"/vendor "$out"/three
cp -r public/. "$out"/
cp src/{app,engine,agent,graph,models,tools,cron,seed,simulated,db}.js "$out"/shared/
cp node_modules/htm/preact/standalone.module.js "$out"/vendor/
cp node_modules/three/build/three.{module,core}.js "$out"/three/
# Node instead of sed -i, which differs between Linux and macOS.
node -e '
  const fs = require("fs"), [file] = process.argv.slice(1), html = fs.readFileSync(file, "utf8");
  const out = html.replace("<script type=\"module\"", "<script>window.SIGNALBOX_DEMO = true</script>\n$&");
  if (out === html) throw new Error("index.html has no module script to start the demo from");
  fs.writeFileSync(file, out);
' "$out"/index.html
