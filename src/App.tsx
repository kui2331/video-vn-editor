import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReactFlow, {
  Background,
  ConnectionLineType,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  type Connection,
  type Edge,
  type Node,
  type NodeDragHandler,
  type NodeProps,
  type OnEdgesDelete,
  type Viewport,
  type ReactFlowInstance,
} from 'reactflow'
import 'reactflow/dist/style.css'
import './index.css'
import type { AssetFolderResult, AssetItem, Choice, ProjectFile, ProjectNode } from './types'
import { sampleProject } from './sampleProject'

type ValidationResult = {
  level: 'ok' | 'warn'
  message: string
}

type ThumbnailState = 'loading' | 'ready' | 'error'

type AssetThumbnail = {
  status: ThumbnailState
  url?: string
}

type FlowNodeData = {
  node: ProjectNode
  thumbnail?: AssetThumbnail
  assetStatus?: 'unbound' | 'missing' | 'ready'
}

const thumbnailCache = new Map<string, string | null>()

function routeFromHash() {
  return window.location.hash === '#/player' ? 'player' : 'editor'
}

function normalizeMediaPath(filePath: string) {
  if (filePath.startsWith('file://') || filePath.startsWith('http')) {
    return filePath
  }

  const normalized = filePath.replace(/\\/g, '/')
  return `file:///${normalized}`
}

function nodeAccent(type: ProjectNode['type']) {
  if (type === 'start') return '#f4d35e'
  if (type === 'ending') return '#88d498'
  return '#f77f00'
}

function createVideoThumbnail(src: string) {
  return new Promise<string>((resolve, reject) => {
    const video = document.createElement('video')
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')

    if (!context) {
      reject(new Error('无法创建缩略图画布'))
      return
    }

    let settled = false

    const cleanup = () => {
      video.removeAttribute('src')
      video.load()
      video.onloadedmetadata = null
      video.onseeked = null
      video.onerror = null
    }

    const resolveOnce = (value: string) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(value)
    }

    const rejectOnce = (error: Error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }

    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    video.src = src

    video.onloadedmetadata = () => {
      const width = Math.max(1, video.videoWidth)
      const height = Math.max(1, video.videoHeight)
      canvas.width = width
      canvas.height = height

      const targetTime = Number.isFinite(video.duration) && video.duration > 0.12 ? 0.12 : 0

      if (targetTime === 0) {
        context.drawImage(video, 0, 0, width, height)
        resolveOnce(canvas.toDataURL('image/jpeg', 0.82))
        return
      }

      video.currentTime = targetTime
    }

    video.onseeked = () => {
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      resolveOnce(canvas.toDataURL('image/jpeg', 0.82))
    }

    video.onerror = () => {
      rejectOnce(new Error('视频首帧读取失败'))
    }
  })
}

function StoryNode({ data, selected }: NodeProps<FlowNodeData>) {
  const { node, thumbnail, assetStatus } = data
  const choiceCount = (node.choices ?? []).length

  return (
    <div className={`flow-card ${selected ? 'flow-card--selected' : ''} ${assetStatus === 'missing' ? 'flow-card--missing' : ''}`}>
      <Handle className="flow-handle flow-handle--target" type="target" position={Position.Top} />
      {node.type === 'start' ? <div className="flow-thumb flow-thumb--start">START</div> : null}
      {node.type !== 'start' ? (
        <div className={`flow-thumb ${thumbnail?.status === 'error' ? 'flow-thumb--empty' : ''}`}>
          {thumbnail?.status === 'ready' && thumbnail.url ? (
            <img src={thumbnail.url} alt="" />
          ) : thumbnail?.status === 'loading' ? (
            <span>生成预览中</span>
          ) : (
            <span>暂无视频预览</span>
          )}
        </div>
      ) : null}
      <span className="flow-card__type">{node.type}</span>
      <strong>{node.title}</strong>
      <span>
        {assetStatus === 'missing'
          ? '素材失效 / 文件缺失'
          : node.assetId ?? '未绑定视频'}
      </span>
      {assetStatus === 'missing' ? <em className="flow-card__warning">视频素材已失效</em> : null}

      {node.type === 'start' ? (
        <Handle
          id="next"
          className="flow-handle flow-handle--start"
          type="source"
          position={Position.Bottom}
          style={{ left: '50%' }}
        />
      ) : null}

      {node.type === 'video'
        ? (node.choices ?? []).map((choice, index) => (
            <Handle
              key={choice.id}
              id={choice.id}
              className="flow-handle flow-handle--choice"
              type="source"
              position={Position.Bottom}
              style={{ left: `${((index + 1) * 100) / (choiceCount + 1)}%` }}
            />
          ))
        : null}
    </div>
  )
}

const nodeTypes = {
  storyNode: StoryNode,
}

