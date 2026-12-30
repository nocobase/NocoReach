import fileUi from '../extensions/nocobase-file-component-ui/locales/zh-CN.js';
import schedules from './schedules/zh-CN.js';
import businessMessages from '../../shared/i18n/zh.json';
import systemZhCN from './system/zh-CN.js';
import agentChat from '../extensions/nocobase-agent-chat/locales/zh-CN.js';
import type { AppResource } from './en-US.js';
import { agentsOverridesZhCN } from './overrides/agents.js';

const zhCN: AppResource = {
  'nocoreach.nav.apiKeys': 'API 密钥',
  'aiSearch.trendMonth': '月份',
  'aiSearch.trendTitle': 'AI 提及新增与流失',
  'aiSearch.trendHelp': '按需付费查询 DataForSEO 的 LLM Mentions 历史数据，按平台分别查询，最多显示最近 12 个完整自然月。',
  'aiSearch.trendCheck': '查看历史',
  'aiSearch.trendRefresh': '重新查询',
  'aiSearch.trendNew': '新增提及',
  'aiSearch.trendLost': '流失提及',
  'aiSearch.trendReused': '已复用保存的结果，没有新增服务商费用。',
  'aiSearch.trendMonthlyNote': 'DataForSEO 估算的各期新增和流失提及，不代表网站访问量或品牌提及总量。',
  'aiSearch.trendNoData': '该品牌暂无可用的提及历史数据。',
  ...businessMessages,
  schedules,
  ...systemZhCN,
  ...agentChat,
  ...fileUi,
  'status.refreshing': '正在刷新',
  appearance: {
    ...systemZhCN.appearance,
    menu: '主题',
    density: '密度',
  },
  'agentSetup.title': '在 agent 中使用 NocoReach',
  'agentSetup.description':
    '将下面的指引复制到 Claude Code、Codex 或其他编程 agent，连接 NocoReach。',
  'agentSetup.prompt':
    '请帮助我在当前编程 agent 中使用 NocoReach。\n\n1. 安装 NocoReach CLI：\n{{install}}\n\n2. 发起浏览器登录：\n{{login}}\n向我展示验证地址和验证码，等待我在浏览器中核对并批准，不要替我批准。\n\n3. 我批准后，运行 `nocoreach whoami` 核对登录账号，再运行 `nocoreach docs` 了解可用命令。使用这些命令，在我现有的权限范围内完成我的请求。不要索要我的密码，也不要将下载令牌用作 API Key。',
  'agentSetup.connectionsTitle': '用电脑上的 Agent 接入数据',
  'agentSetup.connectionsDescription':
    '将下面的指引复制到 Claude Code、Codex 或其他编程 agent。它会安装 NocoReach CLI、以你的身份登录，在你确认计划后接入本项目的数据源。',
  'agentSetup.connectionsPrompt':
    '请帮我接入 NocoReach 项目“{{project}}”（ID {{projectId}}）的数据源。\n\n1. 安装 NocoReach CLI：\n{{install}}\n\n2. 发起浏览器登录：\n{{login}}\n向我展示验证地址和验证码，等待我在浏览器中核对并批准，不要替我批准。\n\n3. 我批准后，运行 `nocoreach whoami` 核对登录账号，再运行 `nocoreach connect guide --json`，按其中的步骤为项目 {{projectId}} 接入数据源。接入前先把计划给我确认。不要索要我的密码、token 或 API Key，也不要将下载令牌用作 API Key；需要凭据的数据源，把链接给我，由我在浏览器中填写。',
  'agentSetup.identity':
    '下载令牌仅用于安装 CLI。浏览器登录经你批准后，agent 将以你的账号身份操作，沿用现有权限。',
  'agentSetup.expiry':
    '安装令牌有效期为 30 分钟，最多可下载 3 次。请勿公开这些指引；过期后可重新生成。',
  'agentSetup.runtime':
    '需要 macOS 或 Linux 及 Node.js 24+；Windows 请使用 WSL。仅安装 CLI。',
  'agentSetup.preparing': '正在准备安装指引…',
  'agentSetup.promptLabel': 'Agent 配置指引',
  'agentSetup.failed': '无法准备安装指引，请重试。',
  'agentSetup.signedOut': '登录已过期，请重新登录后继续。',
  'agentSetup.forbidden': '你没有生成安装指引的权限，请联系管理员。',
  'agentSetup.expired': '此安装令牌已过期，请重新生成后继续。',
  'agentSetup.regenerate': '重新生成令牌',
  'agentSetup.copy': '复制指引',
  'agentSetup.copied': '已复制',
  'agentSetup.copyFailed': '复制失败，请选中指引后手动复制。',
  'agentSetup.signIn': '重新登录',
  'agentSetup.signInFailed': '无法刷新登录状态，请重试。',
  'nocoreach.agentCapabilities.group': 'NocoReach 任务',
  'nocoreach.agentCapabilities.read': '读取当前任务资料',
  'nocoreach.agentCapabilities.readDescription':
    '读取当前任务快照：指标、关键词、页面、审计、知识、Skills 和论坛正文。',
  'nocoreach.agentCapabilities.draft': '暂存候选草稿',
  'nocoreach.agentCapabilities.draftDescription':
    '保存当前运行的草稿，不执行审核或发布。',
  'nocoreach.agentCapabilities.research': 'NocoReach 研究',
  'nocoreach.agentCapabilities.community': 'NocoReach 社区回复',
  'nocoreach.agentCapabilities.presetDescription':
    '基于项目资料完成研究或回复草稿，交给人工审核。',
  'nocoreach.nav.insights': '洞察',
  'nocoreach.nav.opportunities': '机会',
  'nocoreach.nav.tasks': '任务',
  'nocoreach.nav.results': '成果',
  'nocoreach.nav.workshop': '内容加工坊',
  'nocoreach.nav.site': '网站与产品',
  'nocoreach.nav.pages': '页面',
  'nocoreach.nav.traffic': '访问',
  'nocoreach.nav.events': '事件',
  'nocoreach.nav.audit': '审计',
  'nocoreach.nav.github': 'GitHub',
  'nocoreach.nav.downloads': '下载量',
  'nocoreach.nav.search': '搜索与市场',
  'nocoreach.nav.searchPerformance': '搜索表现',
  'nocoreach.nav.keywords': '关键词',
  'nocoreach.nav.trends': '趋势',
  'nocoreach.nav.competitors': '竞品',
  'nocoreach.nav.backlinks': '外链',
  'nocoreach.nav.aiSearch': 'AI 搜索',
  'nocoreach.nav.seoTag': 'SEO',
  'nocoreach.nav.geoTag': 'GEO',
  'nocoreach.nav.community': '社区',
  'nocoreach.nav.forum': '论坛',
  'nocoreach.nav.hackerNews': 'Hacker News',
  'nocoreach.nav.reddit': 'Reddit',
  'nocoreach.nav.x': 'X',
  'nocoreach.nav.discord': 'Discord',
  'nocoreach.nav.slack': 'Slack',
  'nocoreach.nav.xiaohongshu': '小红书',
  'nocoreach.nav.bilibili': 'Bilibili',
  'nocoreach.nav.youtube': 'YouTube',
  'nocoreach.nav.aiTeam': 'AI 团队',
  'nocoreach.nav.agent': 'Agent',
  'nocoreach.nav.playbooks': '做法',
  'nocoreach.nav.skills': 'Skills',
  'nocoreach.nav.projectKnowledge': '项目知识',
  'nocoreach.nav.analysisRules': '分析规则',
  'nocoreach.nav.settings': '设置',
  'nocoreach.nav.connections': '数据接入',
  'nocoreach.nav.proxyProfiles': '网络',
  'nocoreach.nav.demoData': '演示管理',
  'nocoreach.nav.members': '成员与角色',
  'auth.platform': 'AI 增长运营平台',
  'auth.marketingTitleFirst': 'AI 找出增长机会，',
  'auth.marketingTitleSecond': '交给 Agent 执行',
  // Not shown since the sign-in title became the two-line slogan; kept because the locale type requires the key.
  'auth.marketingTitleThird': '',
  'auth.marketingDescription':
    '数据采集、每日分析和 Agent 执行在同一个平台完成。',
  'auth.frontend': '每日分析',
  'auth.frontendDescription': '在线 AI 每天分析数据，提出有依据的机会。',
  'auth.foundation': 'Agent 执行',
  'auth.foundationDescription':
    '确认后交给 Agent 执行，改动由你审核，并跟踪效果。',
  'auth.marketingFooter': '发现机会 · 执行落地 · 跟踪效果',
  'navigation.brandHome': 'NocoReach 首页',
  'navigation.brandApps': 'NocoReach 应用',
  shell: {
    buildFreely: 'AI 找出增长机会，',
    reliability: '交给 Agent 执行',
  },
  app: {
    title: 'NocoReach',
  },
  overrides: agentsOverridesZhCN,
};

export default zhCN;
