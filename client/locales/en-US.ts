import fileUi from '../extensions/nocobase-file-component-ui/locales/en-US.js';
import schedules from './schedules/en-US.js';
import businessMessages from '../../shared/i18n/en.json';
import systemEnUS from './system/en-US.js';
import agentChat from '../extensions/nocobase-agent-chat/locales/en-US.js';
import type { LocaleResource } from '@nocobase/i18n';
import { agentsOverridesEnUS } from './overrides/agents.js';

const enUS = {
  'nocoreach.nav.apiKeys': 'API keys',
  'aiSearch.trendMonth': 'Month',
  'aiSearch.trendTitle': 'AI mention gains and losses',
  'aiSearch.trendHelp': 'Optional paid DataForSEO LLM Mentions history for the brand and market above. Each platform is queried separately; results cover up to the last 12 completed months.',
  'aiSearch.trendCheck': 'View history',
  'aiSearch.trendRefresh': 'Check again',
  'aiSearch.trendNew': 'New mentions',
  'aiSearch.trendLost': 'Lost mentions',
  'aiSearch.trendReused': 'Showing a saved result — no new provider charge.',
  'aiSearch.trendMonthlyNote': 'DataForSEO estimates of mentions gained and lost in each period, not visits or the brand’s total mentions.',
  'aiSearch.trendNoData': 'No mention history was returned for this target.',
  ...businessMessages,
  schedules,
  ...systemEnUS,
  ...agentChat,
  ...fileUi,
  'status.refreshing': 'Refreshing',
  appearance: {
    ...systemEnUS.appearance,
    menu: 'Theme',
    density: 'Density',
  },
  'agentSetup.title': 'Use NocoReach in your agent',
  'agentSetup.description':
    'Copy these instructions into Claude Code, Codex, or another coding agent to connect to NocoReach.',
  'agentSetup.prompt':
    'Help me use NocoReach from this coding agent.\n\n1. Install the NocoReach CLI:\n{{install}}\n\n2. Start browser sign-in:\n{{login}}\nShow me the verification URL and code. Wait for me to check and approve the code in my browser; do not approve it for me.\n\n3. After I approve, run `nocoreach whoami` to verify the signed-in account, then `nocoreach docs` to learn the available commands. Use those commands for my requests, within my existing permissions. Do not ask for my password or use the download token as an API key.',
  'agentSetup.connectionsTitle': 'Connect data with your agent',
  'agentSetup.connectionsDescription':
    'Copy these instructions into Claude Code, Codex, or another coding agent. It installs the NocoReach CLI, signs in as you, and connects this project’s data sources after you confirm its plan.',
  'agentSetup.connectionsPrompt':
    'Help me connect the data sources of the NocoReach project "{{project}}" (ID {{projectId}}).\n\n1. Install the NocoReach CLI:\n{{install}}\n\n2. Start browser sign-in:\n{{login}}\nShow me the verification URL and code. Wait for me to check and approve the code in my browser; do not approve it for me.\n\n3. After I approve, run `nocoreach whoami` to verify the signed-in account, then `nocoreach connect guide --json` and follow its steps for project {{projectId}}. Show me your plan and wait for my confirmation before connecting anything. Do not ask for my password, tokens or API keys, and do not use the download token as an API key; for a source that needs a credential, give me its link and I will enter it in the browser.',
  'agentSetup.identity':
    'The download token only installs the CLI. After you approve browser sign-in, the agent acts as your account with your existing permissions.',
  'agentSetup.expiry':
    'The installation token lasts 30 minutes and permits up to 3 downloads. Keep the instructions private. Generate a new token if it expires.',
  'agentSetup.runtime':
    'Requires Node.js 24+ on macOS or Linux; on Windows, use WSL. This installs the CLI only.',
  'agentSetup.preparing': 'Preparing installation instructions…',
  'agentSetup.promptLabel': 'Agent setup instructions',
  'agentSetup.failed':
    'Could not prepare installation instructions. Please try again.',
  'agentSetup.signedOut':
    'Your session has expired. Sign in again to continue.',
  'agentSetup.forbidden':
    'You do not have permission to generate installation instructions. Contact your administrator.',
  'agentSetup.expired':
    'This installation token has expired. Generate a new token to continue.',
  'agentSetup.regenerate': 'Generate new token',
  'agentSetup.copy': 'Copy instructions',
  'agentSetup.copied': 'Copied',
  'agentSetup.copyFailed':
    'Could not copy. Select the instructions and copy them manually.',
  'agentSetup.signIn': 'Sign in again',
  'agentSetup.signInFailed':
    'Could not refresh your session. Please try again.',
  'nocoreach.agentCapabilities.group': 'NocoReach tasks',
  'nocoreach.agentCapabilities.read': 'Read current task data',
  'nocoreach.agentCapabilities.readDescription':
    'Read the task snapshots: metrics, keywords, pages, audit, knowledge, skills and forum posts.',
  'nocoreach.agentCapabilities.draft': 'Save a candidate draft',
  'nocoreach.agentCapabilities.draftDescription':
    'Save a draft for the current run without approving or publishing it.',
  'nocoreach.agentCapabilities.research': 'NocoReach Research',
  'nocoreach.agentCapabilities.community': 'NocoReach Community',
  'nocoreach.agentCapabilities.presetDescription':
    'Work from project evidence and submit a draft for human review.',
  'nocoreach.nav.insights': 'Insights',
  'nocoreach.nav.opportunities': 'Opportunities',
  'nocoreach.nav.tasks': 'Tasks',
  'nocoreach.nav.results': 'Results',
  'nocoreach.nav.workshop': 'Content workshop',
  'nocoreach.nav.site': 'Site & product',
  'nocoreach.nav.pages': 'Pages',
  'nocoreach.nav.traffic': 'Traffic',
  'nocoreach.nav.events': 'Events',
  'nocoreach.nav.audit': 'Site audit',
  'nocoreach.nav.github': 'GitHub',
  'nocoreach.nav.downloads': 'Downloads',
  'nocoreach.nav.search': 'Search & market',
  'nocoreach.nav.searchPerformance': 'Performance',
  'nocoreach.nav.keywords': 'Keywords',
  'nocoreach.nav.trends': 'Trends',
  'nocoreach.nav.competitors': 'Competitors',
  'nocoreach.nav.backlinks': 'Backlinks',
  'nocoreach.nav.aiSearch': 'AI search',
  'nocoreach.nav.seoTag': 'SEO',
  'nocoreach.nav.geoTag': 'GEO',
  'nocoreach.nav.community': 'Community',
  'nocoreach.nav.forum': 'Forum',
  'nocoreach.nav.hackerNews': 'Hacker News',
  'nocoreach.nav.reddit': 'Reddit',
  'nocoreach.nav.x': 'X',
  'nocoreach.nav.discord': 'Discord',
  'nocoreach.nav.slack': 'Slack',
  'nocoreach.nav.xiaohongshu': 'Xiaohongshu',
  'nocoreach.nav.bilibili': 'Bilibili',
  'nocoreach.nav.youtube': 'YouTube',
  'nocoreach.nav.aiTeam': 'AI team',
  'nocoreach.nav.agent': 'Agent',
  'nocoreach.nav.playbooks': 'Playbooks',
  'nocoreach.nav.skills': 'Skills',
  'nocoreach.nav.projectKnowledge': 'Knowledge',
  'nocoreach.nav.analysisRules': 'Analysis rules',
  'nocoreach.nav.settings': 'Settings',
  'nocoreach.nav.connections': 'Data sources',
  'nocoreach.nav.proxyProfiles': 'Network',
  'nocoreach.nav.demoData': 'Demo management',
  'nocoreach.nav.members': 'Members & roles',
  'auth.platform': 'AI growth operations platform',
  'auth.marketingTitleFirst': 'AI finds growth opportunities.',
  'auth.marketingTitleSecond': 'Agents put them into action.',
  // Not shown since the sign-in title became the two-line slogan; kept because the locale type requires the key.
  'auth.marketingTitleThird': '',
  'auth.marketingDescription':
    'Data collection, daily analysis and Agent execution in one platform.',
  'auth.frontend': 'Daily analysis',
  'auth.frontendDescription':
    'Online AI analyzes your data every day and proposes opportunities with evidence.',
  'auth.foundation': 'Agent execution',
  'auth.foundationDescription':
    'Once you confirm, an Agent carries out the work; you review the changes and track the impact.',
  'auth.marketingFooter':
    'Find opportunities · Put them into action · Track the impact',
  'navigation.brandHome': 'NocoReach home',
  'navigation.brandApps': 'NocoReach applications',
  shell: {
    buildFreely: 'AI finds growth opportunities.',
    reliability: 'Agents put them into action.',
  },
  app: {
    title: 'NocoReach',
  },
};

export type AppResource = LocaleResource<typeof enUS>;

// The plugin rewordings are not part of the source shape every locale must match (LocaleResource allows them apart).
const enUSWithOverrides: AppResource = {
  ...enUS,
  overrides: agentsOverridesEnUS,
};

export default enUSWithOverrides;