function buildFlowNodes(project: ProjectFile, thumbnails: Record<string, AssetThumbnail>): Node<FlowNodeData>[] {
  const assetIds = new Set(project.assets.map((asset) => asset.id))

  return project.nodes.map((node) => ({
    ...(node.assetId && !assetIds.has(node.assetId)
      ? {
          className: 'flow-node--missing',
        }
      : {}),
    id: node.id,
    type: 'storyNode',
    position: node.position,
    data: {
      node,
      thumbnail: node.assetId ? thumbnails[node.assetId] : undefined,
      assetStatus: !node.assetId ? 'unbound' : assetIds.has(node.assetId) ? 'ready' : 'missing',
    },
    style: {
      width: 220,
      borderRadius: 22,
      border: `1px solid ${node.assetId && !assetIds.has(node.assetId) ? '#ff7b7b' : nodeAccent(node.type)}`,
      background: node.assetId && !assetIds.has(node.assetId)
        ? 'linear-gradient(180deg, rgba(62, 15, 15, 0.96), rgba(27, 10, 10, 0.94))'
        : 'rgba(10, 14, 20, 0.92)',
      color: '#f4efe1',
      boxShadow: node.assetId && !assetIds.has(node.assetId)
        ? '0 18px 40px rgba(84, 10, 10, 0.34)'
        : '0 18px 40px rgba(2, 6, 12, 0.32)',
    },
  }))
}

function buildFlowEdges(project: ProjectFile): Edge[] {
  return project.nodes.flatMap((node) => {
    if (node.type === 'start' && node.next) {
      const startEdge: Edge = {
        id: `${node.id}-next`,
        source: node.id,
        sourceHandle: 'next',
        target: node.next,
        label: '进入剧情',
        animated: true,
        type: 'smoothstep',
        markerEnd: { type: MarkerType.ArrowClosed, color: '#f4d35e' },
        style: { stroke: '#f4d35e', strokeWidth: 2 },
        labelStyle: { fill: '#f4efe1', fontSize: 12 },
      }

      return [startEdge]
    }

    return (node.choices ?? [])
      .filter((choice) => choice.next)
      .map((choice, index) => {
        const edge: Edge = {
          id: `${node.id}-${choice.id}`,
          source: node.id,
          sourceHandle: choice.id,
          target: choice.next,
          label: `${index + 1}. ${choice.text}`,
          animated: true,
          type: 'smoothstep',
          markerEnd: { type: MarkerType.ArrowClosed, color: '#f77f00' },
          style: { stroke: '#f77f00', strokeWidth: 2 },
          labelStyle: { fill: '#f4efe1', fontSize: 12 },
        }

        return edge
      })
  })
}

function validateProject(project: ProjectFile): ValidationResult[] {
  const nodeIds = new Set(project.nodes.map((node) => node.id))
  const assetIds = new Set(project.assets.map((asset) => asset.id))
  const messages: ValidationResult[] = []

  if (!nodeIds.has(project.startNodeId)) {
    messages.push({ level: 'warn', message: '工程缺少有效的开始节点。' })
  }

  project.nodes.forEach((node) => {
    if ((node.type === 'video' || node.type === 'ending') && !node.assetId) {
      messages.push({ level: 'warn', message: `${node.title} 还没有绑定视频素材` })
    } else if (node.assetId && !assetIds.has(node.assetId)) {
      messages.push({ level: 'warn', message: `${node.title} 绑定的视频素材已失效或不在当前素材库中` })
    }

    if (node.type === 'start') {
      if (!node.next) {
        messages.push({ level: 'warn', message: `${node.title} 还没有连接到第一个剧情节点` })
      } else if (!nodeIds.has(node.next)) {
        messages.push({ level: 'warn', message: `开始节点连接到了不存在的节点 ${node.next}` })
      }
    }

    ;(node.choices ?? []).forEach((choice) => {
      if (!choice.next) {
        messages.push({ level: 'warn', message: `${node.title} 的选项“${choice.text}”还没有连接目标` })
      } else if (!nodeIds.has(choice.next)) {
        messages.push({
          level: 'warn',
          message: `${node.title} 的选项“${choice.text}”连接到了不存在的节点 ${choice.next}`,
        })
      }
    })
  })

  if (messages.length === 0) {
    return [{ level: 'ok', message: '当前工程校验通过，可以进入试玩。' }]
  }

  return messages
}

