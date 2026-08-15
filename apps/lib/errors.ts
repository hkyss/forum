/**
 * Every reason this forum refuses something.
 *
 * The server names the reason; the catalogue words it. That split is not tidiness — a domain
 * function has no reader and therefore no language: it runs inside a worker, inside a server
 * action, inside a test. Returning an English sentence from there is how a member reading the
 * forum in Russian ends up with an English refusal.
 *
 * The union is what keeps the two halves in step. A key that is not listed here will not
 * compile, and a key listed here without a translation fails the catalogue test.
 */
export const FORUM_ERROR_KEYS = [
  "accessClosed",
  "alreadyMember",
  "alreadyMerged",
  "alreadyReported",
  "approvalsAreModeratorOnly",
  /** Registration by approval: the account exists, the membership is not decided yet. */
  "awaitingApproval",
  "badgeAlreadyHeld",
  "badgeNotFound",
  "badgesAwardedByAdmin",
  "badgesRemovedByAdmin",
  "bookmarkNotFound",
  "botActionWrongTrigger",
  "botConditionNeedsFlag",
  "botConditionNeedsNumber",
  "botConditionNeedsValues",
  "botConditionWrongTrigger",
  "botNameTooShort",
  "botNeedsAction",
  "botNeedsCondition",
  "botNotFound",
  "botOneVerdict",
  /** A bot refused and had nothing of its own to say. */
  "botRefused",
  /**
   * A bot refused in the admin's own words. The wording of this one reason is a parameter
   * rather than a translation: an admin writes it in one language, and the catalogue's job is
   * only to carry it through — see ADR 0008.
   */
  "botRefusedWithReason",
  "botsAreAdminOnly",
  "bothHavePolls",
  "cannotDeletePost",
  "cannotEditPost",
  "cannotReplyHere",
  "cannotSplitFirstPost",
  "cannotStartTopicHere",
  "cannotVoteHere",
  "categoriesAreAdminOnly",
  "categoryHasChildren",
  "categoryHasChildrenNesting",
  "categoryHasTopics",
  "categoryNotFound",
  "categoryOwnParent",
  "colourFormat",
  "confirmEmailToWrite",
  "conversationNotFound",
  "destinationMissingOrForbidden",
  "destinationTopicNotFound",
  "destinationWasMerged",
  "emptyFile",
  "fileTooLarge",
  "fileTypeNotAllowed",
  "fileTypeRejected",
  "forbiddenWords",
  "imageUnreadable",
  "invalidData",
  "invalidEmail",
  "invalidSubscription",
  "invalidValues",
  "inviteAlreadyRevoked",
  "inviteCodeExpired",
  "inviteCodeGenerationFailed",
  "inviteCodeMissing",
  "inviteCodeOtherEmail",
  "inviteCodeRevoked",
  "inviteCodeUnknown",
  "inviteCodeUsed",
  "inviteHasNoEmail",
  "inviteNotActive",
  "inviteNotFound",
  "inviteNotYours",
  "inviteQuotaSpent",
  "invitesAreStaffOnly",
  "invitesNeedVerifiedEmail",
  "leftConversation",
  "memberNotFound",
  "memberOrBadgeNotFound",
  "membersNotFound",
  /** Registration by approval: they were looked at and turned away. */
  "membershipDeclined",
  "messageEmpty",
  "messagesNeedVerifiedEmail",
  "mutedUntil",
  "nameTooShort",
  "nestingTooDeep",
  "newTitleTooShort",
  "noDuplicateOfSelf",
  "noIgnoreSelf",
  "noIgnoreStaff",
  "noInvitesWhileMuted",
  "noLinksForNewMembers",
  "noMergeIntoSelf",
  "noMessageToSelf",
  "noPostsSelected",
  "noReportSelf",
  "noSanctionOnAdmin",
  "noSanctionOnSelf",
  "notADuplicate",
  "notModerator",
  "notModeratorOfDestination",
  "notModeratorOfTopic",
  "noteTooLong",
  "optionNotInPoll",
  "originalMissingOrForbidden",
  "originalTopicNotFound",
  "originalWasMerged",
  "parentNotFound",
  "pollClosed",
  "pollClosedByAuthorOrModerator",
  "pollMaxChoicesRange",
  "pollNeedsTwoOptions",
  "pollNotFound",
  "pollQuestionTooShort",
  "postNotFound",
  "postNotFoundOrHandled",
  "postTooLong",
  "postTooShort",
  "postsFromAnotherTopic",
  "reactionsNeedVerifiedEmail",
  "readRequiredForReplies",
  "readRequiredForTopics",
  "recipientIgnoresYou",
  "recipientMissing",
  "reportNotFound",
  "reportTargetMissing",
  "reportsAreModeratorOnly",
  "requestNotFoundOrHandled",
  "sanctionsAreModeratorOnly",
  "settingsAreAdminOnly",
  "signInRequired",
  "signInToWrite",
  /** Neither the name nor an address typed by hand left anything to transliterate. */
  "slugNeedsLatin",
  "slugTaken",
  "solutionByAuthorOrModerator",
  "sourceMissingOrForbidden",
  "sourceWouldBeEmpty",
  "subjectAndBodyMissing",
  "subjectMissing",
  "titleTooLong",
  "titleTooShort",
  "tooManyChoices",
  "tooManyInviteLetters",
  "tooManyMessages",
  "tooManyParticipants",
  "tooManyPosts",
  "tooManyReports",
  "tooManyUploads",
  "topicMissingOrForbidden",
  "topicNotFound",
  "topicWasMerged",
  "uploadsNeedVerifiedEmail"
] as const;

export type ForumErrorKey = (typeof FORUM_ERROR_KEYS)[number];

/** A refusal: which reason, and the values its wording needs. */
export type ForumError = {
  key: ForumErrorKey;
  params?: Record<string, string | number>;
};

export function err(key: ForumErrorKey, params?: Record<string, string | number>): ForumError {
  return params ? { key, params } : { key };
}

/**
 * Whether loose text is one of our reasons. Asked where the alternative is a real sentence
 * rather than a key: sign-up carries a refusal through Better Auth, which also throws messages
 * of its own, and only the ones named here may be looked up in the catalogue.
 */
export function isForumErrorKey(value: unknown): value is ForumErrorKey {
  return typeof value === "string" && (FORUM_ERROR_KEYS as readonly string[]).includes(value);
}

/**
 * A key that arrived as loose text — from a zod message, say, where the schema names the
 * reason rather than wording it. Anything unrecognised becomes the generic refusal instead of
 * reaching a reader as a bare identifier.
 */
export function toForumErrorKey(value: unknown): ForumErrorKey {
  return isForumErrorKey(value) ? value : "invalidData";
}
