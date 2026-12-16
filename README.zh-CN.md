# Total War Mod Manager

[English](./README.md)

这是一个**个人使用**的全面战争系列桌面 Mod 管理器。目前仅在 **Windows 11** 下测试过 **战锤 3**，用起来还算顺手；其他全面战争游戏尚未着手适配。

本项目完全由 **Cursor** 辅助开发。如有使用上的问题，欢迎提 Issue。

## 功能

- **战锤 3**（主目标 / 已测试）。core 中仍有其他游戏 ID，仅作实验性路径探测
- **Profile 管理** — 创建、重命名、切换预设；需手动保存更改
- **加载顺序** — 拖拽排序、自动排序，显示覆盖 / 冲突提示
- **工坊集成** — 依赖缺失警告、分类标签、更新检测
- **启动游戏** — 写入 `used_mods.txt` 并启动游戏可执行文件
- **内置辅助** — 跳过片头、崩溃目录诊断（WH3）
- **单位预览与百科** — 单 Mod 单位卡 + 战锤 3 全单位百科（含对比）
- **导出 / 导入排序** — 以 JSON 分享 Profile 排序（默认文件名：`<profile名>.json`）
- **未保存保护** — 关闭应用或启动游戏前提示保存
- **应用更新** — 桌面端应用内检查 / 下载更新
- **双语界面** — 中文 / English
- **界面主题** — 在「设置 → 界面主题」中切换黑曜（默认）、雾白或深林。选中后立即生效，重启后保留选择。

## 截图

**黑曜** · 左侧切换方案，中间搜索未启用的 Mod，右侧拖动已启用的 Mod 调整加载顺序。

![黑曜主题主界面，当前方案已启用 3 个 Mod，尚未保存](docs/screenshots/image.png)

| 雾白 | 深林 |
| --- | --- |
| ![雾白主题下的浅色 Mod 列表](docs/screenshots/mist-workspace.png) | ![深林主题下的深绿色 Mod 列表](docs/screenshots/forest-workspace.png) |

<details>
<summary>展开查看外观设置与单位百科</summary>

**设置** · 预览三套主题，调整界面语言、字体和缩放比例。

![设置页中的三套主题预览](docs/screenshots/settings-obsidian.png)

**单位百科** · 浏览帝国兵种，点选单位查看详细属性。

![深林主题下的帝国兵种列表与选中单位的属性面板](docs/screenshots/forest-roster.png)

</details>

## 环境要求

- **Node.js** 24+ 与 npm
- 已安装至少一款受支持的全面战争游戏（**Steam**）
- **Windows**（主要目标平台；core 中含 Linux 启动路径，未充分测试）

## 快速开始

### 1. 安装依赖

```bash
cd core
npm install

cd ../desktop
npm install
```

### 2. 开发模式运行

```bash
cd desktop
npm run dev
```

### 3. 构建

```bash
cd core
npm run build

cd ../desktop
npm run build
```

## 项目结构

```
ttw_mod_manager/
├── core/          # Mod 管理核心库 + CLI
├── desktop/       # Electron 桌面应用（React UI）
├── mods/          # 附属 Mod（不随安装包分发）
└── docs/
    └── screenshots/
```

| 目录 | 说明 |
|------|------|
| [`core/`](./core/) | 游戏路径发现、Mod 扫描、预设、Pack/DB 读取、单位图鉴、启动器辅助、CLI |
| [`desktop/`](./desktop/) | 图形界面：Mod 列表、Profile、百科、设置、功能页、启动游戏 |
| [`mods/`](./mods/) | 可选 WH3 附属包（如战役辅助）；需自行构建 |

CLI 用法与库 API 见 [`core/README.md`](./core/README.md)。协作者约定见 [`AGENT.md`](./AGENT.md)。

## 支持的游戏

| ID | 游戏 | 状态 |
|----|------|------|
| `wh3` | 全面战争：战锤 3 | **已测试** |
| `wh2` | 全面战争：战锤 2 | 实验性（仅路径） |
| `threeKingdoms` | 全面战争：三国 | 实验性 |
| `troy` | 全面战争传奇：特洛伊 | 实验性 |
| `pharaoh` | 全面战争：法老 | 实验性 |
| `dynasties` | 全面战争：法老王朝 | 实验性 |
| `attila` | 全面战争：阿提拉 | 实验性 |
| `rome2` | 全面战争：罗马 2 | 实验性 |
| `shogun2` | 全面战争：幕府 2 | 实验性 |

单位百科 / 依赖 DB 的预览需要 WH3 schema，且仅对 `wh3` 开放。

## 许可证

MIT — 见 [`core/package.json`](./core/package.json)。
