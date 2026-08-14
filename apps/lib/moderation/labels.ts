/**
 * Подписи и типы жалоб — без единой серверной зависимости. Отдельный модуль
 * нужен именно поэтому: форма жалобы клиентская, и импорт из модуля, который
 * тянет за собой доступ к БД, утащил бы в браузерный бандл весь серверный слой.
 *
 * Совпадение с перечислением в схеме проверяется типом в target.ts.
 */
export type ReportTargetType = "post" | "topic" | "private_message" | "user";

export type ReportReason = "spam" | "abuse" | "off_topic" | "illegal" | "other";

export const REPORT_REASONS: ReportReason[] = ["spam", "abuse", "off_topic", "illegal", "other"];

export const REASON_LABEL: Record<ReportReason, string> = {
  spam: "Спам или реклама",
  abuse: "Оскорбления или травля",
  off_topic: "Не по теме раздела",
  illegal: "Противозаконное содержимое",
  other: "Другое"
};

export const TARGET_LABEL: Record<ReportTargetType, string> = {
  post: "сообщение",
  topic: "тему",
  user: "участника",
  private_message: "личное сообщение"
};
