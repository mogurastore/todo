import { describe, expect, it } from "vitest";
import {
  advanceDueDate,
  advanceWeeklyDueDate,
  dueDateStatus,
  formatRecurrenceLabel,
  fromWeekdayBitmask,
  todayDateString,
  toWeekdayBitmask,
  validateTodoForm,
} from "./todos";

describe("todayDateString", () => {
  it("returns the JST calendar date", () => {
    expect(todayDateString(new Date("2026-12-05T14:59:59Z"))).toBe(
      "2026-12-05",
    );
    expect(todayDateString(new Date("2026-12-05T15:00:00Z"))).toBe(
      "2026-12-06",
    );
  });
});

describe("dueDateStatus", () => {
  it("classifies a due date before today as overdue", () => {
    expect(dueDateStatus("2026-12-19", "2026-12-20")).toBe("overdue");
  });

  it("classifies a due date equal to today as today", () => {
    expect(dueDateStatus("2026-12-20", "2026-12-20")).toBe("today");
  });

  it("returns null for a due date after today", () => {
    expect(dueDateStatus("2026-12-21", "2026-12-20")).toBeNull();
  });
});

describe("validateTodoForm dueDate", () => {
  it("accepts a valid and a past due date", () => {
    expect(validateTodoForm({ title: "x", dueDate: "2026-12-10" })).toEqual({
      data: {
        title: "x",
        memo: null,
        dueDate: "2026-12-10",
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
        recurrenceWeekdays: null,
      },
    });
    expect(validateTodoForm({ title: "x", dueDate: "2000-01-01" })).toEqual({
      data: {
        title: "x",
        memo: null,
        dueDate: "2000-01-01",
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
        recurrenceWeekdays: null,
      },
    });
  });

  it("rejects a non-existent calendar date", () => {
    const result = validateTodoForm({ title: "x", dueDate: "2026-02-30" });
    expect("error" in result && result.error).toContain("YYYY-MM-DD");
  });
});

describe("validateTodoForm isToday", () => {
  it("parses a checked box as true and a missing box as false", () => {
    expect(
      validateTodoForm({ title: "x", dueDate: "", isToday: "on" }),
    ).toEqual({
      data: {
        title: "x",
        memo: null,
        dueDate: null,
        isToday: true,
        recurrenceInterval: null,
        recurrenceUnit: null,
        recurrenceWeekdays: null,
      },
    });
    expect(validateTodoForm({ title: "x", dueDate: "" })).toEqual({
      data: {
        title: "x",
        memo: null,
        dueDate: null,
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
        recurrenceWeekdays: null,
      },
    });
    expect(
      validateTodoForm({ title: "x", dueDate: "", isToday: ["false", "true"] }),
    ).toEqual({
      data: expect.objectContaining({ isToday: true }),
    });
    expect(
      validateTodoForm({ title: "x", dueDate: "", isToday: ["false"] }),
    ).toEqual({
      data: expect.objectContaining({ isToday: false }),
    });
  });
});

describe("validateTodoForm recurrenceWeekdays", () => {
  it("accepts weekly recurrence with matching weekdays", () => {
    const result = validateTodoForm({
      title: "x",
      dueDate: "2026-12-14",
      recurrenceInterval: "1",
      recurrenceUnit: "week",
      recurrenceWeekdays: ["1", "3"],
    });
    expect("data" in result && result.data.recurrenceWeekdays).toEqual([1, 3]);
  });

  it("rejects weekly recurrence without weekdays", () => {
    const result = validateTodoForm({
      title: "x",
      dueDate: "2026-12-14",
      recurrenceInterval: "1",
      recurrenceUnit: "week",
      recurrenceWeekdays: null,
    });
    expect("error" in result && result.error).toContain(
      "繰り返し曜日を選択してください",
    );
  });

  it("rejects weekdays when unit is not week", () => {
    const result = validateTodoForm({
      title: "x",
      dueDate: "2026-12-10",
      recurrenceInterval: "1",
      recurrenceUnit: "day",
      recurrenceWeekdays: ["1"],
    });
    expect("error" in result && result.error).toContain(
      "繰り返し曜日は週のときのみ",
    );
  });

  it("rejects a due date that does not match the weekdays", () => {
    const result = validateTodoForm({
      title: "x",
      dueDate: "2026-12-15",
      recurrenceInterval: "1",
      recurrenceUnit: "week",
      recurrenceWeekdays: ["1", "3"],
    });
    expect("error" in result && result.error).toContain(
      "締め切り日は選択した曜日",
    );
  });
});

