import { build } from "vite";
import react from "@vitejs/plugin-react";
import electron from "electron";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = await mkdtemp(join(tmpdir(), "ttw-translation-smoke-"));
const coverPath = join(dir, "fixture #cover.svg");
const fixture = `
import React from "react";
import { createRoot } from "react-dom/client";
import TranslationModal from "./src/components/TranslationModal";
import TranslationPage from "./src/components/TranslationPage";
import TopBar from "./src/components/TopBar";
import SettingsPage from "./src/components/SettingsPage";
import { useStore } from "./src/store";
import { useI18nStore } from "./src/i18n";
import { useWorkshopTitleSync } from "./src/hooks/useWorkshopTitles";
import "./src/themes.css";
import "./src/index.css";
const row = (key, text) => ({ key, text, tooltip: false });
const files = [
  { path: "text/db/units.loc", entries: [row("iron_dragon", "Iron Dragon"), row("iron_armor", "Iron Armor")] },
  { path: "text/db/effects.loc", entries: [row("shield", "Shield")] },
];
const choice = (index) => row("cdir_events_incident_option_junctions_localised_choice_label_example_accept_" + index + "FIRST", "Rejoice");
const consistencyFiles = [
  { path: "text/db/choices.loc", entries: [choice(1), ...Array.from({ length: 39 }, (_, i) => row("empty_" + i, "")), choice(2)] },
  { path: "text/db/other_choices.loc", entries: [choice(3), row("cdir_events_incident_option_junctions_localised_title_example", "Rejoice"), row("custom", "Rejoice")] },
];
window.calls = [];
window.saves = [];
window.openedMods = [];
window.setLocale = useI18nStore.getState().setLocale;
window.showSettings = useStore.getState().setShowSettingsPage;
window.modelRequests = [];
let savedSettings = { provider: "deepseek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", prompt: "", prompts: [], concurrency: 1, hasApiKey: true };
window.clearAISettings = () => { savedSettings = { ...savedSettings, model: "", hasApiKey: false }; };
const chosenMod = { path: "fixture.pack", name: "fixture.pack", humanName: "Localization fixture", imgPath: ${JSON.stringify(coverPath)}, workshopId: "3825217223", tags: ["Units"] };
useStore.setState({ games: [{ id: "wh3", name: "Total War: Warhammer III" }], mods: [
  chosenMod,
  { path: "other.pack", name: "other.pack", isInData: true, importedAt: 1000 },
  { path: "broken-cover.pack", name: "broken-cover.pack", imgPath: chosenMod.imgPath + ".missing" },
  { name: "not-downloaded.pack", path: "not-downloaded.pack", pendingDownload: true },
  { name: "no-loc.pack", path: "no-loc.pack" },
  ...Array.from({ length: 100 }, (_, i) => {
    const name = "sample-" + String(i).padStart(3, "0") + ".pack";
    return { path: name, name, isInData: true, tags: ["Campaign"] };
  }),
] });
window.api = {
  getCachedWorkshopTitles: async () => ({ zh: {}, en: {} }),
  fetchWorkshopLocalizedTitles: async (gameId, locale, ids) => {
    if (!window.testLocalizedTitles) return null;
    if (gameId !== "wh3" || ids.join(",") !== chosenMod.workshopId) throw new Error("Unexpected title query");
    if (locale === "zh" && window.holdChineseTitle) return new Promise((resolve) => { window.finishChineseTitle = resolve; });
    return { [chosenMod.workshopId]: locale === "zh" ? "工坊中文标题" : "English Workshop title" };
  },
  getTranslatableMods: async () => ({
    paths: useStore.getState().mods.filter((mod) => !mod.pendingDownload && mod.name !== "no-loc.pack").map((mod) => mod.path),
    unreadable: 0,
  }),
  refreshSubscriptionTimes: async () => ({ ok: true, mods: [{ ...chosenMod, subbedTime: 2000 }] }),
  openTranslationWorkspace: async (path) => {
    window.openedMods.push(path);
    if (window.consistencyFixture) return { ok: true, ...window.consistencySaved, files: consistencyFiles, translatedFiles: window.consistencySaved?.files };
    return { ok: true, files, translatedFiles: [{ ...files[0], entries: [row("iron_dragon", "铁龙")] }] };
  },
  getDataDir: async () => "C:/fixture",
  getPreferences: async () => ({ isClosedOnPlay: false }),
  getAppUpdateState: async () => ({ currentVersion: "0.7.1" }),
  getTranslationLocales: async () => ({ locales: [] }),
  getTranslationSettings: async () => window.consistencyFixture ? { ...savedSettings, concurrency: 3 } : savedSettings,
  listTranslationModels: async (connection) => {
    window.modelRequests.push(connection);
    if (window.holdModels) return new Promise((resolve) => { window.finishModels = resolve; });
    if (window.failModels) return { ok: false, error: "unauthorized" };
    return { ok: true, models: ["deepseek-flash", "deepseek-v4-pro"] };
  },
  saveTranslationSettings: async ({ apiKey, ...settings }) => {
    if (window.failSettingsWrite) return { ok: false, error: "Fixture settings write failed" };
    savedSettings = { ...settings, hasApiKey: !!apiKey || savedSettings.hasApiKey };
    return { ok: true, hasApiKey: savedSettings.hasApiKey, baseUrl: savedSettings.baseUrl };
  },
  translateModEntry: async (input) => {
    window.calls.push(input);
    if (window.holdTranslation) await new Promise((resolve) => { window.finishTranslation = resolve; });
    if (window.consistencyFixture) {
      if (window.failChoice && input.key.includes("localised_choice_label")) return { ok: false, error: "Fixture model failure" };
      return { ok: true, entry: row(input.key, input.key.includes("localised_choice_label") ? "欢呼吧" : "欣喜") };
    }
    return { ok: true, entry: row(input.key, { iron_dragon: "镔龙", iron_armor: "镔铁护甲", shield: "护盾" }[input.key]), references: [{ key: "dragon", text: "镔龙" }] };
  },
  saveTranslationWorkspace: async (input) => {
    window.saves.push(input);
    if (window.failSave) return { ok: false, error: "Fixture write failed" };
    if (window.consistencyFixture) window.consistencySaved = { ...input, outputPath: "C:/game/data/fixture_translation.pack" };
    return { ok: true, outputPath: "C:/game/data/fixture_translation.pack" };
  },
};
function Fixture() {
  useWorkshopTitleSync();
  const view = useStore((state) => state.activeView);
  const [detailOpen, setDetailOpen] = React.useState(false);
  return <div className="app-shell flex flex-col"><TopBar />{view === "translation" ? <TranslationPage /> : <button onClick={() => setDetailOpen(true)}>Fixture Mod details</button>}{detailOpen && <TranslationModal mod={chosenMod} onClose={() => setDetailOpen(false)} />}<SettingsPage /></div>;
}
createRoot(document.getElementById("root")).render(<React.StrictMode><Fixture /></React.StrictMode>);
`;

