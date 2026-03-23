import type { ProjectFile } from './types'

export const sampleProject: ProjectFile = {
  title: '示例剧情',
  startNodeId: 'start',
  assetFolderPath: '',
  assets: [
    {
      id: 'asset-intro',
      name: 'intro.mp4',
      path: 'file:///intro.mp4',
      duration: 18,
    },
    {
      id: 'asset-trust',
      name: 'trust.mp4',
      path: 'file:///trust.mp4',
      duration: 21,
    },
    {
      id: 'asset-leave',
      name: 'leave.mp4',
      path: 'file:///leave.mp4',
      duration: 17,
    },
    {
      id: 'asset-end-a',
      name: 'ending_a.mp4',
      path: 'file:///ending_a.mp4',
      duration: 12,
    },
    {
      id: 'asset-end-b',
      name: 'ending_b.mp4',
      path: 'file:///ending_b.mp4',
      duration: 9,
    },
  ],
  nodes: [
    {
      id: 'start',
      type: 'start',
      title: '开始',
      position: { x: 60, y: 180 },
      next: 'n-intro',
    },
    {
      id: 'n-intro',
      type: 'video',
      title: '站台相遇',
      position: { x: 340, y: 160 },
      assetId: 'asset-intro',
      choices: [
        { id: 'choice-1', text: '相信她', next: 'n-trust' },
        { id: 'choice-2', text: '转身离开', next: 'n-leave' },
      ],
    },
    {
      id: 'n-trust',
      type: 'video',
      title: '同行夜路',
      position: { x: 700, y: 70 },
      assetId: 'asset-trust',
      choices: [{ id: 'choice-3', text: '走向灯塔', next: 'ending-a' }],
    },
    {
      id: 'n-leave',
      type: 'video',
      title: '独自回头',
      position: { x: 700, y: 290 },
      assetId: 'asset-leave',
      choices: [{ id: 'choice-4', text: '消失在雨幕', next: 'ending-b' }],
    },
    {
      id: 'ending-a',
      type: 'ending',
      title: '结局 A / 灯塔',
      position: { x: 1060, y: 60 },
      assetId: 'asset-end-a',
    },
    {
      id: 'ending-b',
      type: 'ending',
      title: '结局 B / 雨夜',
      position: { x: 1060, y: 290 },
      assetId: 'asset-end-b',
    },
  ],
}
