import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

type ImportedAsset = {
  id: string
  name: string
  path: string
  duration: number
}

type PreviewProject = {
  title: string
  startNodeId: string
  assetFolderPath?: string
  nodes: Array<{
    id: string
    type: 'start' | 'video' | 'ending'
    title: string
    assetId?: string
    next?: string
    choices?: Array<{
      id: string
      text: string
      next: string
    }>
  }>
  assets: ImportedAsset[]
}

type AssetFolderResult = {
  folderPath: string
  assets: ImportedAsset[]
}

type SaveProjectResult = {
  canceled: boolean
  filePath?: string
}

type ExportGameResult = {
  canceled: boolean
  outputPath?: string
  exportedAssetCount?: number
}

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
let playerWindow: BrowserWindow | null = null
let previewProject: PreviewProject | null = null

function createWindow(route = '') {
  const browserWindow = new BrowserWindow({
    width: route === '#/player' ? 1280 : 1600,
    height: route === '#/player' ? 820 : 980,
    minWidth: route === '#/player' ? 980 : 1280,
    minHeight: route === '#/player' ? 640 : 800,
    backgroundColor: '#0c1118',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
    },
  })

  if (isDev) {
    browserWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
      console.error('[dev] failed to load renderer', {
        route,
        errorCode,
        errorDescription,
        validatedURL,
      })
    })

    browserWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
      const source = sourceId || 'renderer'
      console.log(`[renderer:${level}] ${source}:${line} ${message}`)
    })

    browserWindow.webContents.on('render-process-gone', (_event, details) => {
      console.error('[dev] renderer process gone', details)
    })
  }

  if (isDev) {
    browserWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}${route}`)
  } else {
    browserWindow.loadFile(path.join(__dirname, '../../dist/index.html'), {
      hash: route.replace('#/', '/'),
    })
  }

  return browserWindow
}

function createAssetId(fileName: string) {
  return `asset-${Buffer.from(fileName.toLowerCase()).toString('base64url')}`
}

function sanitizeFileName(value: string) {
  return value.replace(/[<>:"/\\|?*]+/g, '-').trim() || 'video-vn-game'
}

function normalizeExportFileName(fileName: string, fallbackId: string) {
  const extension = path.extname(fileName) || '.mp4'
  const baseName = path.basename(fileName, extension)
  return `${sanitizeFileName(baseName)}-${fallbackId}${extension}`
}

async function scanAssetFolder(folderPath: string): Promise<AssetFolderResult> {
  const entries = await readdir(folderPath, { withFileTypes: true })

  const assets = entries
    .filter((entry) => entry.isFile() && path.extname(entry.name).toLowerCase() === '.mp4')
    .map((entry) => ({
      id: createAssetId(entry.name),
      name: entry.name,
      path: path.join(folderPath, entry.name),
      duration: 0,
    }))

  return {
    folderPath,
    assets,
  }
}

async function selectAssetFolder() {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory'],
    title: '选择视频素材文件夹',
  })

  if (result.canceled || result.filePaths.length === 0) {
    return null
  }

  return scanAssetFolder(result.filePaths[0])
}

function isProjectFile(value: unknown): value is PreviewProject {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const candidate = value as Partial<PreviewProject>
  return (
    typeof candidate.title === 'string' &&
    typeof candidate.startNodeId === 'string' &&
    Array.isArray(candidate.assets) &&
    Array.isArray(candidate.nodes)
  )
}

async function openProjectFile() {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    title: '打开剧情工程',
    filters: [{ name: 'Video VN Project', extensions: ['json'] }],
  })

  if (result.canceled || result.filePaths.length === 0) {
    return null
  }

  const filePath = result.filePaths[0]
  const content = await readFile(filePath, 'utf8')
  const parsed = JSON.parse(content) as unknown

  if (!isProjectFile(parsed)) {
    throw new Error('工程文件格式无效')
  }

  return parsed
}

async function saveProjectFile(project: PreviewProject): Promise<SaveProjectResult> {
  const result = await dialog.showSaveDialog({
    title: '保存剧情工程',
    defaultPath: `${project.title || 'video-vn-project'}.json`,
    filters: [{ name: 'Video VN Project', extensions: ['json'] }],
  })

  if (result.canceled || !result.filePath) {
    return { canceled: true }
  }

  await writeFile(result.filePath, `${JSON.stringify(project, null, 2)}\n`, 'utf8')

  return {
    canceled: false,
    filePath: result.filePath,
  }
}

function createExportHtml(projectTitle: string) {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${projectTitle}</title>
    <link rel="stylesheet" href="./style.css" />
  </head>
  <body>
    <div id="app" class="player-shell">
      <div class="title-screen" id="title-screen">
        <div class="title-screen__backdrop"></div>
        <div class="title-screen__content">
          <p class="eyebrow">Interactive Cinema</p>
          <h1 id="game-title"></h1>
          <p class="title-screen__lede">从一段视频开始，在每一次停顿处替主角做选择，走进不同结局。</p>
          <div class="title-screen__actions">
            <button id="start-button" class="button button--primary">开始游戏</button>
          </div>
        </div>
      </div>

      <div class="stage hidden" id="stage-screen">
        <div class="decision-panel decision-panel--dock hidden" id="decision-panel">
          <button id="decision-toggle" class="decision-panel__toggle decision-panel__toggle--fab">↺</button>
          <div class="decision-panel__body" id="decision-body">
            <div id="decision-list" class="decision-panel__list"></div>
          </div>
        </div>
        <video id="player-video" class="player-video" controls autoplay></video>
        <div class="choice-overlay hidden" id="choice-panel">
          <div id="choice-list" class="choice-list"></div>
        </div>
      </div>

      <div class="ending-screen hidden" id="ending-screen">
        <div class="ending-screen__glow"></div>
        <div class="ending-screen__content">
          <p class="eyebrow">Ending Reached</p>
          <h1 id="ending-title"></h1>
          <p class="ending-screen__lede">这一条分支已经走到尽头。你可以回到标题，或者直接再次开始，看看另一条命运线会把故事带到哪里。</p>
          <div class="ending-screen__actions">
            <button id="restart-button" class="button button--primary">再来一次</button>
            <button id="back-title-button" class="button">返回标题</button>
          </div>
          <div class="ending-screen__history">
            <p class="eyebrow">Recent Endings</p>
            <div id="ending-history" class="ending-screen__chips"></div>
          </div>
          <div class="decision-panel hidden" id="ending-decision-panel">
            <button id="ending-decision-toggle" class="decision-panel__toggle decision-panel__toggle--fab">↺</button>
            <div class="decision-panel__body" id="ending-decision-body">
              <div id="ending-decision-list" class="decision-panel__list"></div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <script src="./game-data.js"></script>
    <script src="./game.js"></script>
  </body>
</html>
`
}