const browserTest = async () => {
  const assert = (condition, description) => { if (!condition) throw new Error(description); };
  let checkpoint = 0;
  const wait = async (condition) => {
    const id = ++checkpoint;
    for (let n = 0; n < 100; n++) {
      if (condition()) return;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    throw new Error("Workspace check " + id + " timed out. Visible text: " + (document.querySelector("dialog") ?? document.body).innerText);
  };
  const button = (text) => [...document.querySelectorAll("button")].find((item) => item.textContent.includes(text));
  const input = (element, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const rows = () => [...document.querySelectorAll("textarea")];
  const nav = () => [...document.querySelectorAll(".app-nav button")];
  const navLabels = () => nav().map((item) => item.textContent).join("|");
  await wait(() => nav().length === 3);
  assert(navLabels() === "Mod|单位百科|翻译工作台", "Translation should follow the unit encyclopedia in the title bar");
  window.setLocale("en");
  await wait(() => navLabels() === "Mods|Unit Encyclopedia|Translation Workspace");
  assert(document.querySelector(".app-bar").scrollWidth <= window.innerWidth, "The English title bar should fit the minimum window width");
  window.setLocale("zh");
  await wait(() => navLabels() === "Mod|单位百科|翻译工作台");
  nav()[2].click();
  await wait(() => document.querySelector(".translation-mod-grid") && nav()[2].getAttribute("aria-current") === "page");
  const modSearch = document.querySelector("main input[type=search]");
  assert(!button("not-downloaded.pack"), "Pending downloads should not be selectable");
  const gallery = document.querySelector(".translation-mod-grid");
  assert(gallery.children.length === 48 && getComputedStyle(gallery).display === "grid", "First page should render 48 cards in a grid");
  assert(!button("no-loc.pack"), "Packs without .loc files should not be shown");
  const topPagination = document.querySelector(".sticky nav");
  const pageSelect = topPagination.querySelector("select");
  assert(pageSelect.options.length === 3, "Pagination should be visible above the cards and cover all 103 translatable mods");
  pageSelect.value = "2";
  pageSelect.dispatchEvent(new Event("change", { bubbles: true }));
  await wait(() => gallery.children.length === 7 && button("sample-099.pack"));
  input(modSearch, "sample-099");
  await wait(() => gallery.children.length === 1 && button("sample-099.pack"));
  input(modSearch, "");
  await wait(() => gallery.children.length === 48 && button("Localization fixture"));
  const covered = button("Localization fixture");
  const uncovered = button("other.pack");
  assert(covered.offsetTop === uncovered.offsetTop && covered.offsetLeft !== uncovered.offsetLeft, "Cards should share a row at minimum window width");
  await wait(() => covered.querySelector("img")?.naturalWidth > 0);
  assert(uncovered.querySelector(".mod-cover-fallback"), "Mods without a cover should use the themed placeholder");
  await wait(() => button("broken-cover.pack").querySelector(".mod-cover-fallback"));
  for (const query of ["Localization fixture", "3825217223", "Units", "单位"]) {
    input(modSearch, query);
    await wait(() => document.querySelector(".translation-mod-grid")?.children.length === 1 && button("Localization fixture"));
  }
  input(modSearch, "");
  await wait(() => button("other.pack"));
  document.querySelector('button[aria-label="筛选"]').click();
  const menuButton = (label) => [...document.querySelectorAll('[role="menu"] button')].find((item) => item.textContent === label);
  await wait(() => menuButton("本地"));
  menuButton("本地").click();
  await wait(() => button("other.pack") && !button("Localization fixture"));
  menuButton("创意工坊").click();
  await wait(() => button("Localization fixture") && !button("other.pack"));
  menuButton("单位").click();
  await wait(() => !button("broken-cover.pack"));
  button("清除筛选").click();
  await wait(() => button("other.pack") && button("broken-cover.pack"));
  document.querySelector('button[aria-label="筛选"]').click();
  document.querySelector('button[aria-haspopup="menu"]:not([aria-label])').click();
  await wait(() => menuButton("添加时间"));
  menuButton("添加时间").click();
  await wait(() => document.querySelector(".translation-mod-grid > button")?.textContent.includes("Localization fixture"));
  input(modSearch, "fixture.pack");
  await wait(() => !button("other.pack"));
  button("Localization fixture").click();
  await wait(() => rows().length === 2);
  assert(window.openedMods.at(-1) === "fixture.pack", "The picker should open the chosen mod");
  document.querySelector('button[aria-label="返回 Mod 卡片"]').click();
  await wait(() => !document.querySelector("dialog"));
  assert(modSearch.value === "fixture.pack" && !button("other.pack"), "Returning from the editor should keep the picker search");
  nav()[0].click();
  await wait(() => button("Fixture Mod details"));
  button("Fixture Mod details").click();
  await wait(() => rows().length === 2 && !button("翻译待处理")?.disabled);
  const dialog = document.querySelector("dialog");
  assert(dialog.matches(":modal"), "Workspace should isolate the underlying screen");
  assert(getComputedStyle(dialog).backgroundColor === "rgb(17, 19, 24)", "Workspace should be opaque");
  assert(dialog.getBoundingClientRect().width === window.innerWidth && dialog.scrollWidth <= window.innerWidth, "Workspace should fit 800px window");
  assert(rows()[0].value === "铁龙" && !rows()[1].value, "Reopened draft and blank row should display together");
  input(dialog.querySelector("input[type=search]"), "Iron Armor");
  await wait(() => rows().length === 1 && rows()[0].getAttribute("aria-label").includes("iron_armor"));
  input(dialog.querySelector("input[type=search]"), "");
  await wait(() => rows().length === 2);
  button("AI 润色").click();
  await wait(() => rows()[0].value === "镔龙");
  assert(window.calls[0].draft === "铁龙", "Polishing should send the existing translation");
  assert(document.querySelector("details") && !document.querySelector("details").open, "References should start collapsed");
  window.holdTranslation = true;
  button("翻译待处理").click();
  await wait(() => window.finishTranslation && button("停止队列"));
  button("停止队列").click();
  await wait(() => document.body.textContent.includes("正在等待当前请求结束"));
  window.holdTranslation = false;
  window.finishTranslation();
  await wait(() => document.body.textContent.includes("队列已停止") && rows()[1].value === "镔铁护甲");
  assert(window.calls.length === 2, "Stopping should complete the in-flight request and leave queued entries untouched");
  button("effects.loc").click();
  document.querySelector('[role="group"] button:nth-child(2)').click();
  await wait(() => rows().length === 1 && rows()[0].getAttribute("aria-label").includes("shield"));
  rows()[0].focus();
  input(rows()[0], "手改护盾");
  await wait(() => button("AI 润色"));
  button("AI 润色").focus();
  assert(rows()[0].value === "手改护盾", "The filtered row should remain while using its controls");
  rows()[0].focus();
  input(rows()[0], "");
  await wait(() => rows()[0]?.value === "" && button("翻译待处理")?.textContent.includes("1"));
  button("全部").click();
  button("units.loc").click();
  await wait(() => rows().length === 2);
  button("翻译待处理").click();
  await wait(() => document.body.textContent.includes("批量翻译结束"));
  assert(window.calls.length === 3 && window.calls[2].key === "shield", "Batch should cover blank rows outside the selected file");
  assert(rows()[0].value === "镔龙", "Batch should preserve existing text");
  button("effects.loc").click();
  await wait(() => rows().length === 1 && rows()[0].value === "护盾");
  input(rows()[0], "手改护盾");
  await wait(() => document.body.textContent.includes("有待保存的更改"));
  const back = document.querySelector('button[aria-label="返回 Mod 详情"]');
  window.failSave = true;
  back.click();
  await wait(() => document.body.textContent.includes("Fixture write failed") && !back.disabled);
  assert(document.querySelector("dialog")?.open && rows()[0].value === "手改护盾", "Failed save should keep the workspace and edits open");
  window.failSave = false;
  button("重试保存").click();
  await wait(() => document.body.textContent.includes("译文 Mod 已保存"));
  input(rows()[0], "最终护盾");
  await wait(() => document.body.textContent.includes("有待保存的更改"));
  back.click();
  await wait(() => !document.querySelector("dialog"));
  assert(window.saves.at(-1).files[1].entries[0].text === "最终护盾", "Back should flush pending edits");
  window.showSettings(true);
  const fetchModels = () => document.querySelector('button[aria-controls="translation-model-status"]');
  const fields = () => fetchModels()?.closest("fieldset");
  const modelPicker = () => fields()?.querySelector('select[aria-describedby="translation-model-status"]');
  const keyInput = () => fields()?.querySelector('input[type="password"]');
  const select = (element, value) => {
    element.value = value;
    element.dispatchEvent(new Event("change", { bubbles: true }));
  };
  await wait(() => fields() && !fields().disabled);
  assert(keyInput().value === "" && keyInput().placeholder.includes("已安全保存"), "A stored key should be indicated without being exposed");
  window.holdModels = true;
  fetchModels().click();
  await wait(() => window.finishModels && button("正在获取模型"));
  const providerPicker = fields().querySelector('select');
  select(providerPicker, "openai");
  await wait(() => modelPicker()?.value === "" && keyInput().placeholder === "");
  window.holdModels = false;
  window.finishModels({ ok: true, models: ["stale-model"] });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert(!Array.from(modelPicker().options).some((option) => option.value === "stale-model"), "An earlier response must not populate a different provider");
  select(providerPicker, "deepseek");
  await wait(() => modelPicker()?.value === "deepseek-chat" && keyInput().placeholder.includes("已安全保存"));
  input(keyInput(), "new-test-key");
  fetchModels().click();
  await wait(() => fetchModels() && !fetchModels().disabled && Array.from(modelPicker()?.options ?? []).some((option) => option.value === "deepseek-v4-pro"));
  assert(window.modelRequests.at(-1).apiKey === "new-test-key", "Model discovery should use the unsaved key");
  assert(Array.from(modelPicker().options).map((option) => option.value).join("|") === "|deepseek-flash|deepseek-v4-pro", "Only the provider's fetched model IDs should be offered");
  assert(modelPicker().value === "", "An unavailable saved model should clear the selection");
  select(modelPicker(), "deepseek-v4-pro");
  await wait(() => modelPicker()?.value === "deepseek-v4-pro" && !button("保存 AI 设置")?.disabled);
  window.holdModels = true;
  window.finishModels = undefined;
  fetchModels().click();
  await wait(() => fetchModels()?.disabled && window.finishModels);
  window.holdModels = false;
  window.finishModels({ ok: true, models: ["deepseek-flash", "deepseek-v4-pro"] });
  await wait(() => fetchModels() && !fetchModels().disabled);
  assert(modelPicker().value === "deepseek-v4-pro", "A model still returned by the provider should stay selected");
  window.failModels = true;
  fetchModels().click();
  await wait(() => document.querySelector("#translation-model-status")?.textContent.includes("检查 API 密钥"));
  assert(modelPicker().value === "deepseek-v4-pro" && modelPicker().options.length === 3, "A failed refresh should preserve the current list and selection");
  button("保存 AI 设置").click();
  await wait(() => keyInput()?.value === "" && keyInput().placeholder.includes("已安全保存"));
  window.showSettings(false);
  await wait(() => !fetchModels());
  window.showSettings(true);
  await wait(() => fields() && !fields().disabled && modelPicker().value === "deepseek-v4-pro");
  window.showSettings(false);
  await wait(() => !fetchModels());
  window.clearAISettings();
  window.failModels = false;
  button("Fixture Mod details").click();
  const single = () => button("翻译此条");
  await wait(() => single()?.disabled && document.body.textContent.includes("保存模型和 API 密钥"));
  const workspace = document.querySelector('dialog[aria-labelledby="translation-workspace-title"]');
  workspace.querySelector('[role="status"] button').click();
  await wait(() => fields() && !fields().disabled);
  assert(document.querySelector('#settings-dialog-title').closest('dialog').matches(':modal'), "Settings should open above the workspace");
  input(keyInput(), "replacement-test-key");
  await wait(() => button("保存并关闭"));
  window.failSettingsWrite = true;
  button("保存并关闭").click();
  await wait(() => document.body.textContent.includes("Fixture settings write failed"));
  assert(keyInput().value === "replacement-test-key", "A failed save should leave the settings and input open");
  window.failSettingsWrite = false;
  button("保存并关闭").click();
  await wait(() => !fetchModels() && document.body.textContent.includes("API 密钥已保存。请选择模型"));
  assert(single().disabled, "A saved key alone should not enable translation");
  workspace.querySelector('[role="status"] button').click();
  await wait(() => fields() && !fields().disabled && keyInput()?.placeholder.includes("已安全保存"));
  fetchModels().click();
  await wait(() => !fetchModels().disabled && modelPicker().options.length === 3);
  assert(!window.modelRequests.at(-1).apiKey, "Model discovery should use the key already saved");
  select(modelPicker(), "deepseek-flash");
  await wait(() => button("保存并关闭"));
  button("保存并关闭").click();
  await wait(() => !fetchModels() && single() && !single().disabled);
  single().click();
  await wait(() => rows().some((row) => row.value === "镔铁护甲"));
  document.querySelector('button[aria-label="返回 Mod 详情"]').click();
  await wait(() => !workspace.isConnected);
  window.consistencyFixture = true;
  const consistencyPanel = () => document.querySelector('section[aria-label="译文一致性"]');
  const result = (suffix) => rows().find((item) => item.getAttribute("aria-label").endsWith(suffix));
  const action = (suffix) => result(suffix)?.closest("article").querySelector("button");
  const openFixture = () => button("Fixture Mod details").click();
  const closeFixture = () => document.querySelector('button[aria-label="返回 Mod 详情"]').click();
  const file = (path) => button(path).click();
  openFixture();
  await wait(() => result("1FIRST") && !button("翻译待处理")?.disabled);
  const start = window.calls.length;
  window.failChoice = true;
  button("翻译待处理").click();
  await wait(() => document.body.textContent.includes("批量翻译结束") && document.body.textContent.includes("Fixture model failure"));
  assert(window.calls.slice(start).filter((call) => call.key.includes("localised_choice_label")).length === 1, "Failing duplicate rows must share the same request even with concurrent workers");
  assert(result("1FIRST").value === "", "A failed request must leave the duplicate group blank");
  window.failChoice = false;
  button("翻译待处理").click();
  await wait(() => result("1FIRST").value === "欢呼吧" && document.body.textContent.includes("批量翻译结束"));
  assert(window.calls.slice(start).filter((call) => call.key.includes("localised_choice_label")).length === 2, "Retry must send only one new duplicate request");
  document.querySelector('button[aria-label="下一页"]').click();
  await wait(() => result("2FIRST")?.value === "欢呼吧");
  input(result("2FIRST"), "欣喜");
  file("other_choices.loc");
  await wait(() => result("3FIRST")?.value === "欢呼吧");
  assert(result("localised_title_example").value === "欣喜" && result("custom").value === "欣喜", "Different uses must keep independent translations");
  input(result("3FIRST"), "");
  await wait(() => action("3FIRST")?.textContent.includes("检查译文冲突"));
  const beforeConflict = window.calls.length;
  button("翻译待处理").click();
  await wait(() => button("因译文冲突跳过"));
  assert(window.calls.length === beforeConflict && result("3FIRST").value === "", "A conflicted group must stay untouched");
  action("3FIRST").click();
  await wait(() => consistencyPanel() && button("欢呼吧 · 1") && button("欣喜 · 1"));
  const locate = [...consistencyPanel().querySelectorAll("button[aria-label]")].find((item) => item.getAttribute("aria-label").includes("choices.loc · 41"));
  locate.click();
  await wait(() => !consistencyPanel() && result("2FIRST")?.value === "欣喜");
  button("译文一致性").click();
  await wait(() => button("欢呼吧 · 1"));
  button("欢呼吧 · 1").click();
  const exclusion = [...consistencyPanel().querySelectorAll('input[type="checkbox"]')][1];
  exclusion.click();
  await wait(() => button("确认统一 2 条") && !button("确认统一 2 条").disabled);
  button("确认统一 2 条").click();
  await wait(() => consistencyPanel().textContent.includes("当前语言组合没有发现译文冲突"));
  closeFixture();
  await wait(() => !document.querySelector("dialog"));
  const saved = window.consistencySaved;
  assert(saved.files[0].entries[40].text === "欣喜" && saved.files[1].entries[0].text === "欢呼吧", "Confirmation must preserve the excluded draft and fill the included blank");
  assert(saved.files[0].entries[0].key.endsWith("1FIRST") && saved.files[1].entries[0].key.endsWith("3FIRST"), "Output must preserve each loc key");
  assert(saved.consistencyExclusions.length === 1, "Exclusions should be persisted with the workspace");
  window.clearAISettings();
  openFixture();
  await wait(() => result("1FIRST")?.value === "欢呼吧");
  file("other_choices.loc");
  await wait(() => result("3FIRST")?.value === "欢呼吧");
  input(result("3FIRST"), "");
  await wait(() => action("3FIRST").textContent.includes("复用已有译文"));
  const target = document.querySelector('input[aria-label="目标语言"]');
  const previousTarget = target.value;
  input(target, "French");
  await wait(() => action("3FIRST").textContent.includes("翻译此条") && action("3FIRST").disabled);
  input(target, previousTarget);
  await wait(() => action("3FIRST").textContent.includes("复用已有译文") && !action("3FIRST").disabled);
  action("3FIRST").click();
  await wait(() => result("3FIRST").value === "欢呼吧");
  assert(window.calls.length === beforeConflict, "Local reuse after reopening should need no model request");
  closeFixture();
  await wait(() => !document.querySelector("dialog"));

  window.testLocalizedTitles = true;
  nav()[2].click();
  window.setLocale("en");
  await wait(() => button("English Workshop title"));
  window.holdChineseTitle = true;
  window.setLocale("zh");
  await wait(() => window.finishChineseTitle);
  window.setLocale("en");
  await wait(() => navLabels().startsWith("Mods|") && button("English Workshop title"));
  window.finishChineseTitle({ "3825217223": "过期的工坊标题" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert(button("English Workshop title") && !button("过期的工坊标题"), "A late Chinese response must not replace an English title");
  window.holdChineseTitle = false;
  window.setLocale("zh");
  await wait(() => button("工坊中文标题"));
  const localizedSearch = document.querySelector("main input[type=search]");
  input(localizedSearch, "工坊中文标题");
  await wait(() => document.querySelector(".translation-mod-grid")?.children.length === 1 && button("工坊中文标题"));
  button("工坊中文标题").click();
  await wait(() => document.querySelector('dialog p[title="工坊中文标题"]'));
  window.setLocale("en");
  await wait(() => document.querySelector('dialog p[title="English Workshop title"]'));
  document.querySelector('button[aria-label="Back to mod gallery"]').click();
  await wait(() => !document.querySelector("dialog"));
  input(localizedSearch, "");
  window.setLocale("zh");
  nav()[0].click();
  return "Translation workspace, settings reload, consistency, reopening and localized Workshop titles verified.";
};

const wideGalleryTest = async () => {
  document.querySelector('.app-nav button:last-child').click();
  for (let n = 0; n < 100; n++) {
    const gallery = document.querySelector('.translation-mod-grid');
    if (gallery && window.innerWidth >= 2300) {
      const { left, right } = gallery.getBoundingClientRect();
      const columns = getComputedStyle(gallery).gridTemplateColumns.split(' ').length;
      if (left > 40 || window.innerWidth - right > 60 || columns < 12) {
        throw new Error('Wide gallery should use the available width: ' + JSON.stringify({ width: window.innerWidth, left, right, columns }));
      }
      return 'Wide gallery verified at ' + window.innerWidth + ' CSS pixels with ' + columns + ' columns.';
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error('Wide gallery fixture did not reach the requested viewport');
};

try {
  await writeFile(coverPath, '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#32608b"/></svg>');
  const moduleId = "\0translation-smoke-fixture";
  await build({
    root,
    configFile: false,
    resolve: { alias: { "@core": resolve(root, "../core/src") } },
    plugins: [react(), {
      name: "translation-fixture",
      resolveId(id) {
        if (id === "translation-smoke-fixture") return moduleId;
        if (id.startsWith("./src/")) return this.resolve(id, join(root, "fixture.tsx"), { skipSelf: true });
      },
      load(id) { if (id === moduleId) return { code: fixture, moduleType: "jsx" }; },
    }],
    build: { outDir: dir, emptyOutDir: false, assetsInlineLimit: 0, rolldownOptions: { input: "translation-smoke-fixture", output: { entryFileNames: "fixture.js", assetFileNames: "fixture[extname]" } } },
  });
  await writeFile(join(dir, "index.html"), '<!doctype html><html lang="zh"><meta charset="utf-8"><link rel="stylesheet" href="./fixture.css"><div id="root"></div><script type="module" src="./fixture.js"></script></html>');
  await writeFile(join(dir, "test.cjs"), `
const { app, BrowserWindow } = require("electron");
const { join } = require("node:path");
app.setPath("userData", join(__dirname, "profile"));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  try {
    const window = new BrowserWindow({ width: 800, height: 500, useContentSize: true, show: false, webPreferences: { backgroundThrottling: false } });
    window.webContents.on("console-message", (event) => { if (event.level === "error") console.error(event.message); });
    await window.loadFile(join(__dirname, "index.html"));
    console.log(await window.webContents.executeJavaScript(\`(${browserTest.toString()})()\`));
    window.webContents.setZoomFactor(0.32);
    console.log(await window.webContents.executeJavaScript(\`(${wideGalleryTest.toString()})()\`));
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); }
});
`);
  await new Promise((resolve, reject) => {
    const child = spawn(electron, ["--enable-logging=stderr", join(dir, "test.cjs")], { stdio: "inherit", windowsHide: true, timeout: 20_000 });
    child.on("error", reject);
    child.on("exit", (code, signal) => code === 0 ? resolve() : reject(new Error(`Electron exited with ${code ?? signal}`)));
  });
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
