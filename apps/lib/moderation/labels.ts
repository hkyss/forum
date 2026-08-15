/**
 * Report kinds, with no server dependency at all. The separate module exists for exactly that
 * reason: the report form is a client component, and importing from a module that reaches the
 * database would drag the whole server layer into the browser bundle.
 *
 * That these match the schema enum is checked by a type in target.ts. The wording lives in the
 * message catalogue under `report.reasons` and `report.targets`.
 */
export type ReportTargetType = "post" | "topic" | "private_message" | "user";

export type ReportReason = "spam" | "abuse" | "off_topic" | "illegal" | "other";

export const REPORT_REASONS: ReportReason[] = ["spam", "abuse", "off_topic", "illegal", "other"];

export const REPORT_TARGETS: ReportTargetType[] = ["post", "topic", "private_message", "user"];