function createExportGameDataJs(project: PreviewProject) {
  return `window.__VIDEO_VN_GAME__ = ${JSON.stringify(project, null, 2)}\n`
}

function createExportCss() {
  return `:root {
  --bg: #171611;
  --bg-panel: rgba(32, 30, 26, 0.9);
  --bg-panel-strong: rgba(24, 23, 20, 0.96);
  --line: rgba(201, 196, 184, 0.14);
  --line-strong: rgba(138, 107, 74, 0.26);
  --text: #e8e4dc;
  --text-soft: #b9b2a4;
  --accent: #8a6b4a;
  --accent-soft: #d2c4ad;
  --accent-alt: #4a7c8a;
  --shadow: 0 28px 72px rgba(0, 0, 0, 0.24);
  --font-body: 'Noto Sans SC', 'Source Han Sans SC', 'Microsoft YaHei', sans-serif;
  --font-heading: 'Noto Serif SC', 'Source Han Serif SC', 'Songti SC', serif;
}

* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; }
body {
  min-height: 100vh;
  font-family: var(--font-body);
  color: var(--text);
  background:
    radial-gradient(circle at top left, rgba(138, 107, 74, 0.16), transparent 28%),
    radial-gradient(circle at bottom right, rgba(74, 124, 138, 0.08), transparent 22%),
    linear-gradient(135deg, #14130f, #1d1b17 44%, #171611 100%);
  background-attachment: fixed;
}

.hidden { display: none !important; }
.player-shell { min-height: 100vh; display: grid; place-items: center; padding: 1.5rem; }

.title-screen, .ending-screen {
  position: relative;
  overflow: hidden;
  width: min(100%, 1100px);
  min-height: min(86vh, 860px);
  border-radius: 34px;
  border: 1px solid rgba(244, 239, 225, 0.12);
  background: linear-gradient(180deg, rgba(24, 23, 20, 0.88), rgba(24, 23, 20, 0.96));
  box-shadow: var(--shadow);
  backdrop-filter: blur(18px);
}

.title-screen__backdrop, .ending-screen__glow {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(circle at top left, rgba(138, 107, 74, 0.2), transparent 24%),
    radial-gradient(circle at 80% 18%, rgba(210, 196, 173, 0.08), transparent 18%),
    linear-gradient(135deg, rgba(255, 255, 255, 0.03), transparent 50%);
}

.ending-screen__glow {
  background:
    radial-gradient(circle at top, rgba(136, 212, 152, 0.22), transparent 22%),
    radial-gradient(circle at 80% 30%, rgba(138, 107, 74, 0.1), transparent 18%),
    linear-gradient(135deg, rgba(255, 255, 255, 0.03), transparent 50%);
}

.title-screen__content, .ending-screen__content {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1.4rem;
  min-height: inherit;
  padding: clamp(2rem, 5vw, 4rem);
}

.eyebrow {
  margin: 0 0 0.2rem;
  color: var(--accent-soft);
  text-transform: uppercase;
  letter-spacing: 0.12em;
  font-size: 0.74rem;
}

h1, h2, h3 { margin: 0; font-family: var(--font-heading); font-weight: 600; }
h1 { font-size: clamp(3rem, 9vw, 5.8rem); line-height: 0.94; max-width: 10ch; }
h2 { font-size: clamp(1.4rem, 2.2vw, 2.2rem); }
h3 { font-size: clamp(1.1rem, 1.6vw, 1.6rem); }

.title-screen__lede, .ending-screen__lede {
  margin: 0;
  max-width: 54ch;
  font-size: clamp(1rem, 1.8vw, 1.14rem);
  line-height: 1.8;
  color: var(--text-soft);
}

.title-screen__actions, .ending-screen__actions {
  display: flex;
  gap: 0.9rem;
  flex-wrap: wrap;
}

.button {
  border: 1px solid rgba(201, 196, 184, 0.16);
  border-radius: 999px;
  padding: 0.78rem 1.15rem;
  cursor: pointer;
  color: var(--text);
  background: rgba(232, 228, 220, 0.04);
  transition: transform 160ms ease, border-color 160ms ease, background 160ms ease;
}

.button:hover {
  transform: translateY(-1px);
  border-color: rgba(138, 107, 74, 0.46);
  background: rgba(138, 107, 74, 0.12);
}

.button--primary {
  background: rgba(138, 107, 74, 0.18);
  color: var(--text);
  border-color: rgba(138, 107, 74, 0.36);
}

.button--primary:hover {
  background: rgba(138, 107, 74, 0.28);
  border-color: rgba(138, 107, 74, 0.56);
}

.stage {
  position: relative;
  overflow: hidden;
  width: min(100%, 1280px);
  aspect-ratio: 16 / 9;
  border-radius: 30px;
  border: 1px solid rgba(244, 239, 225, 0.12);
  background: radial-gradient(circle at top, rgba(138, 107, 74, 0.16), transparent 30%), #0a0908;
  box-shadow: var(--shadow);
  backdrop-filter: blur(18px);
}

.player-video { width: 100%; height: 100%; object-fit: cover; background: #0a0908; }

.decision-panel {
  width: min(100%, 620px);
  border-radius: 22px;
  border: 1px solid rgba(244, 239, 225, 0.1);
  background: rgba(24, 23, 20, 0.24);
  overflow: hidden;
  backdrop-filter: blur(16px);
}

.decision-panel--dock {
  position: absolute;
  top: 1.25rem;
  left: 1.25rem;
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  z-index: 3;
  width: auto;
  min-width: 0;
  margin-top: 0;
  padding: 0;
  overflow: visible;
  background: transparent;
  border: 0;
  box-shadow: none;
  backdrop-filter: none;
}

.decision-panel--open.decision-panel--dock {
  width: min(300px, calc(100% - 2.5rem));
}

.decision-panel--closed {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  width: auto;
  min-width: 0;
  margin-top: 0;
  padding: 0;
  background: transparent;
  border: 0;
  box-shadow: none;
  backdrop-filter: none;
}

.decision-panel__toggle {
  width: 46px;
  height: 46px;
  text-align: center;
  border: 1px solid rgba(244, 239, 225, 0.14);
  border-radius: 999px;
  padding: 0;
  cursor: pointer;
  color: var(--text);
  font-size: 1.25rem;
  line-height: 1;
  background: rgba(24, 23, 20, 0.42);
  transition: transform 160ms ease, border-color 160ms ease, background 160ms ease;
}

.decision-panel__toggle:hover {
  transform: translateY(-1px);
  border-color: rgba(138, 107, 74, 0.46);
  background: rgba(138, 107, 74, 0.18);
}

.decision-panel__body {
  margin-top: 0.65rem;
  padding: 0.95rem 1rem 1rem;
  border-radius: 18px;
  border: 1px solid rgba(244, 239, 225, 0.08);
  background: rgba(24, 23, 20, 0.22);
  backdrop-filter: blur(16px);
}

.decision-panel__list { display: flex; flex-direction: column; gap: 0.65rem; margin-top: 0.7rem; }

.decision-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.85rem;
  padding: 0.82rem 0.92rem;
  border: 0;
  cursor: pointer;
  color: var(--text);
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.08);
  transition: transform 160ms ease, background 160ms ease;
}

.decision-item:hover {
  transform: translateY(-1px);
  background: rgba(138, 107, 74, 0.14);
}

.decision-item__index {
  display: inline-grid;
  place-items: center;
  width: 1.9rem;
  height: 1.9rem;
  border-radius: 999px;
  background: rgba(138, 107, 74, 0.18);
  color: var(--accent-soft);
  flex: 0 0 auto;
  font-size: 0.88rem;
}

.decision-item__meta {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.decision-item__choice {
  color: var(--text-soft);
  font-size: 0.82rem;
}

.choice-overlay {
  position: absolute;
  right: 1.25rem;
  bottom: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  width: min(320px, calc(100% - 2.5rem));
  padding: 0.75rem;
  border-radius: 20px;
  border: 1px solid rgba(244, 239, 225, 0.08);
  background: rgba(24, 23, 20, 0.22);
  backdrop-filter: blur(14px);
  animation: choiceReveal 280ms ease;
}

@keyframes choiceReveal {
  from { opacity: 0; transform: translateY(14px); }
  to { opacity: 1; transform: translateY(0); }
}

.choice-list { display: flex; flex-direction: column; gap: 0.6rem; }

.choice-button {
  width: 100%;
  text-align: left;
  border: 1px solid rgba(244, 239, 225, 0.1);
  border-radius: 16px;
  padding: 0.8rem 0.95rem;
  cursor: pointer;
  color: var(--text);
  background: rgba(255, 255, 255, 0.08);
  display: flex;
  align-items: center;
  justify-content: space-between;
  transition: transform 160ms ease, border-color 160ms ease, background 160ms ease;
}

.choice-button::after {
  content: '›';
  font-size: 1.5rem;
  line-height: 1;
  color: var(--accent-soft);
}

.choice-button:hover {
  transform: translateY(-1px);
  border-color: rgba(138, 107, 74, 0.36);
  background: rgba(138, 107, 74, 0.14);
}

.ending-screen__history {
  width: min(100%, 620px);
  padding: 1rem 1.1rem;
  border-radius: 22px;
  border: 1px solid rgba(244, 239, 225, 0.1);
  background: rgba(255, 255, 255, 0.04);
}

.ending-screen__history p { margin: 0.55rem 0 0; color: var(--text-soft); }

.ending-screen__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
  margin-top: 0.75rem;
}

.ending-chip {
  display: inline-flex;
  align-items: center;
  padding: 0.55rem 0.85rem;
  border-radius: 999px;
  color: #172119;
  background: linear-gradient(135deg, rgba(136, 212, 152, 0.92), rgba(198, 242, 207, 0.88));
  font-size: 0.88rem;
}

@media (max-width: 760px) {
  .player-shell { padding: 0.9rem; }
  .title-screen, .ending-screen { min-height: auto; border-radius: 22px; }
  .title-screen h1, .ending-screen h1 { max-width: none; }
  .choice-overlay { left: 1rem; right: 1rem; width: auto; bottom: 1rem; }
  .decision-panel--dock { width: calc(100% - 2rem); left: 1rem; top: 1rem; }
}
`
}

