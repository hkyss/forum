"use client";

import { createContext, useContext, useState } from "react";

/** The post being answered, and the name shown while answering it. */
export type ReplyTarget = { postId: string; author: string };

/** The reply field's identifier — quoting scrolls to it and puts the caret in it. */
export const REPLY_FIELD_ID = "reply-body";

type Composer = {
  target: ReplyTarget | null;
  body: string;
  setBody: (value: string) => void;
  /** Point the reply at a post, optionally carrying its text in as a quote. */
  answer: (target: ReplyTarget, quote?: string) => void;
  /** Back to a reply to the topic as a whole. What is already written stays. */
  release: () => void;
  reset: () => void;
};

const ComposerContext = createContext<Composer | null>(null);

/**
 * What is being written, and to whom. It lives above both the posts and the reply field
 * because that is the only thing they share: pressing "quote" under the third post has to
 * reach the field at the bottom of the page.
 */
export function ReplyComposer({ children }: { children: React.ReactNode }) {
  const [target, setTarget] = useState<ReplyTarget | null>(null);
  const [body, setBody] = useState("");

  function answer(next: ReplyTarget, quote?: string) {
    setTarget(next);

    if (quote) {
      const quoted = quote
        .trim()
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n");
      setBody((current) => `${current.trimEnd()}\n\n${quoted}\n\n`.trimStart());
    }

    // The field is at the foot of a long page: without this the button would look broken.
    requestAnimationFrame(() => {
      const field = document.getElementById(REPLY_FIELD_ID);
      field?.scrollIntoView({ block: "center", behavior: "smooth" });
      field?.focus({ preventScroll: true });
    });
  }

  return (
    <ComposerContext.Provider
      value={{
        target,
        body,
        setBody,
        answer,
        release: () => setTarget(null),
        reset: () => {
          setTarget(null);
          setBody("");
        }
      }}
    >
      {children}
    </ComposerContext.Provider>
  );
}

/** Null where there is nothing to write into — a locked topic, or a reader who is not signed in. */
export function useComposer(): Composer | null {
  return useContext(ComposerContext);
}
