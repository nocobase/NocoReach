import english from './en.json' with { type: 'json' };
import { resolveLocale, type SupportedLocale } from './locales.js';
import { youtubeSystemErrors } from '../youtube-errors.js';
import chinese from './zh.json' with { type: 'json' };
import legacyKeys from './legacy-keys.json' with { type: 'json' };

export type MessageKey = keyof typeof chinese;
export type MessageParams = Record<string | number, unknown>;
export interface SystemMessage {
  key: string;
  params?: MessageParams;
}

// Current server-owned copy also occurs as Chinese display text at compatibility boundaries.
// Recognize only these explicit messages; never reverse-map arbitrary UI or user text.
const currentSystemText = new Map<string, MessageKey>(
  [
    ...youtubeSystemErrors,
    // These server-owned strings changed while their historical aliases stayed fixed.
    'messages.onlineAiNotConnectedYet',
    'playbooks.communityReplyInstruction',
    'publicSources.issuesIncludeNonPrItems',
    // Playbook step names and kinds in formal wording (2026-10-22); the old wording stays as their aliases.
    'playbook.writePlan',
    'playbook.reviewPlan',
    'playbook.reviewPublish',
    'playbook.review',
    'playbook.approveRequestChangesAfterReviewing',
    'playbook.confirmSystemRuns',
    'playbook.notChangeRepository',
    'playbook.writesDocumentWithoutChangingRepository',
    'playbook.changesRepositoryOpensPr',
    // Translate into other languages (2026-10-25): the playbook formerly Sync language versions and its step.
    'playbooks.syncLanguageVersions',
    'playbooks.syncPageChangesOtherLanguage',
    'playbooks.translationInstruction',
    'articleTask.translateStep',
    // Built-in step instructions that hold for a website repository and a CMS article alike (2026-11-04): the
    // repository's own duties (folder, frontmatter, navigation, checks) are in the build rules (agent-result.ts).
    'playbooks.writeBlogPostTaskBrief',
    'playbooks.createPageInstruction',
    'playbooks.releaseNotesInstruction',
    'playbooks.technicalFixInstruction',
    'playbooks.changePlanInstruction',
    // The daily report's time limit (2026-10-23): stored as Chinese text in a run's error, shown in the reader's language.
    'analysis.modelTimedOut',
    // Bilibili takes up to five search terms (2026-11-02); the three-term text stays as its alias.
    'bilibili.selectAvailableCollectorEnterUp',
    // A refused Bilibili read no longer adds that it stopped (2026-11-02); the old wording stays as their aliases.
    'bilibili.bilibiliRequiresVerificationDeniedAccess',
    'bilibili.bilibiliRequiresLoginCollectionStopped',
    // Range labels the server puts into the Pages column notes (site-content.ts list); the other ranges' labels
    // already have aliases.
    'rangePicker.allTime',
    'rangePicker.last6Months',
    // Backlinks' refusals and the Link building playbook (2026-11-09), new server-owned copy.
    'backlinks.pageAddressNoQuery',
    'backlinks.topPagesNeedSite',
    'backlinks.gapNeedsSite',
    'backlinks.lookupNotComplete',
    'playbooks.linkBuilding',
    'playbooks.linkBuildingDescription',
    'playbooks.linkBuildingInstruction',
    'playbooks.linkBuildingStep',
    // A search left in DataForSEO's Standard queue for two days (2026-11-11), stored in the run's error.
    'dataforseo.queuedTaskNotFinished',
    // Content workshop (2026-11-13): its playbooks and refusals, new server-owned copy.
    'playbooks.adaptStep',
    'playbooks.xPosts',
    'playbooks.xPostsDescription',
    'playbooks.xPostsInstruction',
    'playbooks.linkedinPost',
    'playbooks.linkedinPostDescription',
    'playbooks.linkedinPostInstruction',
    'playbooks.communityPost',
    'playbooks.communityPostDescription',
    'playbooks.communityPostInstruction',
    // Xiaohongshu cards (2026-11-16): the card-image playbook and the brand style's refusals, new server-owned copy.
    'playbooks.xhsCards',
    'playbooks.xhsCardsDescription',
    'playbooks.xhsCardsInstruction',
    'workshop.colorInvalid',
    'workshop.endingHeadingRequired',
    'workshop.reopenUnavailable',
    'workshop.communityIncomplete',
    'workshop.pickSource',
    'workshop.topicRequired',
    'workshop.linkInvalid',
    'workshop.pickForm',
    'workshop.formUnavailable',
    'workshop.subredditInvalid',
    'workshop.brandChanged',
    'workshop.pickDestination',
    'workshop.loadFailed',
    'workshop.playbookMismatch',
    // Carousel (2026-11-24): the Instagram and LinkedIn places' playbooks and the refusal of a carousel with no place.
    'playbooks.instagramCarousel',
    'playbooks.instagramCarouselDescription',
    'playbooks.instagramCarouselInstruction',
    'playbooks.linkedinCarousel',
    'playbooks.linkedinCarouselDescription',
    'playbooks.linkedinCarouselInstruction',
    'workshop.pickCarouselPlace',
    // Analysis rules named by the Opportunities type they find (2026-11-17, analysis-rules.ts) and the Skills in the
    // daily analysis (skill-analysis.ts): rule labels, a full scheme's refusal and what a Skill's finding says.
    'growth.kind.topicRise',
    'growth.kind.newTopic',
    'growth.kind.hotDiscussion',
    'growth.kind.hotVideo',
    'growth.kind.newQuery',
    'growth.kind.topicHeat',
    'growth.kind.newRepo',
    'growth.kind.demandGap',
    'growth.kind.askedOften',
    'growth.kind.otherMarket',
    'growth.kind.siteSearch',
    'growth.kind.peopleAlsoAsk',
    'growth.kind.competitorGap',
    'growth.kind.linkGap',
    'growth.kind.notMentioned',
    'growth.kind.citedSources',
    'growth.kind.competitorLaunch',
    'growth.kind.nearFirst',
    'growth.kind.lowCtr',
    'growth.kind.uncited',
    'growth.kind.rankDrop',
    'growth.kind.clickDrop',
    'growth.kind.stalePage',
    'growth.kind.thinPage',
    'growth.kind.aiDropped',
    'growth.kind.pageIssue',
    'analysisRules.risingKeywordsRule',
    'analysisRules.risingTrendsRule',
    'analysisRules.topicsCommunityKeepsAskingAbout',
    'analysisRules.droppedSeveralPlacesFellOut',
    'analysisSkills.limit',
    'analysisSkills.foundBy',
    'analysisSkills.untitled',
    'analysisSkills.rivalKeywords',
    'analysisSkills.impressionsChip',
    // Trends time range (2026-12-02), shown through $legacyText like the rest of the page's server errors.
    'trendsSource.timeRangeNotSupported',
    'trendsSource.topicNotFound',
    // Related pages (2026-12-02), refused by linkPage and shown through $legacyText like the task page's other errors.
    'taskExecution.pageNotLinked',
    'taskExecution.pageAlreadyLinked',
    'taskExecution.relatedPagesFull',
    'taskExecution.handOffPageNotLinkable',
    // Hot discussion offers only Hacker News stories of the last 24 hours (2026-12-23); the old help stays as its alias.
    'analysisRules.topicHotHelp',
  ].map((key) => [chinese[key as MessageKey], key as MessageKey]),
);