function createExportJs() {
  return `const state = {
  project: null,
  currentNodeId: null,
  screen: 'title',
  decisionHistory: [],
  endingHistory: [],
  decisionPanelOpen: false,
  endingDecisionPanelOpen: false,
}

const gameData = window.__VIDEO_VN_GAME__ || null
const titleScreen = document.getElementById('title-screen')
const stageScreen = document.getElementById('stage-screen')
const endingScreen = document.getElementById('ending-screen')
const startButton = document.getElementById('start-button')
const restartButton = document.getElementById('restart-button')
const playerVideo = document.getElementById('player-video')
const gameTitle = document.getElementById('game-title')
const endingTitle = document.getElementById('ending-title')
const choicePanel = document.getElementById('choice-panel')
const choiceList = document.getElementById('choice-list')
const decisionPanel = document.getElementById('decision-panel')
const decisionToggle = document.getElementById('decision-toggle')
const decisionBody = document.getElementById('decision-body')
const decisionList = document.getElementById('decision-list')
const endingHistory = document.getElementById('ending-history')
const backTitleButton = document.getElementById('back-title-button')
const endingDecisionPanel = document.getElementById('ending-decision-panel')
const endingDecisionToggle = document.getElementById('ending-decision-toggle')
const endingDecisionBody = document.getElementById('ending-decision-body')
const endingDecisionList = document.getElementById('ending-decision-list')

function findNode(nodeId) {
  return state.project.nodes.find((node) => node.id === nodeId)
}

function resolvePlayableNode() {
  const currentNode = findNode(state.currentNodeId)
  if (!currentNode) return null
  return currentNode.type === 'start' ? findNode(currentNode.next) : currentNode
}

function findAsset(assetId) {
  return state.project.assets.find((asset) => asset.id === assetId)
}

function showScreen(screen) {
  state.screen = screen
  if (titleScreen) titleScreen.classList.toggle('hidden', screen !== 'title')
  if (stageScreen) stageScreen.classList.toggle('hidden', screen !== 'stage')
  if (endingScreen) endingScreen.classList.toggle('hidden', screen !== 'ending')
}

function syncDecisionPanels() {
  const hasHistory = state.decisionHistory.length > 0
  if (decisionPanel) decisionPanel.classList.toggle('hidden', !hasHistory || state.screen !== 'stage')
  if (endingDecisionPanel) endingDecisionPanel.classList.toggle('hidden', !hasHistory || state.screen !== 'ending')
  if (decisionPanel) {
    decisionPanel.classList.toggle('decision-panel--open', state.decisionPanelOpen)
    decisionPanel.classList.toggle('decision-panel--closed', !state.decisionPanelOpen)
  }
  if (endingDecisionPanel) {
    endingDecisionPanel.classList.toggle('decision-panel--open', state.endingDecisionPanelOpen)
    endingDecisionPanel.classList.toggle('decision-panel--closed', !state.endingDecisionPanelOpen)
  }
  if (decisionBody) decisionBody.classList.toggle('hidden', !state.decisionPanelOpen)
  if (endingDecisionBody) endingDecisionBody.classList.toggle('hidden', !state.endingDecisionPanelOpen)
  if (decisionToggle) decisionToggle.textContent = state.decisionPanelOpen ? '×' : '↺'
  if (endingDecisionToggle) endingDecisionToggle.textContent = state.endingDecisionPanelOpen ? '×' : '↺'
}

function renderDecisionHistory() {
  const renderTarget = (container) => {
    if (!container) return
    container.innerHTML = ''
    state.decisionHistory.forEach((item, index) => {
      const button = document.createElement('button')
      button.className = 'decision-item'
      button.innerHTML = '<span class="decision-item__index">' + (index + 1) + '</span>' +
        '<span class="decision-item__meta">' +
        '<strong>' + item.title + '</strong>' +
        '<span class="decision-item__choice">上次选择：' + item.lastChoice + '</span>' +
        '</span>'
      button.addEventListener('click', () => replayDecision(item.nodeId))
      container.appendChild(button)
    })
  }

  renderTarget(decisionList)
  renderTarget(endingDecisionList)
  syncDecisionPanels()
}

function rememberDecision(node, choiceText) {
  state.decisionHistory = [
    { nodeId: node.id, title: node.title, lastChoice: choiceText || '未选择' },
    ...state.decisionHistory.filter((item) => item.nodeId !== node.id),
  ].slice(0, 8)
  renderDecisionHistory()
}

function rememberEnding(title) {
  state.endingHistory = [title, ...state.endingHistory.filter((item) => item !== title)].slice(0, 6)
  if (!endingHistory) return
  endingHistory.innerHTML = ''
  state.endingHistory.forEach((item) => {
    const chip = document.createElement('span')
    chip.className = 'ending-chip'
    chip.textContent = item
    endingHistory.appendChild(chip)
  })
}

function replayDecision(nodeId) {
  state.currentNodeId = nodeId
  showScreen('stage')
  if (choicePanel) choicePanel.classList.add('hidden')
  playCurrentNode({ revealChoicesImmediately: true })
}

function renderChoices(node) {
  if (!choiceList || !choicePanel) return
  choiceList.innerHTML = ''
  const choices = node.choices || []
  if (choices.length === 0) {
    choicePanel.classList.add('hidden')
    endingTitle.textContent = node.title
    rememberEnding(node.title)
    showScreen('ending')
    syncDecisionPanels()
    return
  }

  choices.forEach((choice) => {
    const button = document.createElement('button')
    button.className = 'choice-button'
    button.textContent = choice.text
    button.addEventListener('click', () => {
      rememberDecision(node, choice.text)
      choicePanel.classList.add('hidden')
      state.currentNodeId = choice.next
      playCurrentNode()
    })
    choiceList.appendChild(button)
  })
  choicePanel.classList.remove('hidden')
}

function playCurrentNode(options = {}) {
  const node = resolvePlayableNode()
  if (!node) {
    if (endingTitle) endingTitle.textContent = '未找到可播放节点'
    showScreen('ending')
    syncDecisionPanels()
    return
  }

  const asset = findAsset(node.assetId)
  if (!asset) {
    if (endingTitle) endingTitle.textContent = node.title + '（素材缺失）'
    showScreen('ending')
    syncDecisionPanels()
    return
  }

  if (!playerVideo) return
  if (choicePanel) choicePanel.classList.add('hidden')
  playerVideo.src = asset.path
  playerVideo.currentTime = 0
  playerVideo.play().catch(() => {})
  showScreen('stage')
  syncDecisionPanels()

  if (options.revealChoicesImmediately && (node.choices || []).length > 0) {
    renderChoices(node)
    return
  }

  playerVideo.onended = () => {
    if (node.type === 'ending') {
      if (endingTitle) endingTitle.textContent = node.title
      rememberEnding(node.title)
      showScreen('ending')
      syncDecisionPanels()
      return
    }

    renderChoices(node)
  }
}

async function bootstrap() {
  state.project = gameData
  if (!state.project) {
    throw new Error('游戏数据未加载')
  }
  if (gameTitle) gameTitle.textContent = state.project.title
  state.currentNodeId = state.project.startNodeId
  renderDecisionHistory()

  if (startButton) {
    startButton.addEventListener('click', () => {
      state.currentNodeId = state.project.startNodeId
      state.decisionHistory = []
      renderDecisionHistory()
      playCurrentNode()
    })
  }

  if (restartButton) {
    restartButton.addEventListener('click', () => {
      state.currentNodeId = state.project.startNodeId
      state.decisionHistory = []
      renderDecisionHistory()
      playCurrentNode()
    })
  }

  if (backTitleButton) {
    backTitleButton.addEventListener('click', () => {
      showScreen('title')
      syncDecisionPanels()
    })
  }

  if (decisionToggle) {
    decisionToggle.addEventListener('click', () => {
      state.decisionPanelOpen = !state.decisionPanelOpen
      syncDecisionPanels()
    })
  }

  if (endingDecisionToggle) {
    endingDecisionToggle.addEventListener('click', () => {
      state.endingDecisionPanelOpen = !state.endingDecisionPanelOpen
      syncDecisionPanels()
    })
  }

  showScreen('title')
  syncDecisionPanels()
}

bootstrap().catch((error) => {
  console.error(error)
  endingTitle.textContent = '游戏加载失败'
  showScreen('ending')
})
`
}

