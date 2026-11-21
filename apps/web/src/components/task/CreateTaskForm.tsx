"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import SelectRHF from "../forms/SelectRHF";
import { tskSchema, type TaskFormValues } from "./task.schema";
import { useCreateTask } from "@/hooks/mutation/useCreateTask";
import { useUpdateTask } from "@/hooks/mutation/useUpdateTask";
import { useAssignTask } from "@/hooks/mutation/useAssignTask";
import { useProjectMembers } from "@/hooks/queries/useProjectMembers";
import useProject from "@/hooks/queries/useProject";
import { formatUserOptionLabel } from "@/lib/user-display";
import type { RichTextDocument } from "@/lib/api/rich-text.types";
import RichTextEditor from "@/components/rich-text/RichTextEditor";
import { legacyTextToRichText, sanitizeRichTextDocument } from "@/components/rich-text/rich-text.utils";
import { uploadTaskDescriptionImage } from "@/lib/api/description-image.api";

type TaskFormProps = {
  mode: "create" | "edit";
  taskId?: number;
  initialProjectId?: number;
  defaultValues?: TaskFormValues;
  descriptionContent?: RichTextDocument | null;
  projectOptions: {
    label: string;
    value: string;
  }[];
};

const TaskForm = ({
  mode,
  defaultValues,
  initialProjectId,
  descriptionContent = null,
  taskId,
  projectOptions,
}: TaskFormProps) => {
  const router = useRouter();
  const [initialRichText] = useState(
    () => {
      const content = descriptionContent ?? legacyTextToRichText(defaultValues?.description);
      return content ? sanitizeRichTextDocument(content) : null;
    },
  );
  const [richTextValue, setRichTextValue] = useState<RichTextDocument | null>(initialRichText);
  const [richTextChanged, setRichTextChanged] = useState(false);
  const [isDescriptionImageUploading, setIsDescriptionImageUploading] = useState(false);
  const [createdTaskAssignment, setCreatedTaskAssignment] = useState<{
    taskId: number;
    projectId: number;
    assigneeId: number;
    error: string;
  } | null>(null);
  const uploadDescriptionImage = useCallback(async (file: File) => {
    if (mode !== "edit" || !taskId) throw new Error("Save the task before uploading images.");
    return uploadTaskDescriptionImage(taskId, file);
  }, [mode, taskId]);

  const form = useForm<TaskFormValues>({
    resolver: zodResolver(tskSchema),

    defaultValues: defaultValues ?? {
      title: "",
      description: "",
      projectId:
        initialProjectId &&
        projectOptions.some((project) => project.value === String(initialProjectId))
          ? String(initialProjectId)
          : "",
      assigneeId: "",
      status: "TODO",
      priority: "MEDIUM",
      dueDate: "",
    },
  });

  const selectedProjectValue = useWatch({
    control: form.control,
    name: "projectId",
  });
  const selectedProjectId = selectedProjectValue
    ? Number(selectedProjectValue)
    : Number.NaN;
  const hasSelectedProject =
    Number.isSafeInteger(selectedProjectId) && selectedProjectId > 0;
  const projectQuery = useProject(selectedProjectId);
  const membersQuery = useProjectMembers(
    selectedProjectId,
    hasSelectedProject,
  );
  const eligibleAssigneeIds = useMemo(() => {
    const ids = new Set<number>();
    if (projectQuery.data?.ownerId) ids.add(projectQuery.data.ownerId);
    for (const member of membersQuery.data ?? []) ids.add(member.userId);
    return ids;
  }, [membersQuery.data, projectQuery.data]);
  const previousProjectValue = useRef(selectedProjectValue);

  useEffect(() => {
    if (previousProjectValue.current !== selectedProjectValue) {
      previousProjectValue.current = selectedProjectValue;
      form.setValue("assigneeId", "", {
        shouldDirty: true,
        shouldValidate: true,
      });
      return;
    }

    if (
      mode === "edit" &&
      hasSelectedProject &&
      projectQuery.isSuccess &&
      membersQuery.isSuccess &&
      form.getValues("assigneeId") &&
      !eligibleAssigneeIds.has(Number(form.getValues("assigneeId")))
    ) {
      form.setValue("assigneeId", "", {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
  }, [
    eligibleAssigneeIds,
    form,
    hasSelectedProject,
    membersQuery.isSuccess,
    mode,
    projectQuery.isSuccess,
    selectedProjectValue,
  ]);

  const assigneeOptions = [
    { label: "Unassigned", value: "" },
    ...(projectQuery.data
      ? [
          {
            label: formatUserOptionLabel(projectQuery.data.owner),
            value: String(projectQuery.data.ownerId),
          },
        ]
      : []),
    ...(membersQuery.data ?? [])
      .filter((member) => member.userId !== projectQuery.data?.ownerId)
      .map((member) => {
        return {
          label: formatUserOptionLabel(member),
          value: String(member.userId),
        };
      }),
  ];

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = form;
  const { mutateAsync: createTask, isPending: isCreating } = useCreateTask();
  const { mutateAsync: updateTask, isPending: isUpdating } = useUpdateTask();
  const assignTaskMutation = useAssignTask();

  const assignmentLoading =
    hasSelectedProject && (projectQuery.isPending || membersQuery.isPending);
  const assignmentError = projectQuery.isError
    ? projectQuery.error
    : membersQuery.isError
      ? membersQuery.error
      : null;

  const retryCreatedAssignment = async () => {
    if (!createdTaskAssignment || assignTaskMutation.isPending) return;

    try {
      await assignTaskMutation.mutateAsync(createdTaskAssignment);
      toast.success("Task created and assigned successfully");
      router.push(`/tasks/${createdTaskAssignment.taskId}`);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Please try assigning the task again.";
      setCreatedTaskAssignment((current) =>
        current ? { ...current, error: message } : current,
      );
      toast.error(`The task was created, but assignment failed: ${message}`);
    }
  };

  const onSubmit = async (data: TaskFormValues) => {
    if (isDescriptionImageUploading) {
      toast.error("Wait for image uploads to finish before saving the task.");
      return;
    }
    const { assigneeId, description: legacyDescription, ...taskFormData } = data;
    void legacyDescription;
    const selectedAssigneeId = assigneeId ? Number(assigneeId) : null;
    const originalAssigneeId = defaultValues?.assigneeId ?? "";
    const assignmentChanged =
      mode === "create"
        ? selectedAssigneeId !== null
        : assigneeId !== originalAssigneeId;

    try {
      if (
        assignmentChanged &&
        selectedAssigneeId !== null &&
        (assignmentLoading || assignmentError)
      ) {
        throw new Error("Wait for project assignees to finish loading.");
      }

      if (
        assignmentChanged &&
        selectedAssigneeId !== null &&
        !eligibleAssigneeIds.has(selectedAssigneeId)
      ) {
        throw new Error(
          "Choose the project owner or an active member of the selected project.",
        );
      }

      const payload = {
        ...taskFormData,
        projectId: Number(data.projectId),
        ...(richTextChanged && {
          descriptionContent: richTextValue,
        }),
      };

      if (mode === "create") {
        const task = await createTask(payload);

        if (selectedAssigneeId !== null) {
          try {
            await assignTaskMutation.mutateAsync({
              taskId: task.id,
              projectId: task.projectId,
              assigneeId: selectedAssigneeId,
            });
          } catch (error) {
            const message =
              error instanceof Error
                ? error.message
                : "Please try assigning the task again.";
            setCreatedTaskAssignment({
              taskId: task.id,
              projectId: task.projectId,
              assigneeId: selectedAssigneeId,
              error: message,
            });
            toast.error(
              `The task was created, but assignment failed: ${message}. Retry will not create another task.`,
            );
            return;
          }
        }

        toast.success(
          selectedAssigneeId === null
            ? "Task created successfully"
            : "Task created and assigned successfully",
        );

        router.push("/tasks");

        return;
      }

      if (!taskId) {
        throw new Error("Task ID is required");
      }

      const task = await updateTask({ data: payload, id: taskId });

      if (assignmentChanged) {
        try {
          await assignTaskMutation.mutateAsync({
            taskId,
            projectId: payload.projectId,
            assigneeId: selectedAssigneeId,
          });
        } catch (error) {
          toast.error(
            `Task details were saved, but assignment failed: ${error instanceof Error ? error.message : "Please try again."}`,
          );
          return;
        }
      }

      toast.success(
        assignmentChanged
          ? "Task updated and assignment saved successfully"
          : "Task updated successfully",
      );
      router.push(`/tasks/${task.id}`);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again.",
      );
    }
  };

  if (createdTaskAssignment) {
    return (
      <div className="space-y-4 rounded-lg border border-warning/30 bg-warning/10 p-4">
        <div role="alert" className="space-y-1">
          <p className="font-medium text-warning">
            The task was created, but assignment did not complete.
          </p>
          <p className="text-sm text-warning">{createdTaskAssignment.error}</p>
          <p className="text-sm text-warning">
            Retrying will assign the existing task; it will not create another one.
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={assignTaskMutation.isPending}
            onClick={() => router.push(`/tasks/${createdTaskAssignment.taskId}`)}
          >
            Open created task
          </Button>
          <Button
            type="button"
            disabled={assignTaskMutation.isPending}
            onClick={() => void retryCreatedAssignment()}
          >
            {assignTaskMutation.isPending ? "Retrying..." : "Retry assignment"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <FormProvider {...form}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        {/* Task Title */}
        <div>
          <label className="mb-2 block text-sm font-medium">Task Title</label>

          <Input placeholder="Enter task title" {...register("title")} />

          {errors.title && (
            <p className="mt-1 text-sm text-destructive">{errors.title.message}</p>
          )}
        </div>

        {/* Description */}
        <div>
          <label className="mb-2 block text-sm font-medium">Description</label>
          <RichTextEditor
            initialContent={initialRichText}
            disabled={isSubmitting || isCreating || isUpdating || isDescriptionImageUploading}
            onChange={(content) => {
              setRichTextChanged(true);
              setRichTextValue(content);
            }}
            label="Task description editor"
            onImageUpload={mode === "edit" && taskId ? uploadDescriptionImage : undefined}
            onImageUploadStateChange={setIsDescriptionImageUploading}
            imageUnavailableMessage={mode === "create" ? "Save the task first, then open Edit to upload description images." : undefined}
          />
        </div>

        {/* Project + Priority */}
        <div className="grid gap-6 sm:grid-cols-2">
          <SelectRHF
            name="projectId"
            label="Project"
            placeholder="Select project"
            options={projectOptions ?? []}
            disabled={isSubmitting}
          />

          <SelectRHF
            name="priority"
            label="Priority"
            placeholder="Select priority"
            options={[
              {
                label: "Low",
                value: "LOW",
              },
              {
                label: "Medium",
                value: "MEDIUM",
              },
              {
                label: "High",
                value: "HIGH",
              },
              {
                label: "Urgent",
                value: "URGENT",
              },
            ]}
          />
        </div>

        <div className="max-w-md space-y-2">
          <SelectRHF
            name="assigneeId"
            label="Assignee"
            placeholder="Select an assignee"
            options={assigneeOptions}
            disabled={
              !hasSelectedProject ||
              assignmentLoading ||
              Boolean(assignmentError) ||
              isSubmitting
            }
          />
          {assignmentLoading && (
            <p className="text-sm text-muted-foreground">
              Loading project owner and active members...
            </p>
          )}
          {assignmentError && (
            <div className="space-y-1" role="alert">
              <p className="text-sm text-destructive">
                Could not load eligible assignees: {assignmentError.message}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  void projectQuery.refetch();
                  void membersQuery.refetch();
                }}
              >
                Retry loading assignees
              </Button>
            </div>
          )}
          {hasSelectedProject &&
            !assignmentLoading &&
            !assignmentError &&
            membersQuery.isSuccess &&
            membersQuery.data.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Only the project owner is available; there are no active project
                members.
              </p>
            )}
        </div>

        {/* Status + Due Date */}
        <div className="grid gap-6 sm:grid-cols-2">
          <SelectRHF
            name="status"
            label="Status"
            placeholder="Select status"
            options={[
              {
                label: "To Do",
                value: "TODO",
              },
              {
                label: "In Progress",
                value: "IN_PROGRESS",
              },
              {
                label: "In Review",
                value: "IN_REVIEW",
              },
              {
                label: "Completed",
                value: "COMPLETED",
              },
            ]}
          />

          <div>
            <label className="mb-2 block text-sm font-medium">Due Date</label>

            <Input type="date" {...register("dueDate")} />

            {errors.dueDate && (
              <p className="mt-1 text-sm text-destructive">
                {errors.dueDate.message}
              </p>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.back()}
            className="cursor-pointer"
          >
            Cancel
          </Button>

          <Button
            type="submit"
            disabled={
              isUpdating || isCreating || assignTaskMutation.isPending || isSubmitting
              || isDescriptionImageUploading
            }
            className="cursor-pointer"
          >
            {mode === "create"
              ? isCreating
                ? "Creating..."
                : "Create Task"
              : isUpdating
                ? "Saving..."
                : "Save Changes"}
          </Button>
        </div>
      </form>
    </FormProvider>
  );
};

export default TaskForm;
