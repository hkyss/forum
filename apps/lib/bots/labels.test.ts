/**
 * The seam between the vocabulary and the words for it.
 *
 * A kind keeps its dots so that `post.hide` is the same string a moderator's action writes into
 * the audit; next-intl reads a dot as nesting, so the catalogue spells the same kind with
 * underscores. Two conventions in one place is exactly the sort of thing that drifts, and this
 * is what holds them together — in both languages at once.
 */
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import ru from "../../messages/ru.json";
import {
  ACTIONS_FOR_TRIGGER,
  BOT_ACTIONS,
  BOT_CONDITIONS,
  BOT_TRIGGERS,
  CONDITION_SHAPE,
  CONDITION_TRIGGERS,
  conditionsForTrigger,
  messageKey
} from "./labels";

const catalogues = { en: en.bots, ru: ru.bots };

describe("the vocabulary and its wording", () => {
  for (const [locale, table] of Object.entries(catalogues)) {
    it(`words every condition and action in ${locale}`, () => {
      const missing = [
        ...BOT_CONDITIONS.filter(
          (kind) => !(table.conditionKinds as Record<string, string>)[messageKey(kind)]?.trim()
        ),
        ...BOT_ACTIONS.filter(
          (kind) => !(table.actionKinds as Record<string, string>)[messageKey(kind)]?.trim()
        )
      ];

      expect(missing).toEqual([]);
    });

    it(`words every trigger and mode in ${locale}`, () => {
      for (const trigger of BOT_TRIGGERS) {
        expect((table.triggers as Record<string, string>)[trigger], trigger).toBeTruthy();
        expect((table.triggerHint as Record<string, string>)[trigger], trigger).toBeTruthy();
      }

      for (const mode of ["off", "observing", "active"]) {
        expect((table.modes as Record<string, string>)[mode], mode).toBeTruthy();
        expect((table.modeHint as Record<string, string>)[mode], mode).toBeTruthy();
      }
    });

    it(`carries no key next-intl would read as nesting in ${locale}`, () => {
      const dotted = [
        ...Object.keys(table.conditionKinds),
        ...Object.keys(table.actionKinds)
      ].filter((key) => key.includes("."));

      expect(dotted).toEqual([]);
    });

    it(`says nothing in ${locale} the vocabulary no longer has`, () => {
      const known = new Set(BOT_CONDITIONS.map(messageKey));
      const orphans = Object.keys(table.conditionKinds).filter((key) => !known.has(key));

      expect(orphans).toEqual([]);
    });
  }

  it("gives every condition a shape and at least one trigger that can answer it", () => {
    for (const kind of BOT_CONDITIONS) {
      expect(CONDITION_SHAPE[kind], kind).toBeTruthy();
      expect(CONDITION_TRIGGERS[kind].length, kind).toBeGreaterThan(0);
    }
  });

  it("leaves no trigger without something to ask and something to do", () => {
    for (const trigger of BOT_TRIGGERS) {
      expect(conditionsForTrigger(trigger).length, trigger).toBeGreaterThan(0);
      expect(ACTIONS_FOR_TRIGGER[trigger].length, trigger).toBeGreaterThan(0);
    }
  });

  it("keeps the verdicts in the write path and nowhere else", () => {
    expect(ACTIONS_FOR_TRIGGER.post_saving).toContain("verdict.refuse");
    expect(ACTIONS_FOR_TRIGGER.post_published).not.toContain("verdict.refuse");
    expect(ACTIONS_FOR_TRIGGER.report_filed).not.toContain("verdict.review");
  });
});
