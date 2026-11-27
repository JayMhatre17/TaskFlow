import { formatUserOptionLabel } from "../../lib/user-display";

export type TaskAssigneeOwner = {
  id: number;
  name: string;
  email: string;
} | null;

export type TaskAssigneeMember = {
  userId: number;
  isActive: boolean;
  name?: string;
  email?: string;
};

export type TaskAssigneeOption = {
  label: string;
  value: string;
  disabled?: boolean;
};

export const getEligibleTaskAssigneeIds = (
  owner: TaskAssigneeOwner,
  members: readonly TaskAssigneeMember[],
) => {
  const ids = new Set<number>();
  if (owner) ids.add(owner.id);
  for (const member of members) {
    if (member.isActive) ids.add(member.userId);
  }
  return ids;
};

export const getExistingUnavailableAssigneeOption = ({
  isEdit,
  assigneeId,
  eligibleAssigneeIds,
  eligibilityLoaded,
  label,
}: {
  isEdit: boolean;
  assigneeId: number | null;
  eligibleAssigneeIds: ReadonlySet<number>;
  eligibilityLoaded: boolean;
  label: string;
}): TaskAssigneeOption | null => {
  if (
    !isEdit ||
    assigneeId === null ||
    !eligibilityLoaded ||
    eligibleAssigneeIds.has(assigneeId)
  ) {
    return null;
  }

  return {
    label: `${label} (inactive - not assignable)`,
    value: String(assigneeId),
    disabled: true,
  };
};

export const buildTaskAssigneeOptions = ({
  owner,
  ownerId,
  members,
  isEdit,
  existingAssigneeId,
  existingAssignee,
  eligibilityLoaded,
}: {
  owner: TaskAssigneeOwner;
  ownerId: number | null;
  members: readonly TaskAssigneeMember[];
  isEdit: boolean;
  existingAssigneeId: number | null;
  existingAssignee: { name: string; email: string } | null;
  eligibilityLoaded: boolean;
}) => {
  const eligibleAssigneeIds = getEligibleTaskAssigneeIds(owner, members);
  const existingUnavailableAssigneeOption =
    getExistingUnavailableAssigneeOption({
      isEdit,
      assigneeId: existingAssigneeId,
      eligibleAssigneeIds,
      eligibilityLoaded,
      label: formatUserOptionLabel(existingAssignee, "Former user"),
    });

  const options: TaskAssigneeOption[] = [
    { label: "Unassigned", value: "" },
    ...(owner
      ? [{ label: formatUserOptionLabel(owner), value: String(owner.id) }]
      : []),
    ...members
      .filter((member) => member.isActive && member.userId !== ownerId)
      .map((member) => ({
        label: formatUserOptionLabel(member),
        value: String(member.userId),
      })),
    ...(existingUnavailableAssigneeOption
      ? [existingUnavailableAssigneeOption]
      : []),
  ];

  return {
    eligibleAssigneeIds,
    existingUnavailableAssigneeOption,
    options,
  };
};
