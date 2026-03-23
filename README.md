# Video VN Editor

一个用于制作分支视频视觉小说的桌面编辑器。

它支持：

- 导入本地 `mp4` 素材文件夹
- 在可视化画布中编辑剧情节点和分支选择
- 独立试玩窗口游玩当前工程
- 导出为可单独游玩的游戏目录

## 技术栈

- `Electron`
- `React`
- `TypeScript`
- `Vite`
- `React Flow`

## 当前主要功能

- 新建、打开、保存工程
- 导入素材文件夹、刷新素材库
- 素材缩略图预览
- 节点新增、复制、删除
- 选项动态增删
- 可视化连线编辑
- 节点失效素材提示
- 独立试玩窗口
- 抉择记录回跳重选
- 导出游戏目录

## 项目结构

```text
video-vn-editor/
├─ electron/              Electron 主进程与 preload
├─ src/                   编辑器与试玩界面
├─ dist/                  前端构建产物
├─ dist-electron/         Electron 构建产物
├─ release/               打包输出目录
└─ package.json
```

## 开发运行

安装依赖：

```bash
npm install
```

启动开发模式：

```bash
npm run dev
```

说明：

- 会先编译 Electron 主进程
- 再启动 Vite 开发服务器
- 最后自动启动 Electron 窗口

## 构建

构建前端和 Electron 产物：

```bash
npm run build
```

相关输出：

- `dist/`
- `dist-electron/`

## 打包 Windows 绿色版

```bash
npm run dist:portable
```

默认输出目录：

- `release/`

## 导出游戏

在编辑器顶部点击 `导出游戏` 后，会生成一个独立目录，包含：

- `assets/`：当前工程实际使用到的视频资源
- `game.json`：导出后的剧情数据
- `game-data.js`：本地运行使用的数据脚本
- `game.js` / `style.css` / `index.html`：独立游玩界面
- `启动游戏.bat`：Windows 下直接打开游玩

注意：

- 导出前建议先修复所有素材失效和剧情校验警告
- 导出目录是独立成品，不依赖编辑器运行

## 常用脚本

```bash
npm run dev
npm run build
npm run build:electron
npm run dist:portable
npm run lint
```

## 说明

当前项目仍在持续迭代，界面、导出模板和交互细节会继续优化。