function exportProject(project: ProjectFile) {
  const file = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${project.title || 'video-vn-project'}.json`
  anchor.click()
  URL.revokeObjectURL(url)
}

function createChoice(index: number): Choice {
  const suffix = `${Date.now()}-${index}`

  return {
    id: `choice-${suffix}`,
    text: `选项 ${String.fromCharCode(65 + (index % 26))}`,
    next: '',
  }
}

function createNode(type: ProjectNode['type'], index: number): ProjectNode {
  const suffix = `${Date.now()}-${index}`

  if (type === 'start') {
    return {
      id: `start-${suffix}`,
      type,
      title: '新的开始',
      position: { x: 100, y: 100 },
      next: '',
    }
  }

  return {
    id: `${type}-${suffix}`,
    type,
    title: type === 'video' ? '新视频节点' : '新结局',
    position: { x: 220 + index * 40, y: 180 + index * 20 },
    assetId: '',
    choices:
      type === 'video'
        ? [
            createChoice(index * 2),
            createChoice(index * 2 + 1),
          ]
        : [],
  }
}

function createEmptyProject(): ProjectFile {
  const startNode = createNode('start', 0)

  return {
    title: '未命名剧情',
    startNodeId: startNode.id,
    assets: [],
    nodes: [startNode],
  }
}

function duplicateNode(node: ProjectNode, index: number): ProjectNode {
  const suffix = `${Date.now()}-${index}`

  if (node.type === 'start') {
    return {
      id: `start-${suffix}`,
      type: 'start',
      title: `${node.title} 副本`,
      position: {
        x: node.position.x + 80,
        y: node.position.y + 40,
      },
      next: node.next ?? '',
    }
  }

  return {
    ...node,
    id: `${node.type}-${suffix}`,
    title: `${node.title} 副本`,
    position: {
      x: node.position.x + 80,
      y: node.position.y + 40,
    },
    choices: (node.choices ?? []).map((choice, choiceIndex) => ({
      ...choice,
      id: `choice-${choiceIndex}-${suffix}`,
    })),
  }
}

function removeNodeFromProject(project: ProjectFile, nodeId: string): ProjectFile {
  const nextNodes = project.nodes
    .filter((node) => node.id !== nodeId)
    .map((node) => {
      if (node.type === 'start') {
        return {
          ...node,
          next: node.next === nodeId ? '' : node.next,
        }
      }

      if (node.type === 'video') {
        return {
          ...node,
          choices: (node.choices ?? []).map((choice) => ({
            ...choice,
            next: choice.next === nodeId ? '' : choice.next,
          })),
        }
      }

      return node
    })

  const fallbackStartNode = nextNodes.find((node) => node.type === 'start')
  const nextStartNodeId =
    project.startNodeId === nodeId ? fallbackStartNode?.id ?? nextNodes[0]?.id ?? '' : project.startNodeId

  return {
    ...project,
    startNodeId: nextStartNodeId,
    nodes: nextNodes,
  }
}

function applyConnection(project: ProjectFile, connection: Connection): ProjectFile {
  if (!connection.source || !connection.target) {
    return project
  }

  const source = connection.source
  const target = connection.target
  const sourceHandle = connection.sourceHandle

  return {
    ...project,
    nodes: project.nodes.map((node) => {
      if (node.id !== source) {
        return node
      }

      if (node.type === 'start') {
        return {
          ...node,
          next: target,
        }
      }

      if (node.type === 'video' && sourceHandle) {
        return {
          ...node,
          choices: (node.choices ?? []).map((choice) =>
            choice.id === sourceHandle ? { ...choice, next: target } : choice,
          ),
        }
      }

      return node
    }),
  }
}

function removeEdgeFromProject(project: ProjectFile, edge: Edge): ProjectFile {
  return {
    ...project,
    nodes: project.nodes.map((node) => {
      if (node.id !== edge.source) {
        return node
      }

      if (node.type === 'start' && edge.sourceHandle === 'next') {
        return {
          ...node,
          next: '',
        }
      }

      if (node.type === 'video' && edge.sourceHandle) {
        return {
          ...node,
          choices: (node.choices ?? []).map((choice) =>
            choice.id === edge.sourceHandle ? { ...choice, next: '' } : choice,
          ),
        }
      }

      return node
    }),
  }
}

function EditorApp() {
  const reactFlowRef = useRef<ReactFlowInstance<FlowNodeData, Edge> | null>(null)
  const [project, setProject] = useState<ProjectFile>(sampleProject)
  const [selectedNodeId, setSelectedNodeId] = useState<string>(sampleProject.startNodeId)
  const [validation, setValidation] = useState<ValidationResult[]>(validateProject(sampleProject))
  const [status, setStatus] = useState('已载入演示工程，先用它搭好分支结构。')
  const [projectFilePath, setProjectFilePath] = useState<string | null>(null)
  const [thumbnails, setThumbnails] = useState<Record<string, AssetThumbnail>>({})

  const nodes = useMemo(() => buildFlowNodes(project, thumbnails), [project, thumbnails])
  const edges = useMemo(() => buildFlowEdges(project), [project])
  const selectedNode = project.nodes.find((node) => node.id === selectedNodeId) ?? project.nodes[0]

  useEffect(() => {
    setValidation(validateProject(project))
  }, [project])

  useEffect(() => {
    if (!project.nodes.some((node) => node.id === selectedNodeId)) {
      setSelectedNodeId(project.startNodeId)
    }
  }, [project, selectedNodeId])

  useEffect(() => {
    let cancelled = false

    setThumbnails(() => {
      const nextEntries = project.assets.map((asset) => {
        const cached = thumbnailCache.get(asset.path)

        if (cached) {
          return [asset.id, { status: 'ready' as const, url: cached }]
        }

        if (cached === null) {
          return [asset.id, { status: 'error' as const }]
        }

        return [asset.id, { status: 'loading' as const }]
      })

      return Object.fromEntries(nextEntries)
    })

    project.assets.forEach((asset) => {
      if (thumbnailCache.has(asset.path)) {
        return
      }

      createVideoThumbnail(normalizeMediaPath(asset.path))
        .then((url) => {
          thumbnailCache.set(asset.path, url)
          if (cancelled) return

          setThumbnails((current) => ({
            ...current,
            [asset.id]: { status: 'ready', url },
          }))
        })
        .catch(() => {
          thumbnailCache.set(asset.path, null)
          if (cancelled) return

          setThumbnails((current) => ({
            ...current,
            [asset.id]: { status: 'error' },
          }))
        })
    })

    return () => {
      cancelled = true
    }
  }, [project.assets])

  const updateNode = (nodeId: string, updater: (node: ProjectNode) => ProjectNode) => {
    setProject((current) => ({
      ...current,
      nodes: current.nodes.map((node) => (node.id === nodeId ? updater(node) : node)),
    }))
  }

  const handleNodeDragStop: NodeDragHandler = (_event, draggedNode) => {
    updateNode(draggedNode.id, (node) => ({
      ...node,
      position: draggedNode.position,
    }))
  }

  const handleConnect = useCallback((connection: Connection) => {
    if (!connection.source || !connection.target) {
      setStatus('连接失败：请把连线拖到一个有效节点上。')
      return
    }

    setProject((current) => applyConnection(current, connection))
    setStatus('已更新剧情连线。若要删除连线，选中它后按 Delete。')
  }, [])

  const handleEdgesDelete = useCallback<OnEdgesDelete>((deletedEdges) => {
    setProject((current) => deletedEdges.reduce(removeEdgeFromProject, current))
    setStatus('已删除选中的剧情连线。')
  }, [])

  const handleAssetImport = async () => {
    if (!window.electronAPI?.selectAssetFolder) {
      setStatus('当前打包版本的桌面桥接没有加载成功，无法打开素材文件夹。')
      return
    }

    try {
      const imported = await window.electronAPI.selectAssetFolder()
      if (!imported || imported.assets.length === 0) {
        setStatus('没有导入新的 mp4 素材，已保留当前工程。')
        return
      }

      setProject((current) => ({
        ...current,
        assetFolderPath: imported.folderPath,
        assets: imported.assets,
      }))
      setStatus(`已从 ${imported.folderPath} 导入 ${imported.assets.length} 个 mp4 素材。`)
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误'
      setStatus(`导入视频文件夹失败：${message}`)
    }
  }

  const handleRefreshAssets = async () => {
    if (!project.assetFolderPath) {
      setStatus('当前工程还没有已导入的素材文件夹。')
      return
    }

    if (!window.electronAPI?.refreshAssetFolder) {
      setStatus('当前桌面桥接没有加载成功，无法刷新素材文件夹。')
      return
    }

    try {
      const refreshed: AssetFolderResult = await window.electronAPI.refreshAssetFolder(project.assetFolderPath)
      setProject((current) => ({
        ...current,
        assetFolderPath: refreshed.folderPath,
        assets: refreshed.assets,
      }))

      const missingNodeCount = project.nodes.filter(
        (node) => node.assetId && !refreshed.assets.some((asset) => asset.id === node.assetId),
      ).length

      setStatus(
        missingNodeCount > 0
          ? `素材库已刷新，发现 ${missingNodeCount} 个节点绑定的视频已失效。`
          : `素材库已刷新，共读取 ${refreshed.assets.length} 个 mp4。`,
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误'
      setStatus(`刷新素材文件夹失败：${message}`)
    }
  }

  const handleOpenProject = async () => {
    try {
      const openedProject = await window.electronAPI?.openProject()

      if (!openedProject) {
        setStatus('没有打开新的工程文件。')
        return
      }

      setProject(openedProject)
      setSelectedNodeId(openedProject.startNodeId)
      setProjectFilePath(null)
      setStatus(`已载入工程「${openedProject.title}」。`)
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误'
      setStatus(`打开工程失败：${message}`)
    }
  }

  const handleSaveProject = async () => {
    if (!window.electronAPI?.saveProject) {
      exportProject(project)
      setStatus('当前不在 Electron 环境，已改为下载 JSON 文件。')
      return
    }

    try {
      const result = await window.electronAPI.saveProject(project)
      if (result.canceled) {
        setStatus('已取消保存工程。')
        return
      }

      setProjectFilePath(result.filePath ?? null)
      setStatus(result.filePath ? `工程已保存到 ${result.filePath}` : '工程已保存。')
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误'
      setStatus(`保存工程失败：${message}`)
    }
  }

  const handleCreateProject = () => {
    const nextProject = createEmptyProject()
    setProject(nextProject)
    setSelectedNodeId(nextProject.startNodeId)
    setProjectFilePath(null)
    setStatus('已新建空工程，先从开始节点继续搭剧情。')
  }

  const handleDuplicateSelectedNode = () => {
    if (!selectedNode) {
      setStatus('当前没有可复制的节点。')
      return
    }

    setProject((current) => {
      const sourceNode = current.nodes.find((node) => node.id === selectedNode.id)
      if (!sourceNode) {
        return current
      }

      const clonedNode = duplicateNode(sourceNode, current.nodes.length)
      setSelectedNodeId(clonedNode.id)

      if (sourceNode.type === 'start') {
        return {
          ...current,
          startNodeId: clonedNode.id,
          nodes: [...current.nodes, clonedNode],
        }
      }

      return {
        ...current,
        nodes: [...current.nodes, clonedNode],
      }
    })

    setStatus(`已复制节点「${selectedNode.title}」。`)
  }

  const handleDeleteSelectedNode = () => {
    if (!selectedNode) {
      setStatus('当前没有可删除的节点。')
      return
    }

    if (project.nodes.length <= 1) {
      setStatus('工程至少要保留一个节点。')
      return
    }

    setProject((current) => removeNodeFromProject(current, selectedNode.id))
    setStatus(`已删除节点「${selectedNode.title}」，相关连线已清理。`)
  }

  const handleAddChoice = () => {
    if (!selectedNode || selectedNode.type !== 'video') {
      setStatus('只有视频节点可以新增选项。')
      return
    }

    updateNode(selectedNode.id, (node) => ({
      ...node,
      choices: [...(node.choices ?? []), createChoice((node.choices ?? []).length)],
    }))
    setStatus(`已为「${selectedNode.title}」新增一个剧情选项。`)
  }

  const handleRemoveChoice = (choiceId: string) => {
    if (!selectedNode || selectedNode.type !== 'video') {
      setStatus('当前节点没有可删除的选项。')
      return
    }

    updateNode(selectedNode.id, (node) => ({
      ...node,
      choices: (node.choices ?? []).filter((choice) => choice.id !== choiceId),
    }))
    setStatus(`已从「${selectedNode.title}」删除一个剧情选项。`)
  }

  const handlePreview = async () => {
    const result = validateProject(project)
    setValidation(result)
    if (result.some((item) => item.level === 'warn')) {
      setStatus('还有未处理的分支问题，先看右下角校验结果。')
      return
    }

    const opened = await window.electronAPI?.openPreview(project)
    setStatus(opened ? '已打开独立试玩窗口。' : '当前不是 Electron 环境，已保留预览数据。')
  }

  const handleExportGame = async () => {
    if (!window.electronAPI?.exportGame) {
      setStatus('当前环境不支持导出独立游戏目录。')
      return
    }

    const result = validateProject(project)
    setValidation(result)
    if (result.some((item) => item.level === 'warn')) {
      setStatus('当前工程还有分支或素材问题，先修复后再导出游戏。')
      return
    }

    try {
      const exported = await window.electronAPI.exportGame(project)
      if (exported.canceled) {
        setStatus('已取消导出游戏。')
        return
      }

      setStatus(
        exported.outputPath
          ? `已导出可游玩目录到 ${exported.outputPath}，共复制 ${exported.exportedAssetCount ?? 0} 个视频。`
          : '已导出可游玩目录。',
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误'
      setStatus(`导出游戏失败：${message}`)
    }
  }

  const addNode = (type: ProjectNode['type']) => {
    setProject((current) => ({
      ...current,
      nodes: [...current.nodes, createNode(type, current.nodes.length)],
    }))
    setStatus(`已添加${type === 'video' ? '视频' : type === 'ending' ? '结局' : '开始'}节点。`)
  }

  const assetOptions = project.assets.map((asset) => ({ value: asset.id, label: asset.name }))

  const handleFitCanvas = useCallback(() => {
    reactFlowRef.current?.fitView({ padding: 0.18, duration: 360 })
    setStatus('已回到剧情全图。')
  }, [])

  const handleFocusSelectedNode = useCallback(() => {
    if (!selectedNode || !reactFlowRef.current) {
      return
    }

    reactFlowRef.current.setCenter(
      selectedNode.position.x + 110,
      selectedNode.position.y + 48,
      { duration: 320, zoom: 1.05 },
    )
    setStatus(`已定位到节点「${selectedNode.title}」。`)
  }, [selectedNode])

  const handleCanvasWheel = useCallback((event: React.WheelEvent<HTMLDivElement>) => {
    const instance = reactFlowRef.current
    if (!instance) {
      return
    }

    event.preventDefault()

    const viewport: Viewport = instance.getViewport()

    if (event.ctrlKey) {
      const nextZoom = Math.min(2.2, Math.max(0.28, viewport.zoom - event.deltaY * 0.0012))
      void instance.setViewport({ ...viewport, zoom: nextZoom }, { duration: 0 })
      return
    }

    void instance.setViewport(
      {
        ...viewport,
        y: viewport.y - event.deltaY,
      },
      { duration: 0 },
    )
  }, [])

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <h1>{project.title}</h1>
          <p className="topbar__path">{projectFilePath ?? '尚未保存到本地工程文件'}</p>
        </div>
        <div className="topbar__actions">
          <div className="action-cluster">
            <button onClick={handleCreateProject}>新建工程</button>
            <button onClick={handleOpenProject}>打开工程</button>
            <button onClick={handleSaveProject}>保存工程</button>
          </div>
          <div className="action-cluster">
            <button onClick={handleAssetImport}>导入视频文件夹</button>
            <button onClick={handleExportGame}>导出游戏</button>
          </div>
          <div className="action-cluster">
            <button onClick={() => setValidation(validateProject(project))}>校验剧情</button>
            <button className="button--primary" onClick={handlePreview}>试玩</button>
          </div>
        </div>
      </header>

      <section className="hero-panel">
        <span className="hero-panel__label">当前状态</span>
        <p>{status}</p>
      </section>

      <main className="workspace">
        <aside className="panel panel--left">
          <div className="panel__header">
            <div>
              <h3>素材库</h3>
            </div>
            <span>{project.assets.length} 个</span>
          </div>

          <div className="panel__body panel__body--scroll">
            <div className="panel__toolbar">
              <button onClick={handleRefreshAssets}>刷新素材库</button>
            </div>
            <div className="asset-list">
            {project.assets.map((asset: AssetItem) => (
              <article className="asset-card" key={asset.id}>
                <div className={`asset-thumb ${thumbnails[asset.id]?.status === 'error' ? 'asset-thumb--empty' : ''}`}>
                  {thumbnails[asset.id]?.status === 'ready' && thumbnails[asset.id]?.url ? (
                    <img src={thumbnails[asset.id]?.url} alt="" />
                  ) : thumbnails[asset.id]?.status === 'loading' ? (
                    <span>读取首帧中</span>
                  ) : (
                    <span>暂无预览</span>
                  )}
                </div>
                <div>
                  <strong>{asset.name}</strong>
                  <p>{asset.path}</p>
                </div>
                <span>{asset.duration > 0 ? `${asset.duration}s` : '待读取时长'}</span>
              </article>
            ))}
            </div>
          </div>
        </aside>

        <section className="canvas-panel">
          <div className="panel__header panel__header--canvas">
            <div>
              <h3>剧情画布</h3>
            </div>
            <div className="chip-row">
              <div className="action-cluster action-cluster--compact">
                <button onClick={() => addNode('video')}>+ 视频节点</button>
                <button onClick={() => addNode('ending')}>+ 结局节点</button>
              </div>
              <div className="action-cluster action-cluster--compact">
                <button onClick={handleFitCanvas}>回到全图</button>
                <button onClick={handleFocusSelectedNode}>定位当前节点</button>
              </div>
              <div className="action-cluster action-cluster--compact">
                <button onClick={handleDuplicateSelectedNode}>复制节点</button>
                <button className="button--danger" onClick={handleDeleteSelectedNode}>删除节点</button>
              </div>
            </div>
          </div>

          <div className="flow-wrap" onWheel={handleCanvasWheel}>
            <ReactFlow
              fitView
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              zoomOnScroll={false}
              zoomOnPinch={false}
              zoomOnDoubleClick={false}
              preventScrolling={false}
              onInit={(instance) => {
                reactFlowRef.current = instance
              }}
              onConnect={handleConnect}
              onEdgesDelete={handleEdgesDelete}
              onNodeClick={(_event, node) => setSelectedNodeId(node.id)}
              onNodeDragStop={handleNodeDragStop}
              deleteKeyCode={['Backspace', 'Delete']}
              connectionLineType={ConnectionLineType.SmoothStep}
              defaultEdgeOptions={{
                type: 'smoothstep',
                animated: true,
              }}
            >
              <MiniMap pannable zoomable />
              <Controls />
              <Background gap={24} size={1} color="rgba(245, 239, 225, 0.16)" />
            </ReactFlow>
          </div>
        </section>

        <aside className="panel panel--right">
          <div className="panel__header">
            <div>
              <h3>节点属性</h3>
            </div>
            <span>{selectedNode?.type ?? '未选中'}</span>
          </div>

          {selectedNode ? (
            <div className="panel__body panel__body--scroll">
            <div className="inspector">
              <label>
                <span>工程标题</span>
                <input
                  value={project.title}
                  onChange={(event) => {
                    const value = event.target.value
                    setProject((current) => ({ ...current, title: value }))
                  }}
                />
              </label>

              <div className="inspector-actions">
                <button onClick={handleDuplicateSelectedNode}>复制当前节点</button>
                <button className="button--danger" onClick={handleDeleteSelectedNode}>删除当前节点</button>
              </div>

              <label>
                <span>节点标题</span>
                <input
                  value={selectedNode.title}
                  onChange={(event) => {
                    const value = event.target.value
                    updateNode(selectedNode.id, (node) => ({ ...node, title: value }))
                  }}
                />
              </label>

              {selectedNode.type !== 'start' ? (
                <label>
                  <span>绑定视频</span>
                  <select
                    value={selectedNode.assetId ?? ''}
                    onChange={(event) => {
                      const value = event.target.value
                      updateNode(selectedNode.id, (node) => ({ ...node, assetId: value }))
                    }}
                  >
                    <option value="">选择视频素材</option>
                    {assetOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              {selectedNode.assetId && !project.assets.some((asset) => asset.id === selectedNode.assetId) ? (
                <div className="validation-pill validation-pill--warn">
                  当前节点绑定的视频素材已失效，请刷新素材库后重新绑定。
                </div>
              ) : null}

              {selectedNode.type === 'start' ? (
                <label>
                  <span>下一节点</span>
                  <select
                    value={selectedNode.next ?? ''}
                    onChange={(event) => {
                      const value = event.target.value
                      updateNode(selectedNode.id, (node) => ({ ...node, next: value }))
                    }}
                  >
                    <option value="">选择节点</option>
                    {project.nodes
                      .filter((node) => node.id !== selectedNode.id)
                      .map((node) => (
                        <option key={node.id} value={node.id}>
                          {node.title}
                        </option>
                      ))}
                  </select>
                </label>
              ) : null}

              {selectedNode.type === 'video'
                ? (
                    <>
                      <div className="inspector-actions inspector-actions--stacked">
                        <button onClick={handleAddChoice}>新增选项</button>
                      </div>
                      {(selectedNode.choices ?? []).map((choice: Choice, index) => (
                        <div className="choice-card" key={choice.id}>
                          <div className="choice-card__header">
                            <strong>选项 {index + 1}</strong>
                            <button className="button--danger button--small" onClick={() => handleRemoveChoice(choice.id)}>
                              删除选项
                            </button>
                          </div>
                          <label>
                            <span>文字</span>
                            <input
                              value={choice.text}
                              onChange={(event) => {
                                const value = event.target.value
                                updateNode(selectedNode.id, (node) => ({
                                  ...node,
                                  choices: (node.choices ?? []).map((item) =>
                                    item.id === choice.id ? { ...item, text: value } : item,
                                  ),
                                }))
                              }}
                            />
                          </label>
                          <label>
                            <span>跳转到</span>
                            <select
                              value={choice.next}
                              onChange={(event) => {
                                const value = event.target.value
                                updateNode(selectedNode.id, (node) => ({
                                  ...node,
                                  choices: (node.choices ?? []).map((item) =>
                                    item.id === choice.id ? { ...item, next: value } : item,
                                  ),
                                }))
                              }}
                            >
                              <option value="">选择节点</option>
                              {project.nodes
                                .filter((node) => node.id !== selectedNode.id)
                                .map((node) => (
                                  <option key={node.id} value={node.id}>
                                    {node.title}
                                  </option>
                                ))}
                            </select>
                          </label>
                        </div>
                      ))}
                    </>
                  )
                : null}

              <div className="validation-list">
                {validation.map((item) => (
                  <div className={`validation-pill validation-pill--${item.level}`} key={item.message}>
                    {item.message}
                  </div>
                ))}
              </div>
            </div>
            </div>
          ) : null}
        </aside>
      </main>
    </div>
  )
}

function PlayerApp() {
  const [project, setProject] = useState<ProjectFile>(sampleProject)
  const [currentNodeId, setCurrentNodeId] = useState(sampleProject.startNodeId)
  const [showChoices, setShowChoices] = useState(false)
  const [isSceneTransitioning, setIsSceneTransitioning] = useState(true)
  const [isUiVisible, setIsUiVisible] = useState(false)
  const [playerScreen, setPlayerScreen] = useState<'title' | 'playing' | 'ending'>('title')
  const [endingHistory, setEndingHistory] = useState<string[]>([])
  const [decisionHistory, setDecisionHistory] = useState<Array<{ nodeId: string; title: string }>>([])
  const [isDecisionPanelOpen, setIsDecisionPanelOpen] = useState(false)

  useEffect(() => {
    window.electronAPI?.getPreviewProject().then((incomingProject) => {
      if (incomingProject) {
        setProject(incomingProject)
        setCurrentNodeId(incomingProject.startNodeId)
      }
    })
  }, [])

  useEffect(() => {
    const revealTimer = window.setTimeout(() => {
      setIsSceneTransitioning(false)
      setIsUiVisible(true)
    }, 380)

    return () => window.clearTimeout(revealTimer)
  }, [currentNodeId])

  const currentNode = project.nodes.find((node) => node.id === currentNodeId)
  const playableNode =
    currentNode?.type === 'start'
      ? project.nodes.find((node) => node.id === currentNode.next)
      : currentNode

  const currentAsset = project.assets.find((asset) => asset.id === playableNode?.assetId)

  const hasChoices = (playableNode?.choices ?? []).length > 0
  const isEndingNode = playableNode?.type === 'ending' || !hasChoices

  const rememberDecisionNode = (nodeId: string, title: string) => {
    setDecisionHistory((current) => [{ nodeId, title }, ...current.filter((item) => item.nodeId !== nodeId)].slice(0, 8))
  }

  const startGame = () => {
    setPlayerScreen('playing')
    setShowChoices(false)
    setIsSceneTransitioning(true)
    setIsUiVisible(false)
    setCurrentNodeId(project.startNodeId)
  }

  const restartToTitle = () => {
    setPlayerScreen('title')
    setShowChoices(false)
    setIsSceneTransitioning(true)
    setIsUiVisible(false)
    setCurrentNodeId(project.startNodeId)
  }

  const handleChoice = (next: string) => {
    setIsSceneTransitioning(true)
    setIsUiVisible(false)
    setShowChoices(false)

    window.setTimeout(() => {
      setCurrentNodeId(next)
    }, 260)
  }

  const handleSceneEnded = () => {
    if (isEndingNode && playableNode) {
      setEndingHistory((current) => [playableNode.title, ...current.filter((item) => item !== playableNode.title)].slice(0, 6))
      setPlayerScreen('ending')
      setShowChoices(false)
      return
    }

    if (playableNode) {
      rememberDecisionNode(playableNode.id, playableNode.title)
    }

    setShowChoices(true)
  }

  const handleReplayDecision = (nodeId: string) => {
    setPlayerScreen('playing')
    setIsSceneTransitioning(true)
    setIsUiVisible(false)
    setShowChoices(false)

    window.setTimeout(() => {
      setCurrentNodeId(nodeId)
      setShowChoices(true)
    }, 260)
  }

  const decisionPanel = decisionHistory.length > 0 ? (
    <div className={`decision-panel ${isDecisionPanelOpen ? 'decision-panel--open' : 'decision-panel--closed'} decision-panel--floating`}>
      <button className="decision-panel__toggle decision-panel__toggle--fab" onClick={() => setIsDecisionPanelOpen((current) => !current)}>
        {isDecisionPanelOpen ? '×' : '↺'}
      </button>
      {isDecisionPanelOpen ? (
        <div className="decision-panel__body">
          <div className="decision-panel__list">
            {decisionHistory.map((item, index) => (
              <button key={item.nodeId} className="decision-panel__item" onClick={() => handleReplayDecision(item.nodeId)}>
                <span className="decision-panel__index">{index + 1}</span>
                <span className="decision-panel__title">{item.title}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  ) : null

  if (!playableNode) {
    return <div className="player-shell">未找到可播放节点。</div>
  }

  if (playerScreen === 'title') {
    return (
      <div className="player-shell player-shell--menu">
        <div className="title-screen">
          <div className="title-screen__backdrop"></div>
          <div className="title-screen__content">
            <p className="eyebrow">Interactive Cinema</p>
            <h1>{project.title}</h1>
            <p className="title-screen__lede">从一段视频开始，在每一次停顿处替主角做选择，走进不同结局。</p>
            <div className="title-screen__actions">
              <button className="button--primary" onClick={startGame}>开始游戏</button>
              <button onClick={() => window.close()}>退出试玩</button>
            </div>
            <div className="title-screen__panel">
              <div>
                <p className="eyebrow">Project</p>
                <strong>{project.nodes.length} 个节点 / {project.assets.length} 个素材</strong>
              </div>
              <p>当视频播放结束，底部会弹出剧情选择。不同路线将把你带向不同结局。</p>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (playerScreen === 'ending') {
    return (
      <div className="player-shell player-shell--menu">
        <div className="ending-screen">
          <div className="ending-screen__glow"></div>
          <div className="ending-screen__content">
            <p className="eyebrow">Ending Reached</p>
            <h1>{playableNode.title}</h1>
            <p className="ending-screen__lede">这一条分支已经走到尽头。你可以回到标题，或者直接再次开始，看看另一条命运线会把故事带到哪里。</p>
            <div className="ending-screen__actions">
              <button className="button--primary" onClick={startGame}>再来一次</button>
              <button onClick={restartToTitle}>返回标题</button>
            </div>
            <div className="ending-screen__history">
              <p className="eyebrow">Recent Endings</p>
              {endingHistory.length > 0 ? (
                <div className="ending-screen__chips">
                  {endingHistory.map((ending) => (
                    <span key={ending} className="ending-chip">{ending}</span>
                  ))}
                </div>
              ) : (
                <p>这是你抵达的第一个结局。</p>
              )}
            </div>
            {decisionPanel}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="player-shell">
      <div className={`player-stage ${isSceneTransitioning ? 'player-stage--cut' : ''}`}>
        {currentAsset ? (
          <video
            key={`${currentAsset.id}-${currentNodeId}`}
            className="player-video"
            controls
            autoPlay
            onEnded={handleSceneEnded}
            src={normalizeMediaPath(currentAsset.path)}
          />
        ) : (
          <div className="player-placeholder">当前节点还没有绑定视频素材。</div>
        )}

        <div className={`player-vignette ${isUiVisible ? 'player-vignette--visible' : ''}`}></div>

        {decisionPanel ? <div className="player-decision-dock">{decisionPanel}</div> : null}

        {showChoices && hasChoices ? (
          <div className="choice-overlay choice-overlay--novel">
            {(playableNode.choices ?? []).map((choice) => (
              <button
                key={choice.id}
                className="choice-overlay__button"
                onClick={() => handleChoice(choice.next)}
              >
                {choice.text}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function App() {
  const [route, setRoute] = useState(routeFromHash())

  useEffect(() => {
    const onHashChange = () => setRoute(routeFromHash())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  return route === 'player' ? <PlayerApp /> : <EditorApp />
}

export default App
