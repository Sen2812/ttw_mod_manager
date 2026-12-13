# TTW Campaign Helpers

独立 MCT 战役辅助 mod（WH3）。源码在 `src/`，构建产物为 `ttw_campaign_helpers.pack`。

不随 Mod Manager 安装包分发；见上级 `mods/README.md`。

## 源码约定

- 战役效果包 key：`ttw_campaign_helpers_bundle`（`effect_bundles_tables` 与 Lua `BUNDLE_KEY` 必须一致）
- 自定义单位能力须在 `text/ttw_unit_buffs.loc.tsv` 提供 `unit_abilities_onscreen_name_*` 与 `unit_abilities_tooltip_text_*`

## 构建

```powershell
.\build.ps1
```

查找顺序：`TTW_RPFM_CLI` → PATH 中的 `rpfm_cli` → 常见安装路径。需要本机 RPFM CLI 与 WH3 schema。改源后须重新构建 `.pack` 再启用。