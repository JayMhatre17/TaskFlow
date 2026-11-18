"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Check, LoaderCircle, Pencil, RotateCcw, Trash2, X } from "lucide-react";
import { useCurrentUser } from "@/hooks/queries/useAuth";
import { useTaskComments } from "@/hooks/queries/useTaskComments";
import { useCreateTaskComment } from "@/hooks/mutation/useCreateTaskComment";
import { useUpdateTaskComment } from "@/hooks/mutation/useUpdateTaskComment";
import { useDeleteTaskComment } from "@/hooks/mutation/useDeleteTaskComment";
import { useUploadTaskCommentAttachments } from "@/hooks/mutation/useUploadTaskCommentAttachments";
import { useProjectMembers } from "@/hooks/queries/useProjectMembers";
import useProject from "@/hooks/queries/useProject";
import { Button } from "@/components/ui/button";
import LoadingState from "@/components/states/LoadingState";
import ErrorState from "@/components/states/ErrorState";
import EmptyState from "@/components/states/EmptyState";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import RichTextEditor from "@/components/rich-text/RichTextEditor";
import RichTextRenderer from "@/components/rich-text/RichTextRenderer";
import { legacyTextToRichText } from "@/components/rich-text/rich-text.utils";
import {
  createMentionCandidateStore,
  createTaskCommentMentionExtension,
  createTaskCommentMentionRenderer,
  setMentionCandidateStore,
  type MentionableUser,
} from "./task-comment-mention-extension";
import { formatUserInContext } from "@/lib/user-display";
import type { RichTextDocument } from "@/lib/api/rich-text.types";
import type { TaskComment } from "@/lib/api/task.api";
import TaskCommentAttachments from "./TaskCommentAttachments";
import CommentImageSelection, {
  getCommentImageValidationError,
  MAX_COMMENT_IMAGE_COUNT,
} from "./CommentImageSelection";
import type { SelectedCommentImage } from "./CommentImageSelection";

type FailedImageUpload = SelectedCommentImage & { error: string };

const getDocumentTextLength = (document: RichTextDocument | null) => {
  if (!document) return 0;
  const visit = (node: RichTextDocument["content"][number]): string => {
    switch (node.type) {
      case "paragraph":
      case "heading":
        return (node.content ?? []).map((inline) => {
          if (inline.type === "text") return inline.text;
          if (inline.type === "mention") return `@${inline.attrs.label ?? inline.attrs.id}`;
          return "\n";
        }).join("");
      case "image": return node.attrs.alt ?? "";
      case "bulletList":
      case "orderedList": return node.content.map((item) => item.content.map(visit).join("\n")).join("\n");
      case "blockquote": return node.content.map(visit).join("\n");
      case "table": return node.content.map((row) => row.content.map((cell) => cell.content.map(visit).join("\n")).join("\t")).join("\n");
    }
  };
  return Array.from(document.content.map(visit).join("\n")).length;
};

const formatTimestamp = (timestamp: string) =>
  new Date(timestamp).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });

const TaskCommentsSection = ({
  taskId,
  projectId,
}: {
  taskId: number;
  projectId: number;
}) => {
  const commentsQuery = useTaskComments(taskId);
  const createCommentMutation = useCreateTaskComment();
  const updateCommentMutation = useUpdateTaskComment();
  const deleteCommentMutation = useDeleteTaskComment();
  const uploadAttachmentsMutation = useUploadTaskCommentAttachments();
  const currentUserQuery = useCurrentUser();
  const currentUserId = currentUserQuery.data?.user.id;
  const membersQuery = useProjectMembers(projectId);
  const projectQuery = useProject(projectId);
  const submissionInProgress = useRef(false);
  const uploadInProgress = useRef(false);
  const nextImageId = useRef(0);
  const [candidateStore] = useState(createMentionCandidateStore);
  const [content, setContent] = useState<RichTextDocument | null>(null);
  const [editorVersion, setEditorVersion] = useState(0);
  const [editingComment, setEditingComment] = useState<TaskComment | null>(null);
  const [editContent, setEditContent] = useState<RichTextDocument | null>(null);
  const [commentToDelete, setCommentToDelete] = useState<TaskComment | null>(null);
  const [selectedImages, setSelectedImages] = useState<SelectedCommentImage[]>([]);
  const [editImages, setEditImages] = useState<SelectedCommentImage[]>([]);
  const [failedUploads, setFailedUploads] = useState<Record<number, FailedImageUpload[]>>({});
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [editSelectionError, setEditSelectionError] = useState<string | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    commentId: number;
    completed: number;
    total: number;
  } | null>(null);

  const candidates = useMemo(() => {
    const available: MentionableUser[] = [];
    const owner = projectQuery.data?.owner;
    if (owner?.name && owner.email) available.push(owner);

    for (const member of membersQuery.data ?? []) {
      if (!member.name || !member.email) continue;
      available.push({ id: member.userId, name: member.name, email: member.email });
    }

    const unique = new Map(available.map((user) => [user.id, user]));
    return [...unique.values()];
  }, [membersQuery.data, projectQuery.data?.owner]);
  useEffect(() => {
    setMentionCandidateStore(candidateStore, candidates);
  }, [candidateStore, candidates]);

  const mentionExtension = useMemo(
    () => createTaskCommentMentionExtension(candidateStore, currentUserId),
    [candidateStore, currentUserId],
  );
  const editorExtensions = useMemo(() => [mentionExtension], [mentionExtension]);
  const rendererExtensions = useMemo(
    () => [createTaskCommentMentionRenderer(currentUserId)],
    [currentUserId],
  );

  const addImageFiles = (
    files: File[],
    current: SelectedCommentImage[],
    occupiedSlots: number,
    setImages: (images: SelectedCommentImage[]) => void,
    setError: (message: string | null) => void,
  ) => {
    const accepted: SelectedCommentImage[] = [];
    const errors: string[] = [];
    let slots = Math.max(0, MAX_COMMENT_IMAGE_COUNT - occupiedSlots - current.length);

    for (const file of files) {
      const validationError = getCommentImageValidationError(file);
      if (validationError) {
        errors.push(`${file.name || "Selected file"}: ${validationError}`);
        continue;
      }
      if (slots <= 0) {
        errors.push(`A comment can have at most ${MAX_COMMENT_IMAGE_COUNT} images.`);
        continue;
      }
      accepted.push({ id: `comment-image-${++nextImageId.current}`, file });
      slots -= 1;
    }

    if (accepted.length) setImages([...current, ...accepted]);
    setError(errors.length ? [...new Set(errors)].join(" ") : null);
  };

  const uploadImages = async (commentId: number, images: SelectedCommentImage[]) => {
    if (!images.length) return [] as FailedImageUpload[];
    if (uploadInProgress.current) {
      return images.map((image) => ({ ...image, error: "Another image upload is still in progress." }));
    }

    uploadInProgress.current = true;
    setUploadProgress({ commentId, completed: 0, total: images.length });
    const failed: FailedImageUpload[] = [];
    try {
      for (const [index, image] of images.entries()) {
        try {
          await uploadAttachmentsMutation.mutateAsync({
            taskId,
            commentId,
            files: [image.file],
          });
        } catch (error) {
          failed.push({
            ...image,
            error: error instanceof Error ? error.message : "Image upload failed.",
          });
        }
        setUploadProgress({ commentId, completed: index + 1, total: images.length });
      }
    } finally {
      uploadInProgress.current = false;
      setUploadProgress(null);
    }
    return failed;
  };

  const addFailedUploads = (commentId: number, failed: FailedImageUpload[]) => {
    if (!failed.length) return;
    setFailedUploads((current) => ({
      ...current,
      [commentId]: [...(current[commentId] ?? []), ...failed],
    }));
  };

  const retryFailedUploads = async (commentId: number) => {
    const pending = failedUploads[commentId] ?? [];
    if (!pending.length || uploadInProgress.current) return;
    const failed = await uploadImages(commentId, pending);
    setFailedUploads((current) => {
      const next = { ...current };
      if (failed.length) next[commentId] = failed;
      else delete next[commentId];
      return next;
    });
  };

  const removeFailedUpload = (commentId: number, imageId: string) => {
    setFailedUploads((current) => {
      const remaining = (current[commentId] ?? []).filter((image) => image.id !== imageId);
      const next = { ...current };
      if (remaining.length) next[commentId] = remaining;
      else delete next[commentId];
      return next;
    });
  };

  const submitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!content || getDocumentTextLength(content) > 2_000 || submissionInProgress.current || uploadInProgress.current || createCommentMutation.isPending) return;

    submissionInProgress.current = true;
    setSubmittingComment(true);
    try {
      const created = await createCommentMutation.mutateAsync({
        taskId,
        content: { contentContent: content },
      });
      setContent(null);
      setEditorVersion((version) => version + 1);
      setSelectedImages([]);
      setSelectionError(null);
      const failures = await uploadImages(created.comment.id, selectedImages);
      addFailedUploads(created.comment.id, failures);
    } catch {
      // The mutation error is displayed below the form.
    } finally {
      submissionInProgress.current = false;
      setSubmittingComment(false);
    }
  };

  const beginEdit = (comment: TaskComment) => {
    setEditingComment(comment);
    setEditContent(comment.contentContent ?? legacyTextToRichText(comment.content));
    setEditImages([]);
    setEditSelectionError(null);
    updateCommentMutation.reset();
  };

  const saveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingComment || !editContent || updateCommentMutation.isPending || uploadInProgress.current) return;
    try {
      await updateCommentMutation.mutateAsync({
        taskId,
        commentId: editingComment.id,
        content: { contentContent: editContent },
      });
      const commentId = editingComment.id;
      const imagesToUpload = editImages;
      setEditingComment(null);
      setEditContent(null);
      setEditImages([]);
      setEditSelectionError(null);
      const failures = await uploadImages(commentId, imagesToUpload);
      addFailedUploads(commentId, failures);
    } catch {
      // The mutation error is displayed within this comment.
    }
  };

  const deleteComment = async () => {
    if (!commentToDelete || deleteCommentMutation.isPending || uploadProgress?.commentId === commentToDelete.id) return;
    try {
      await deleteCommentMutation.mutateAsync({ taskId, commentId: commentToDelete.id });
      setCommentToDelete(null);
      if (editingComment?.id === commentToDelete.id) {
        setEditingComment(null);
        setEditContent(null);
        setEditImages([]);
      }
      setFailedUploads((current) => {
        const next = { ...current };
        delete next[commentToDelete.id];
        return next;
      });
    } catch {
      // The mutation error is displayed below the list.
    }
  };

  const isProjectOwner = projectQuery.data?.ownerId === currentUserId;

  return (
    <section className="min-w-0 rounded-xl border bg-card p-6">
      <div>
        <h2 className="text-lg font-semibold">Comments</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Share updates and context with people on this project. Type @ to mention an active project member.
        </p>
      </div>

      <form onSubmit={submitComment} className="mt-5 space-y-3">
        <div id={`task-comment-${taskId}`}>
          <RichTextEditor
            key={`new-comment-${editorVersion}`}
            initialContent={null}
            onChange={setContent}
            disabled={createCommentMutation.isPending || submittingComment}
            label="Add a task comment"
            placeholder="Write a comment..."
            showImageNote={false}
            clearLabel="Clear comment"
            extraExtensions={editorExtensions}
            onImageFiles={(files) => addImageFiles(files, selectedImages, 0, setSelectedImages, setSelectionError)}
            imageActionDisabled={selectedImages.length >= MAX_COMMENT_IMAGE_COUNT}
          />
        </div>
        <CommentImageSelection
          images={selectedImages}
          onRemove={(id) => setSelectedImages((images) => images.filter((image) => image.id !== id))}
          disabled={submittingComment}
        />
        {selectionError && <p className="text-sm text-destructive" role="alert">{selectionError}</p>}
        <p className="text-xs text-muted-foreground">JPEG, PNG, or WebP | up to 5 images | 5 MiB per image. Images are uploaded after the comment is saved.</p>
        {(membersQuery.isError || projectQuery.isError) && (
          <p className="text-xs text-muted-foreground" role="status">
            Member suggestions are unavailable right now. You can still post a comment.
          </p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {getDocumentTextLength(content)}/2000 characters
          </p>
          <Button type="submit" disabled={!content || getDocumentTextLength(content) > 2_000 || createCommentMutation.isPending || submittingComment || uploadProgress !== null}>
            {createCommentMutation.isPending ? "Posting..." : uploadProgress ? "Uploading images..." : submittingComment ? "Saving comment..." : "Add comment"}
          </Button>
        </div>
        {createCommentMutation.isError && (
          <p className="text-sm text-destructive" role="alert">
            {createCommentMutation.error.message || "Unable to add comment."}
          </p>
        )}
      </form>

      <div className="mt-6 border-t pt-5">
        {commentsQuery.isPending ? (
          <LoadingState message="Loading comments..." />
        ) : commentsQuery.isError ? (
          <ErrorState
            title="Failed to load comments"
            description={commentsQuery.error.message}
            onRetry={() => void commentsQuery.refetch()}
          />
        ) : commentsQuery.data.comments.length === 0 ? (
          <EmptyState iconType="inbox" title="No comments yet" description="Start the conversation." />
        ) : (
          <ul className="space-y-4">
            {commentsQuery.data.comments.map((comment) => {
              const authorLabel = formatUserInContext(comment.authorId, comment.author, currentUserId);
              const canEdit = comment.authorId !== null && comment.authorId === currentUserId;
              const canDelete = canEdit || isProjectOwner;
              const commentContent = comment.contentContent ?? legacyTextToRichText(comment.content);
              const isEditing = editingComment?.id === comment.id;

              return (
                <li key={comment.id} className="min-w-0 rounded-lg bg-muted p-4">
                  <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                          {authorLabel.trim().charAt(0).toLocaleUpperCase() || "?"}
                        </span>
                        <p className="break-words text-sm font-medium text-foreground [overflow-wrap:anywhere]">
                          {authorLabel}
                        </p>
                      </div>
                      {comment.author?.email && comment.author.name !== authorLabel && (
                        <p className="break-all text-xs text-muted-foreground">{comment.author.email}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <time dateTime={comment.createdAt} className="text-xs text-muted-foreground">
                        {formatTimestamp(comment.createdAt)}
                      </time>
                      {canEdit && !isEditing && (
                        <Button type="button" variant="ghost" size="icon" aria-label="Edit comment" disabled={uploadProgress !== null} onClick={() => beginEdit(comment)}>
                          <Pencil className="size-4" aria-hidden="true" />
                        </Button>
                      )}
                      {canDelete && (
                        <Button type="button" variant="ghost" size="icon" aria-label="Delete comment" disabled={uploadProgress?.commentId === comment.id} onClick={() => setCommentToDelete(comment)}>
                          <Trash2 className="size-4 text-destructive" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </div>

                  {isEditing ? (
                    <form onSubmit={saveEdit} className="mt-3 space-y-3">
                      <RichTextEditor
                        key={`edit-comment-${comment.id}`}
                        initialContent={editContent}
                        onChange={setEditContent}
                        disabled={updateCommentMutation.isPending}
                        label="Edit task comment"
                        placeholder="Write a comment..."
                        showImageNote={false}
                        extraExtensions={editorExtensions}
                        onImageFiles={(files) => addImageFiles(
                          files,
                          editImages,
                          comment.attachments.length + (failedUploads[comment.id]?.length ?? 0),
                          setEditImages,
                          setEditSelectionError,
                        )}
                        imageActionDisabled={comment.attachments.length + (failedUploads[comment.id]?.length ?? 0) + editImages.length >= MAX_COMMENT_IMAGE_COUNT}
                      />
                      <CommentImageSelection
                        images={editImages}
                        onRemove={(id) => setEditImages((images) => images.filter((image) => image.id !== id))}
                        disabled={updateCommentMutation.isPending || uploadProgress !== null}
                      />
                      {editSelectionError && <p className="text-sm text-destructive" role="alert">{editSelectionError}</p>}
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button type="button" size="sm" variant="outline" disabled={updateCommentMutation.isPending || uploadProgress !== null} onClick={() => { setEditingComment(null); setEditImages([]); setEditSelectionError(null); }}>
                          <X className="mr-1 size-4" aria-hidden="true" /> Cancel
                        </Button>
                        <Button type="submit" size="sm" disabled={!editContent || updateCommentMutation.isPending || uploadProgress !== null}>
                          <Check className="mr-1 size-4" aria-hidden="true" />
                          {updateCommentMutation.isPending ? "Saving..." : editImages.length ? "Save and upload images" : "Save comment"}
                        </Button>
                      </div>
                      {updateCommentMutation.isError && editingComment?.id === comment.id && (
                        <p className="text-sm text-destructive" role="alert">{updateCommentMutation.error.message}</p>
                      )}
                    </form>
                  ) : commentContent ? (
                    <div className="mt-2 min-w-0 text-sm text-foreground">
                      <RichTextRenderer
                        content={commentContent}
                        label={`Comment by ${authorLabel}`}
                        extraExtensions={rendererExtensions}
                      />
                    </div>
                  ) : null}

                  <TaskCommentAttachments
                    taskId={taskId}
                    commentId={comment.id}
                    attachments={comment.attachments ?? []}
                    canDelete={canDelete}
                    disabled={uploadProgress?.commentId === comment.id}
                  />
                  {uploadProgress?.commentId === comment.id && (
                    <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground" role="status">
                      <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                      Uploading image {Math.min(uploadProgress.completed + 1, uploadProgress.total)} of {uploadProgress.total}...
                    </p>
                  )}
                  {(failedUploads[comment.id]?.length ?? 0) > 0 && (
                    <div className="mt-3 space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                      <p className="text-sm text-destructive" role="alert">
                        The comment is saved, but {failedUploads[comment.id].length} image{failedUploads[comment.id].length === 1 ? "" : "s"} failed to upload. Retry only the remaining images or remove them.
                      </p>
                      <CommentImageSelection
                        images={failedUploads[comment.id]}
                        onRemove={(id) => removeFailedUpload(comment.id, id)}
                        disabled={uploadProgress?.commentId === comment.id}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={uploadProgress !== null}
                        onClick={() => void retryFailedUploads(comment.id)}
                      >
                        <RotateCcw className="mr-2 size-4" aria-hidden="true" />
                        {uploadProgress?.commentId === comment.id ? "Retrying uploads..." : "Retry failed uploads"}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {deleteCommentMutation.isError && (
          <p className="mt-3 text-sm text-destructive" role="alert">{deleteCommentMutation.error.message}</p>
        )}
      </div>

      <AlertDialog
        open={commentToDelete !== null}
        onOpenChange={(open) => { if (!open && !deleteCommentMutation.isPending) setCommentToDelete(null); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this comment?</AlertDialogTitle>
            <AlertDialogDescription>This comment will be removed from the task conversation.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteCommentMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteCommentMutation.isPending || uploadProgress?.commentId === commentToDelete?.id}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(event) => { event.preventDefault(); void deleteComment(); }}
            >
              {uploadProgress?.commentId === commentToDelete?.id ? "Uploading images..." : deleteCommentMutation.isPending ? "Deleting..." : "Delete comment"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};

export default TaskCommentsSection;
