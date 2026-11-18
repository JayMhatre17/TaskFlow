"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, LoaderCircle, RotateCcw, Trash2 } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDeleteTaskCommentAttachment } from "@/hooks/mutation/useDeleteTaskCommentAttachment";
import { useTaskCommentAttachmentImage } from "@/hooks/queries/useTaskCommentAttachmentImage";
import type { TaskCommentAttachment } from "@/lib/api/task.api";

const AuthenticatedBlobImage = ({
  blob,
  alt,
  className,
}: {
  blob: Blob;
  alt: string;
  className: string;
}) => {
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;
    const url = URL.createObjectURL(blob);
    image.src = url;
    return () => {
      image.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  return <img ref={imageRef} alt={alt} className={className} />;
};

const AttachmentThumbnail = ({
  taskId,
  commentId,
  attachment,
  canDelete,
  onView,
  onDelete,
}: {
  taskId: number;
  commentId: number;
  attachment: TaskCommentAttachment;
  canDelete: boolean;
  onView: (attachment: TaskCommentAttachment) => void;
  onDelete: (attachment: TaskCommentAttachment) => void;
}) => {
  const imageQuery = useTaskCommentAttachmentImage(
    taskId,
    commentId,
    attachment.id,
  );

  return (
    <div className="group relative min-w-0 max-w-44 overflow-hidden rounded-lg border bg-background">
      <div className="relative aspect-square bg-muted/40">
      {imageQuery.isPending ? (
        <div className="flex h-full items-center justify-center text-muted-foreground" role="status" aria-label="Loading attachment image">
          <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
        </div>
      ) : imageQuery.isError || !imageQuery.data ? (
        <button
          type="button"
          className="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-center text-xs text-destructive hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => void imageQuery.refetch()}
          aria-label={`Retry loading ${attachment.originalFilename}`}
        >
          <AlertTriangle className="size-5" aria-hidden="true" />
          <span>Image failed to load. Retry</span>
        </button>
      ) : (
        <button
          type="button"
          className="block h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={() => onView(attachment)}
          aria-label={`View image ${attachment.originalFilename}`}
        >
          <AuthenticatedBlobImage
            blob={imageQuery.data}
            alt={attachment.originalFilename}
            className="h-full w-full object-contain"
          />
        </button>
      )}
      {canDelete && (
        <Button
          type="button"
          variant="destructive"
          size="icon-sm"
          className="absolute right-1.5 top-1.5 opacity-100 shadow-sm sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          aria-label={`Delete attachment ${attachment.originalFilename}`}
          title="Delete image attachment"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onDelete(attachment);
          }}
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
        </Button>
      )}
      </div>
      <p className="truncate border-t px-2 py-1 text-[11px] text-muted-foreground" title={attachment.originalFilename}>
        {attachment.originalFilename}
      </p>
    </div>
  );
};

const AttachmentViewer = ({
  taskId,
  commentId,
  attachment,
}: {
  taskId: number;
  commentId: number;
  attachment: TaskCommentAttachment;
}) => {
  const imageQuery = useTaskCommentAttachmentImage(
    taskId,
    commentId,
    attachment.id,
  );

  if (imageQuery.isPending) {
    return <div className="flex min-h-64 items-center justify-center" role="status"><LoaderCircle className="size-6 animate-spin" aria-label="Loading full image" /></div>;
  }
  if (imageQuery.isError || !imageQuery.data) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        <p role="alert">Unable to load this image.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void imageQuery.refetch()}>
          <RotateCcw className="mr-2 size-4" aria-hidden="true" /> Retry
        </Button>
      </div>
    );
  }
  return (
    <AuthenticatedBlobImage
      blob={imageQuery.data}
      alt={attachment.originalFilename}
      className="mx-auto max-h-[75vh] max-w-full object-contain"
    />
  );
};

const TaskCommentAttachments = ({
  taskId,
  commentId,
  attachments,
  canDelete,
  disabled = false,
}: {
  taskId: number;
  commentId: number;
  attachments: TaskCommentAttachment[];
  canDelete: boolean;
  disabled?: boolean;
}) => {
  const deleteMutation = useDeleteTaskCommentAttachment();
  const [selectedForDeletion, setSelectedForDeletion] = useState<TaskCommentAttachment | null>(null);
  const [viewing, setViewing] = useState<TaskCommentAttachment | null>(null);

  const confirmDelete = async () => {
    if (!selectedForDeletion || deleteMutation.isPending) return;
    try {
      await deleteMutation.mutateAsync({
        taskId,
        commentId,
        attachmentId: selectedForDeletion.id,
      });
      setSelectedForDeletion(null);
    } catch {
      // The attachment remains in the list; the failure is shown below.
    }
  };

  if (!attachments.length && !deleteMutation.isError) return null;

  return (
    <>
      {attachments.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" aria-label="Comment image attachments">
          {attachments.map((attachment) => (
            <AttachmentThumbnail
              key={attachment.id}
              taskId={taskId}
              commentId={commentId}
              attachment={attachment}
              canDelete={canDelete && !disabled}
              onView={setViewing}
              onDelete={setSelectedForDeletion}
            />
          ))}
        </div>
      )}
      {deleteMutation.isError && (
        <p className="mt-2 text-sm text-destructive" role="alert">
          {deleteMutation.error.message || "Unable to delete the image attachment."}
        </p>
      )}

      <Dialog open={viewing !== null} onOpenChange={(open) => { if (!open) setViewing(null); }}>
        <DialogContent className="max-w-5xl" showCloseButton>
          <DialogTitle className="sr-only">{viewing?.originalFilename ?? "Image attachment"}</DialogTitle>
          <DialogDescription className="sr-only">Full-size task comment image</DialogDescription>
          {viewing && (
            <AttachmentViewer
              taskId={taskId}
              commentId={commentId}
              attachment={viewing}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={selectedForDeletion !== null}
        onOpenChange={(open) => { if (!open && !deleteMutation.isPending) setSelectedForDeletion(null); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this image?</AlertDialogTitle>
            <AlertDialogDescription>
              This image attachment will be removed from the comment. The comment itself will remain.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(event) => { event.preventDefault(); void confirmDelete(); }}
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete image"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default TaskCommentAttachments;