function createLaunchScript() {
  return `@echo off
setlocal
start "" "%~dp0index.html"
`
}

async function exportGame(project: PreviewProject): Promise<ExportGameResult> {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory'],
    title: '选择导出游戏目录',
  })

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true }
  }

  const missingAssets = project.nodes.filter((node) => node.assetId && !project.assets.some((asset) => asset.id === node.assetId))
  if (missingAssets.length > 0) {
    throw new Error('当前工程存在素材失效节点，请先修复后再导出游戏')
  }

  const usedAssets = project.assets.filter((asset) => project.nodes.some((node) => node.assetId === asset.id))
  const exportRoot = path.join(result.filePaths[0], sanitizeFileName(project.title))
  const assetsDir = path.join(exportRoot, 'assets')

  await rm(exportRoot, { recursive: true, force: true })
  await mkdir(assetsDir, { recursive: true })

  const exportedAssets = await Promise.all(
    usedAssets.map(async (asset) => {
      const exportedFileName = normalizeExportFileName(asset.name, asset.id)
      await copyFile(asset.path, path.join(assetsDir, exportedFileName))

      return {
        ...asset,
        path: `./assets/${exportedFileName}`,
      }
    }),
  )

  const exportedProject: PreviewProject = {
    ...project,
    assets: exportedAssets,
  }

  await writeFile(path.join(exportRoot, 'game.json'), `${JSON.stringify(exportedProject, null, 2)}\n`, 'utf8')
  await writeFile(path.join(exportRoot, 'index.html'), createExportHtml(project.title), 'utf8')
  await writeFile(path.join(exportRoot, 'style.css'), createExportCss(), 'utf8')
  await writeFile(path.join(exportRoot, 'game-data.js'), createExportGameDataJs(exportedProject), 'utf8')
  await writeFile(path.join(exportRoot, 'game.js'), createExportJs(), 'utf8')
  await writeFile(path.join(exportRoot, '启动游戏.bat'), createLaunchScript(), 'utf8')

  return {
    canceled: false,
    outputPath: exportRoot,
    exportedAssetCount: exportedAssets.length,
  }
}

function registerIpc() {
  ipcMain.handle('assets:select-folder', async () => selectAssetFolder())
  ipcMain.handle('assets:refresh-folder', async (_event, folderPath: string) => scanAssetFolder(folderPath))
  ipcMain.handle('project:open', async () => openProjectFile())
  ipcMain.handle('project:save', async (_event, project: PreviewProject) => saveProjectFile(project))
  ipcMain.handle('game:export', async (_event, project: PreviewProject) => exportGame(project))

  ipcMain.handle('preview:open', async (_event, project: PreviewProject) => {
    previewProject = project

    if (playerWindow && !playerWindow.isDestroyed()) {
      playerWindow.focus()
      playerWindow.webContents.reload()
      return true
    }

    playerWindow = createWindow('#/player')
    playerWindow.on('closed', () => {
      playerWindow = null
    })
    return true
  })

  ipcMain.handle('preview:get-project', async () => previewProject)
}

app.whenReady().then(() => {
  registerIpc()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
