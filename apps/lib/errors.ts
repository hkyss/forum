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
  "alreadyMerged",
  "alreadyReported",
  "badgeAlreadyHeld",
  "badgeNotFound",
  "badgesAwardedByAdmin",
  "badgesRemovedByAdmin",
  "bookmarkNotFound",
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
  "invalidSubscription",
  "invalidValues",
  "inviteRefused",
  "leftConversation",
  "memberNotFound",
  "memberOrBadgeNotFound",
  "membersNotFound",
  "messageEmpty",
  "messagesNeedVerifiedEmail",
  "mutedUntil",
  "nameTooShort",
  "nestingTooDeep",
  "newTitleTooShort",
  "noDuplicateOfSelf",
  "noIgnoreSelf",
  "noIgnoreStaff",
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
  "sanctionsAreModeratorOnly",
  "settingsAreAdminOnly",
  "signInRequired",
  "signInToWrite",
  "slugTaken",
  "solutionByAuthorOrModerator",
  "sourceMissingOrForbidden",
  "sourceWouldBeEmpty",
  "subjectAndBodyMissing",
  "subjectMissing",
  "titleTooLong",
  "titleTooShort",
  "tooManyChoices",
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
 * A key that arrived as loose text — from a zod message, say, where the schema names the
 * reason rather than wording it. Anything unrecognised becomes the generic refusal instead of
 * reaching a reader as a bare identifier.
 */
export function toForumErrorKey(value: unknown): ForumErrorKey {
  return (FORUM_ERROR_KEYS as readonly string[]).includes(value as string)
    ? (value as ForumErrorKey)
    : "invalidData";
}
