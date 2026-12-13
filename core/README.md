# Mod Manager Core

Total War Mod 管理器核心库 + CLI。零 UI 依赖，可在 Node.js 中独立运行。

**实测范围**：Windows + Steam + **Warhammer III (`wh3`)**。其他游戏 ID 可注册与发现路径，但未充分验证。

## 快速开始

```bash
cd core
npm install
npx ts-node src/cli.ts help
```

## CLI 命令

```bash
# 查看帮助
npx ts-node src/cli.ts help

# 列出所有 mod
npx ts-node src/cli.ts list

# 按名称过滤
npx ts-node src/cli.ts list "camera"

# 启用/禁用 mod
npx ts-node src/cli.ts enable "Better_Camera.pack"
npx ts-node src/cli.ts disable "Better_Camera.pack"

# 扫描 mod 目录
npx ts-node src/cli.ts scan

# 预设管理
npx ts-node src/cli.ts preset list
npx ts-node src/cli.ts preset create "My Modpack"
npx ts-node src/cli.ts preset apply "My Modpack"
npx ts-node src/cli.ts preset bisect          # 将当前启用 mod 拆成两个调试预设

# 切换游戏（默认 / 推荐 wh3）
npx ts-node src/cli.ts game list
npx ts-node src/cli.ts game set wh3

# 查看状态
npx ts-node src/cli.ts info
```

## 架构

```
core/src/
├── types/                  # Mod, Preset, GameDefinition, pack/compat 类型
├── game-definitions/       # 内置游戏定义 + GameRegistry
├── mod-manager/            # 扫描、排序、预设、Workshop、依赖、自动排序
├── pack-file/              # .pack 头/索引/读写与解压
├── db/                     # RPFM schema、DB 表、.loc（bundled WH3 schema）
├── units/                  # 单位面板推导、百科归类（仅 WH3）
├── config/                 # mod-manager-config.json 持久化
├── compat/                 # 文件级覆盖分析
├── launcher/               # used_mods.txt、跳过片头、内置功能、CA 同步
├── cli.ts                  # CLI 入口
└── index.ts                # 库公共导出
```

## 作为库使用

```typescript
import { ModManager } from "./src";

const mm = new ModManager({
  configDir: "./my-config",
  log: console.log,
});

await mm.init();

const mods = mm.getMods();
console.log(`Found ${mods.length} mods`);

mm.enableMod("my_mod.pack");
mm.disableMod("another_mod.pack");
mm.setModLoadOrder("my_mod.pack", 0);

mm.createPreset("My Modpack");
mm.applyPreset("My Modpack");

await mm.setGame("wh3");
```

## 核心能力

| 能力 | 说明 |
|------|------|
| **游戏自动发现** | Steam 注册表 / `libraryfolders.vdf` 找安装路径 |
| **Mod 扫描** | `data/`、`data/modding/`、Workshop content |
| **Pack 读取** | 头部元数据、文件索引、条目解压（zstd/LZ4）；PFH5 写入 |
| **排序/过滤** | 名称、添加时间、加载顺序、预设顺序、启用状态；正则过滤 |
| **预设管理** | 创建 / 应用 / 删除 / 重命名；Profile 顺序导入导出 |
| **配置持久化** | 去抖写入；Windows 桌面端用直接 `writeFile`（避开 rename 权限问题） |
| **覆盖分析** | 启用 mod 间文件覆盖检测 |
| **Workshop** | 依赖、订阅、更新状态（经注入的 Steam fetcher） |
| **单位数据（WH3）** | schema + 加载顺序合并 DB → 单位卡 / 百科 |
| **启动辅助** | `used_mods.txt`、跳过片头 pack、CA Launcher 同步 |

## 测试

```bash
npm test
```

有测覆盖：`pack-file`、`db`、`units`。真实游戏数据测试可选，设 `WH3_DATA_DIR`（及可选 `WH3_WORKSHOP_DIR`）。

## 版本

本包版本见 `package.json`（与 desktop 安装包版本号独立）。