describe("validateTodoForm memo", () => {
  it("accepts a missing or blank memo as none", () => {
    expect(validateTodoForm({ title: "x" })).toEqual({
      data: {
        title: "x",
        memo: null,
        dueDate: null,
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
        recurrenceWeekdays: null,
      },
    });
    expect(validateTodoForm({ title: "x", memo: "" })).toEqual({
      data: {
        title: "x",
        memo: null,
        dueDate: null,
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
        recurrenceWeekdays: null,
      },
    });
    expect(validateTodoForm({ title: "x", memo: "   \n  " })).toEqual({
      data: {
        title: "x",
        memo: null,
        dueDate: null,
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
        recurrenceWeekdays: null,
      },
    });
  });

  it("accepts multiline text and trims outer whitespace", () => {
    expect(validateTodoForm({ title: "x", memo: "  one\ntwo\n  " })).toEqual({
      data: {
        title: "x",
        memo: "one\ntwo",
        dueDate: null,
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
        recurrenceWeekdays: null,
      },
    });
  });

  it("rejects a memo that is too long", () => {
    const result = validateTodoForm({ title: "x", memo: "a".repeat(5001) });
    expect("error" in result && result.error).toContain("メモは5000文字以内");
  });
});

describe("validateTodoForm recurrence", () => {
  it("accepts empty recurrence as none", () => {
    expect(validateTodoForm({ title: "x" })).toEqual({
      data: {
        title: "x",
        memo: null,
        dueDate: null,
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
        recurrenceWeekdays: null,
      },
    });
    expect(
      validateTodoForm({
        title: "x",
        recurrenceInterval: "",
        recurrenceUnit: "",
      }),
    ).toEqual({
      data: {
        title: "x",
        memo: null,
        dueDate: null,
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
        recurrenceWeekdays: null,
      },
    });
  });

  it("accepts a valid interval and unit pair", () => {
    expect(
      validateTodoForm({
        title: "x",
        dueDate: "2026-12-10",
        recurrenceInterval: "1",
        recurrenceUnit: "week",
        recurrenceWeekdays: ["4"],
      }),
    ).toEqual({
      data: {
        title: "x",
        memo: null,
        dueDate: "2026-12-10",
        isToday: false,
        recurrenceInterval: 1,
        recurrenceUnit: "week",
        recurrenceWeekdays: [4],
      },
    });
    expect(
      validateTodoForm({
        title: "x",
        dueDate: "2026-12-10",
        recurrenceInterval: "99",
        recurrenceUnit: "year",
      }),
    ).toEqual({
      data: {
        title: "x",
        memo: null,
        dueDate: "2026-12-10",
        isToday: false,
        recurrenceInterval: 99,
        recurrenceUnit: "year",
        recurrenceWeekdays: null,
      },
    });
  });

  it("rejects a one-sided recurrence setting", () => {
    const onlyInterval = validateTodoForm({
      title: "x",
      recurrenceInterval: "1",
      recurrenceUnit: "",
    });
    expect("error" in onlyInterval && onlyInterval.error).toContain(
      "繰り返しの単位を選択してください",
    );
    const onlyUnit = validateTodoForm({
      title: "x",
      recurrenceInterval: "",
      recurrenceUnit: "week",
    });
    expect("error" in onlyUnit && onlyUnit.error).toContain(
      "繰り返しの間隔を入力してください",
    );
  });

  it("rejects an out-of-range or non-integer interval", () => {
    for (const interval of ["0", "100", "1.5", "abc"]) {
      const result = validateTodoForm({
        title: "x",
        dueDate: "2026-12-10",
        recurrenceInterval: interval,
        recurrenceUnit: "week",
      });
      expect("error" in result && result.error).toContain(
        "繰り返しの間隔は1から99の整数で入力してください",
      );
    }
  });

  it("rejects an invalid unit", () => {
    const result = validateTodoForm({
      title: "x",
      dueDate: "2026-12-10",
      recurrenceInterval: "1",
      recurrenceUnit: "hour",
    });
    expect("error" in result && result.error).toContain("繰り返しの単位");
  });

  it("rejects a recurrence without a due date", () => {
    const result = validateTodoForm({
      title: "x",
      recurrenceInterval: "1",
      recurrenceUnit: "week",
    });
    expect("error" in result && result.error).toContain(
      "繰り返しを設定するには締め切り日を入力してください",
    );
    const withEmptyDue = validateTodoForm({
      title: "x",
      dueDate: "",
      recurrenceInterval: "1",
      recurrenceUnit: "week",
    });
    expect("error" in withEmptyDue && withEmptyDue.error).toContain(
      "繰り返しを設定するには締め切り日を入力してください",
    );
  });
});

