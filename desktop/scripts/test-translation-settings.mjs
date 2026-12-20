import electron from "electron";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const { buildPfh5Pack, encodeLoc, parseLoc, withPack } = require("../../core/dist");
const entry = new URL("../dist-electron/main.js", import.meta.url).href;
const root = fileURLToPath(new URL("..", import.meta.url));
const dir = await mkdtemp(join(tmpdir(), "ttw-translation-settings-"));
const profile = join(dir, "profile");
const pack = join(dir, "fixture.pack");
const outputPack = join(dir, "fixture-translation.pack");
const locPath = "text/units.loc";
const apiKey = "fixture-key";
const model = "deepseek-flash";
const row = { key: "unit_name", text: "Doombull", tooltip: false };

function verifyInRenderer(input) {
  return (async () => {
    const assert = (condition, message) => { if (!condition) throw new Error(message); };
    const settings = await window.api.getTranslationSettings();
    assert(!("apiKey" in settings) && !("encryptedKey" in settings), "Key material must stay in the main process");
    if (input.stage === "save") {
      assert(!settings.hasApiKey && !settings.model, "Fresh profiles should start without a key or model");
      const saved = await window.api.saveTranslationSettings({ ...settings, apiKey: input.apiKey });
      assert(saved.ok && saved.hasApiKey, "The API key should save without a model");
    } else {
      assert(settings.hasApiKey && settings.model === (input.stage === "select" ? "" : input.model), "Saved settings should reload after restart");
      const listed = await window.api.listTranslationModels(settings);
      assert(listed.ok && listed.models.includes(input.model), "Model discovery should use the saved credential");
      if (input.stage === "select") {
        const saved = await window.api.saveTranslationSettings({ ...settings, model: input.model });
        assert(saved.ok && saved.hasApiKey, "Saving a model should retain the key");
      } else {
        const workspace = await window.api.openTranslationWorkspace(input.pack);
        assert(workspace.ok && workspace.files[0].entries[0].text === "Doombull", "The actual Electron handler should open the mod text");
        const translation = await window.api.translateModEntry({
          modPath: input.pack, locPath: workspace.files[0].path, key: "unit_name", rowIndex: 0,
          sourceLanguage: "English", targetLanguage: "简体中文",
        });
        assert(translation.ok && translation.entry.text === "末日公牛", "The reload should support single-entry translation");
        const config = await window.api.getConfig();
        if (!config.folderPaths?.dataFolder) return false;
        const pair = JSON.stringify(["english", "简体中文"]);
        const consistencyExclusions = [JSON.stringify([pair, "fixture-exclusion"])];
        const saved = await window.api.saveTranslationWorkspace({
          sourcePath: input.pack, outputPath: input.outputPack, sourceLanguage: "English", targetLanguage: "简体中文",
          files: [{ path: workspace.files[0].path, entries: [{ ...translation.entry, languagePair: pair }] }],
          consistencyExclusions,
        });
        assert(saved.ok, saved.error || "The translated pack should be saved");
        const reopened = await window.api.openTranslationWorkspace(input.outputPack);
        assert(reopened.ok && reopened.files[0].entries[0].text === "Doombull", "Opening a translation pack should resolve the source");
        assert(reopened.sourceLanguage === "English" && reopened.translatedFiles[0].entries[0].languagePair === pair, "Language metadata must survive saving and reopening");
        assert(reopened.consistencyExclusions[0] === consistencyExclusions[0], "Excluded entries must survive saving and reopening");
        return true;
      }
    }
  })();
}

try {
  await writeFile(pack, buildPfh5Pack([{ name: locPath, data: encodeLoc([row]) }]));
  await writeFile(outputPack, buildPfh5Pack([{ name: locPath, data: encodeLoc([row]) }]));
  const runner = join(dir, "test.mjs");
  await writeFile(runner, `
import { app } from "electron";
const input = JSON.parse(process.argv.at(-1));
app.setPath("userData", ${JSON.stringify(profile)});
app.disableHardwareAcceleration();
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith("https://api.deepseek.com/v1/")) return realFetch(url, options);
  if (options.headers.authorization !== "Bearer " + ${JSON.stringify(apiKey)}) return new Response(null, { status: 401 });
  if (String(url).endsWith("/models")) return Response.json({ data: [{ id: ${JSON.stringify(model)} }] });
  const request = JSON.parse(options.body);
  if (request.model !== ${JSON.stringify(model)} || !request.messages.at(-1).content.includes("Doombull")) return new Response(null, { status: 400 });
  return Response.json({ choices: [{ message: { content: JSON.stringify([{ key: "unit_name", text: "末日公牛" }]) } }] });
};
app.on("browser-window-created", (_e, window) => {
  window.hide();
  window.webContents.once("did-finish-load", async () => {
    try {
      const packSaved = await window.webContents.executeJavaScript("(" + ${JSON.stringify(verifyInRenderer.toString())} + ")(" + JSON.stringify(input) + ")");
      if (input.stage === "translate") console.log(packSaved ? "Pack saved and reopened." : "Pack write skipped because no game data directory was found.");
      app.exit(0);
    } catch (error) { console.error(error.message); app.exit(1); }
  });
});
await import(${JSON.stringify(entry)});
`);
  for (const stage of ["save", "select", "translate"]) {
    await new Promise((resolve, reject) => {
      const args = JSON.stringify({ stage, apiKey: stage === "save" ? apiKey : undefined, model, pack, outputPack });
      const child = spawn(electron, [runner, args], { cwd: root, stdio: "inherit", windowsHide: true, timeout: 25_000 });
      child.on("error", reject);
      child.on("exit", (code, signal) => code === 0 ? resolve() : reject(new Error(`${stage}: Electron exited with ${code ?? signal}`)));
    });
    const settingsFile = await readFile(join(profile, "translation-settings.json"), "utf8");
    assert.ok(!settingsFile.includes(apiKey), "Plaintext key must not be written to disk");
    const settings = JSON.parse(settingsFile);
    assert.ok(settings.encryptedKey, "An encrypted credential should be persisted");
    assert.equal(settings.model, stage === "save" ? "" : model);
  }
  console.log("Encrypted settings persisted across two Electron restarts, model discovery and single-entry translation passed.");
  const written = withPack(outputPack, (pack) => parseLoc(pack.read(pack.entries[0]))[0]);
  if ((await readFile(join(profile, "translation-workspaces.json"), "utf8").catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return "";
  })).length) {
    assert.deepEqual(written, { ...row, text: "末日公牛" }, "The saved pack must preserve the original key and tooltip flag");
  }
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 4 });
}
