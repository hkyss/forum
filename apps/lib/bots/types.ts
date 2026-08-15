import type { BotActionKind, BotConditionKind, Role } from "../db/schema";
import type { reportReasonEnum } from "../db/schema";
import type { ReportTargetType } from "../moderation/labels";

type ReportReason = (typeof reportReasonEnum.enumValues)[number];

/**
 * Everything about a post that a condition may read, whatever brought it to the engine. A post
 * being saved and a post already published are the same facts gathered at different moments,
 * so they are the same shape.
 */
export type PostFacts = {
  body: string;
  /** Only a topic's first post carries one; a reply's is null. */
  title: string | null;
  isFirstPost: boolean;
  /** An edit rather than a first save. The same trigger, told apart by a condition. */
  isEdit: boolean;
  categoryId: string;
  tagIds: string[];
  /**
   * Attachments are linked to a post after it is written, so this is always zero under the
   * saving trigger. It means something once the post exists.
   */
  attachmentCount: number;
  author: {
    role: Role;
    isTrusted: boolean;
    reputation: number;
    postsCount: number;
    createdAt: Date;
  };
  /**
   * Publishing attempts inside the forum's window. The engine only reads it: advancing the
   * counter is the write path's own bookkeeping — see ADR 0009.
   */
  attemptsInWindow: number;
};

/** Text reaching the forum, inside the write path. The only trigger that may still refuse. */
export type PostSavingSubject = {
  trigger: "post_saving";
  post: PostFacts;
};

/** A post that made it through, in the worker. */
export type PostPublishedSubject = {
  trigger: "post_published";
  postId: string;
  topicId: string;
  post: PostFacts;
};

/**
 * A member's report, in the worker. A bot's own report is never a trigger — bots are deaf to
 * one another, see ADR 0008.
 */
export type ReportFiledSubject = {
  trigger: "report_filed";
  report: {
    reason: ReportReason;
    targetType: ReportTargetType;
    targetId: string;
    /** Open reports standing on this target, this one included. */
    openCount: number;
  };
  /** The reported post, when the report is about one. Otherwise there is no post to read. */
  post: (PostFacts & { postId: string; topicId: string }) | null;
};

export type BotSubject = PostSavingSubject | PostPublishedSubject | ReportFiledSubject;

/**
 * The post a subject is about, if it is about one. A report against a member has no post
 * behind it, and every condition that reads a post is unanswerable there.
 */
export function factsOf(subject: BotSubject): PostFacts | null {
  return subject.post;
}

export type LoadedCondition = {
  kind: BotConditionKind;
  numberValue: number | null;
  flagValue: boolean | null;
  textValues: string[] | null;
  categoryIds: string[];
  tagIds: string[];
};

export type LoadedAction = {
  kind: BotActionKind;
  reason: ReportReason | null;
  targetCategoryId: string | null;
  note: string | null;
};

export type LoadedBot = {
  id: string;
  name: string;
  /** A bot that is off is never loaded, so only these two states reach the engine. */
  mode: "observing" | "active";
  explanation: string | null;
  explanationKey: string | null;
  conditions: LoadedCondition[];
  actions: LoadedAction[];
};

/** Ordered by severity: a run collapses to the strictest verdict any bot asked for. */
export type BotVerdict = "allow" | "review" | "refuse";
