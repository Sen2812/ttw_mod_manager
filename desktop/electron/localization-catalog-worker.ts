import { parentPort } from "node:worker_threads";
import { LocalizationCatalog } from "../../core/src/translation/localization-catalog";

const catalog = new LocalizationCatalog();
const port = parentPort;
port?.on("message", ({ id, paths }: { id: number; paths: string[] }) => {
  port.postMessage({ id, ...catalog.scan(paths) });
});
