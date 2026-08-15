import { relations } from "drizzle-orm";
import { index, integer, pgTable, text, timestamp, uuid, vector } from "drizzle-orm/pg-core";
import { topic } from "./forum";
import { EMBEDDING_DIMENSIONS } from "../../embeddings/config";

/**
 * What a topic is about, as a vector. One row per topic — the title together with the first
 * post, which is what the topic actually is (ADR 0005).
 *
 * A separate table rather than a column on `topics`: the vector is derived data with its own
 * lifecycle, it is written by the worker long after the topic exists, and post-level vectors
 * can later join it without touching the topics table.
 */
export const topicEmbedding = pgTable(
  "topic_embeddings",
  {
    topicId: uuid("topic_id")
      .primaryKey()
      .references(() => topic.id, { onDelete: "cascade" }),

    /**
     * Which model produced this vector, and how wide it is. Vectors from different models are
     * not comparable, so a changed model means every row here is stale — these two columns are
     * what makes that visible instead of silently wrong.
     */
    model: text("model").notNull(),
    dimensions: integer("dimensions").notNull(),

    /** Hash of the text that went in, so an unchanged topic is never embedded twice. */
    contentHash: text("content_hash").notNull(),

    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    /**
     * HNSW over cosine distance. Built for one width, which is the other reason a model of a
     * different size is a migration rather than a setting.
     */
    index("topic_embeddings_vector_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("topic_embeddings_model_idx").on(t.model)
  ]
);

export const topicEmbeddingRelations = relations(topicEmbedding, ({ one }) => ({
  topic: one(topic, { fields: [topicEmbedding.topicId], references: [topic.id] })
}));
