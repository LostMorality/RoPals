// Runs every part at the same time and fails if any part fails.
const { spawn } = require("node:child_process");
const { cert } = require("./fake-roblox.js");
const parts = process.argv.length > 2 ? process.argv.slice(2) : require("./parts.json");
cert();

const run = (part) =>
  new Promise((resolve) => {
    let text = "";
    const script = part === "firefox" ? "firefox.js" : "run.js";
    const child = spawn(process.execPath, [`${__dirname}/${script}`, part], { timeout: 240_000 });
    child.stdout.on("data", (d) => (text += d));
    child.stderr.on("data", (d) => (text += d));
    child.on("close", (code) => resolve({ code, text }));
  });

Promise.all(parts.map(run)).then((results) => {
  console.log(results.map((r) => r.text.trim()).join("\n\n"));
  const bad = results.filter((r) => r.code !== 0).length;
  console.log(bad ? `\n${bad} of ${parts.length} parts failed` : `\nAll ${parts.length} parts passed`);
  process.exitCode = bad ? 1 : 0;
});
