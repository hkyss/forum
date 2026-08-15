import type { RunBotsJob } from "../queue";
import { applyBotActions } from "./apply";
import { recordBotFindings, runBots } from "./run";
import { postPublishedSubject, reportFiledSubject } from "./subject";

/**
 * One pass of the bots over something that has already happened.
 *
 * It lives here rather than inside the worker's queue handler so that it can be run without a
 * queue: the worker's job is to take work off pg-boss, and what the work *is* should not be
 * reachable only through it.
 *
 * Nothing here enqueues anything. Bots are deaf to one another by construction — see ADR 0008 —
 * and this is the function where that would otherwise be easy to break.
 */
export async function runBotPass(job: RunBotsJob): Promise<void> {
  const subject =
    job.trigger === "post_published"
      ? await postPublishedSubject(job.postId)
      : await reportFiledSubject(job.reportId);

  // Deleted between the job being queued and being taken: nothing to judge.
  if (!subject) return;

  const run = await runBots(subject);
  if (!run.matches.length) return;

  const place =
    subject.trigger === "post_published"
      ? {
          postId: subject.postId,
          topicId: subject.topicId,
          categoryId: subject.post.categoryId
        }
      : subject.post
        ? {
            postId: subject.post.postId,
            topicId: subject.post.topicId,
            categoryId: subject.post.categoryId
          }
        : null;

  // A report against a member has no post behind it, so there is nothing to hide, lock or
  // move — only something to tell the moderator.
  if (place) await applyBotActions(run.matches, place);

  await recordBotFindings(
    run.matches,
    subject.trigger === "post_published"
      ? { type: "post", id: subject.postId }
      : { type: subject.report.targetType, id: subject.report.targetId }
  );
}
