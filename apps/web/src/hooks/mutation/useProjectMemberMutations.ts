import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  addProjectMember,
  removeProjectMember,
  type AddProjectMemberInput,
  type RemoveProjectMemberInput,
} from "@/lib/api/project-collaboration.api";
import { projectCollaborationQueryKeys } from "@/hooks/queries/useProjectMembers";
import { projectTaskOverviewQueryKeys } from "@/hooks/queries/useProjectTaskOverview";
import { taskActivityQueryKeys } from "@/hooks/queries/useTaskActivities";

export const useAddProjectMember = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: AddProjectMemberInput) => addProjectMember(input),
    onSuccess: async (_, { projectId }) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: projectCollaborationQueryKeys.members(projectId),
        }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
      ]);
    },
  });
};

export const useRemoveProjectMember = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: RemoveProjectMemberInput) => removeProjectMember(input),
    onSuccess: async (_, { projectId }) => {
      await queryClient.invalidateQueries({
        queryKey: projectCollaborationQueryKeys.members(projectId),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["project-tasks", projectId] }),
        queryClient.invalidateQueries({
          queryKey: projectTaskOverviewQueryKeys.project(projectId),
        }),
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: taskActivityQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
      ]);
    },
  });
};
