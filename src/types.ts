export type AssetItem = {
  id: string
  name: string
  path: string
  duration: number
}

export type Choice = {
  id: string
  text: string
  next: string
}

export type ProjectNode = {
  id: string
  type: 'start' | 'video' | 'ending'
  title: string
  position: {
    x: number
    y: number
  }
  assetId?: string
  next?: string
  choices?: Choice[]
}

export type ProjectFile = {
  title: string
  startNodeId: string
  assetFolderPath?: string
  assets: AssetItem[]
  nodes: ProjectNode[]
}

export type AssetFolderResult = {
  folderPath: string
  assets: AssetItem[]
}

export type SaveProjectResult = {
  canceled: boolean
  filePath?: string
}

export type ExportGameResult = {
  canceled: boolean
  outputPath?: string
  exportedAssetCount?: number
}

declare global {
  interface Window {
    electronAPI?: {
      selectAssetFolder: () => Promise<AssetFolderResult | null>
      refreshAssetFolder: (folderPath: string) => Promise<AssetFolderResult>
      openProject: () => Promise<ProjectFile | null>
      saveProject: (project: ProjectFile) => Promise<SaveProjectResult>
      exportGame: (project: ProjectFile) => Promise<ExportGameResult>
      openPreview: (project: ProjectFile) => Promise<boolean>
      getPreviewProject: () => Promise<ProjectFile | null>
    }
  }
}

export {}