/** Compatibility is for old persisted system text, never for user-authored values. */
export function systemMessageKey(value: string): MessageKey | undefined {
  if (Object.hasOwn(chinese, value)) return value as MessageKey;
  return Object.hasOwn(legacyKeys, value)
    ? (legacyKeys[value as keyof typeof legacyKeys] as MessageKey)
    : currentSystemText.get(value);
}

const loadedResources = new Map<SupportedLocale, Record<string, string>>([
  ['en-US', english],
  ['zh-CN', chinese],
]);

/** Locale modules register their own dictionary as the framework loads them. */
export function registerBusinessLocale(
  locale: SupportedLocale,
  values: Record<string, string>,
): void {
  loadedResources.set(locale, values);
}

const stringifyParameter = (value: unknown): string => String(value);

/** Keep the legacy Chinese display fields while emitting semantic presentation metadata. */
export function systemMessageText(
  key: string,
  params: MessageParams = {},
  locale = 'zh-CN',
): string {
  const resolved = systemMessageKey(key);
  const values = loadedResources.get(resolveLocale(locale)) ?? english;
  const template = resolved ? (values[resolved] ?? english[resolved]) : key;
  return template.replace(/\{(\d+)\}/g, (slot, id: string) => {
    const value = params[id];
    if (value === undefined) return slot;
    if (value && typeof value === 'object') {
      if ('systemError' in value) return String(value.systemError);
      if ('key' in value) {
        const nested = value as SystemMessage;
        return systemMessageText(nested.key, nested.params, locale);
      }
    }
    return stringifyParameter(value);
  });
}
