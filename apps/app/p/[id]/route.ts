import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { post, topic } from "@/lib/db/schema";
import { requireForumAccess } from "@/lib/permissions";

/**
 * A permanent link to a post by its identifier.
 *
 * A post's position is tied to its topic, and moderators move topics around: merging,
 * splitting, relocating. The identifier never changes, so a link of this shape survives any
 * rearrangement and leads to wherever the post is now.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  // Which topic a post sits in is already something to tell only a reader: a closed forum
  // would otherwise name its topics in the Location header of a link nobody may follow.
  await requireForumAccess();

  const { id } = await params;

  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return new Response("Invalid link", { status: 400 });
  }

  const [row] = await db
    .select({ slug: topic.slug, position: post.position })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .where(eq(post.id, id))
    .limit(1);

  if (!row) {
    return new Response("Post not found", { status: 404 });
  }

  // The topic page checks the rights itself: people who cannot see it end up here too.
  redirect(`/t/${row.slug}#post-${row.position}`);
}
