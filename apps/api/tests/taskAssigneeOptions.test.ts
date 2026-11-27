import { describe, expect, it } from "vitest";
import {
  buildTaskAssigneeOptions,
  getEligibleTaskAssigneeIds,
  getExistingUnavailableAssigneeOption,
} from "../../web/src/components/task/task-assignee-options.js";

describe("task assignee options", () => {
  const activeMember = {
    userId: 12,
    isActive: true,
    name: "Active Member",
    email: "active@example.com",
  };
  const inactiveMember = {
    userId: 13,
    isActive: false,
  };

  it("keeps active members eligible and excludes inactive members", () => {
    const eligibleIds = getEligibleTaskAssigneeIds(
      { id: 11, name: "Owner", email: "owner@example.com" },
      [activeMember, inactiveMember],
    );

    expect(eligibleIds).toEqual(new Set([11, 12]));
  });

  it("offers active users but not inactive members for new assignments", () => {
    const result = buildTaskAssigneeOptions({
      owner: { id: 11, name: "Owner", email: "owner@example.com" },
      ownerId: 11,
      members: [activeMember, inactiveMember],
      isEdit: false,
      existingAssigneeId: null,
      existingAssignee: null,
      eligibilityLoaded: true,
    });

    expect(result.options.map((option) => option.value)).toEqual([
      "",
      "11",
      "12",
    ]);
    expect(result.options[0]).toMatchObject({ label: "Unassigned" });
  });

  it("does not treat an owner with unavailable details as eligible", () => {
    const result = buildTaskAssigneeOptions({
      owner: null,
      ownerId: 11,
      members: [activeMember],
      isEdit: false,
      existingAssigneeId: null,
      existingAssignee: null,
      eligibilityLoaded: true,
    });

    expect(result.eligibleAssigneeIds).toEqual(new Set([12]));
    expect(result.options.map((option) => option.value)).not.toContain("11");
  });

  it("preserves an existing inactive assignee as a disabled edit option", () => {
    const result = buildTaskAssigneeOptions({
      owner: null,
      ownerId: 11,
      members: [activeMember, inactiveMember],
      isEdit: true,
      existingAssigneeId: inactiveMember.userId,
      existingAssignee: { name: "Inactive Member", email: "inactive@example.com" },
      eligibilityLoaded: true,
    });

    expect(result.options).toContainEqual({
      label:
        "Inactive Member (inactive@example.com) (inactive - not assignable)",
      value: "13",
      disabled: true,
    });
    expect(result.options[0]).toMatchObject({ label: "Unassigned", value: "" });
  });

  it("does not preserve unavailable assignees for new tasks or before eligibility loads", () => {
    const eligibleIds = getEligibleTaskAssigneeIds(null, [activeMember]);

    expect(
      getExistingUnavailableAssigneeOption({
        isEdit: false,
        assigneeId: 13,
        eligibleAssigneeIds: eligibleIds,
        eligibilityLoaded: true,
        label: "Inactive Member",
      }),
    ).toBeNull();
    expect(
      getExistingUnavailableAssigneeOption({
        isEdit: true,
        assigneeId: 13,
        eligibleAssigneeIds: eligibleIds,
        eligibilityLoaded: false,
        label: "Inactive Member",
      }),
    ).toBeNull();
  });
});
