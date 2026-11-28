import "./env";
import { readFile } from "node:fs/promises";
import { liveProvider } from "../lib/analysis";

async function main() {
  const jpeg = await readFile(process.argv[2] ?? "public/demo-evidence.jpg");
  if (!(jpeg[0] === 255 && jpeg[1] === 216 && jpeg.at(-2) === 255 && jpeg.at(-1) === 217)) {
    throw new Error("Provide a JPEG file as the optional argument.");
  }
  const provider = liveProvider({ ...process.env, AI_PROVIDER: "ollama", CIVICSCAN_ANALYSIS_ENABLED: "true" });
  const health = await provider.health();
  const analysis = await provider.analyze(jpeg);
  console.log(JSON.stringify({ health, analysis }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Ollama smoke test failed.");
  process.exitCode = 1;
});