describe("advanceDueDate", () => {
  it("advances days and weeks by calendar days", () => {
    expect(advanceDueDate("2026-12-10", 1, "day")).toBe("2026-12-11");
    expect(advanceDueDate("2026-12-10", 3, "day")).toBe("2026-12-13");
    expect(advanceDueDate("2026-12-10", 1, "week")).toBe("2026-12-17");
    expect(advanceDueDate("2026-12-10", 2, "week")).toBe("2026-12-24");
  });

  it("advances months and years on the calendar", () => {
    expect(advanceDueDate("2026-12-10", 1, "month")).toBe("2027-01-10");
    expect(advanceDueDate("2026-12-10", 1, "year")).toBe("2027-12-10");
  });

  it("clamps the month end", () => {
    expect(advanceDueDate("2026-01-31", 1, "month")).toBe("2026-02-28");
    expect(advanceDueDate("2024-02-29", 1, "year")).toBe("2025-02-28");
  });
});

describe("advanceWeeklyDueDate", () => {
  it("picks the next selected weekday in the same week", () => {
    expect(advanceWeeklyDueDate("2026-12-14", 1, [1, 3, 5])).toBe("2026-12-16");
    expect(advanceWeeklyDueDate("2026-12-16", 1, [1, 3, 5])).toBe("2026-12-18");
  });

  it("wraps to next week when no weekdays remain", () => {
    expect(advanceWeeklyDueDate("2026-12-18", 1, [1, 3, 5])).toBe("2026-12-21");
  });

  it("skips to every Nth week from the anchor week", () => {
    expect(advanceWeeklyDueDate("2026-12-16", 2, [1, 3])).toBe("2026-12-28");
  });
});

describe("formatRecurrenceLabel", () => {
  it("labels non-week units without weekdays", () => {
    expect(formatRecurrenceLabel(1, "day", null)).toBe("毎1日");
    expect(formatRecurrenceLabel(2, "month", null)).toBe("毎2月");
    expect(formatRecurrenceLabel(3, "year", [1])).toBe("毎3年");
  });

  it("labels weeks with sorted unique weekday names", () => {
    expect(formatRecurrenceLabel(1, "week", null)).toBe("毎1週");
    expect(formatRecurrenceLabel(1, "week", [])).toBe("毎1週");
    expect(formatRecurrenceLabel(2, "week", [3, 1, 1])).toBe("毎2週 月・水");
  });
});

describe("weekday bitmask", () => {
  it("converts weekdays to a bitmask ignoring out-of-range values", () => {
    expect(toWeekdayBitmask([1, 3])).toBe(10);
    expect(toWeekdayBitmask([3, 1, 1])).toBe(10);
    expect(toWeekdayBitmask([7, -1, 1.5, 2])).toBe(4);
    expect(toWeekdayBitmask([])).toBe(0);
  });

  it("converts a bitmask back to weekdays", () => {
    expect(fromWeekdayBitmask(10)).toEqual([1, 3]);
    expect(fromWeekdayBitmask(255)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("returns null for an unusable bitmask", () => {
    expect(fromWeekdayBitmask(null)).toBeNull();
    expect(fromWeekdayBitmask(undefined)).toBeNull();
    expect(fromWeekdayBitmask(1.5)).toBeNull();
    expect(fromWeekdayBitmask(0)).toBeNull();
    expect(fromWeekdayBitmask(-2)).toBeNull();
    expect(fromWeekdayBitmask(128)).toBeNull();
  });
});

describe("validateTodoForm error values", () => {
  it("keeps the raw field values when validation fails", () => {
    const res = validateTodoForm({
      title: "",
      memo: " keep memo ",
      dueDate: "2026-02-30",
      isToday: "on",
      recurrenceInterval: "2",
      recurrenceUnit: "week",
      recurrenceWeekdays: ["3, 1", "3", ""],
    });
    expect("error" in res).toBe(true);
    expect(res).toMatchObject({
      titleValue: "",
      memoValue: " keep memo ",
      dueDateValue: "2026-02-30",
      isTodayValue: true,
      recurrenceIntervalValue: "2",
      recurrenceUnitValue: "week",
      recurrenceWeekdaysValue: ["1", "3"],
    });
  });

  it("takes the first element of array-valued fields", () => {
    const res = validateTodoForm({
      title: ["kept", "ignored"],
      memo: [123],
      dueDate: "not-a-date",
    });
    expect(res).toMatchObject({
      titleValue: "kept",
      memoValue: "",
      dueDateValue: "not-a-date",
      isTodayValue: false,
      recurrenceIntervalValue: "",
      recurrenceUnitValue: "",
      recurrenceWeekdaysValue: [],
    });
  });

  it("returns empty values for a non-object input", () => {
    const res = validateTodoForm(null);
    expect("error" in res).toBe(true);
    expect(res).toMatchObject({
      titleValue: "",
      memoValue: "",
      dueDateValue: "",
      isTodayValue: false,
      recurrenceIntervalValue: "",
      recurrenceUnitValue: "",
      recurrenceWeekdaysValue: [],
    });
  });
});
