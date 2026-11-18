"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

export type SelectedCommentImage = {
  id: string;
  file: File;
  error?: string;
};

export const MAX_COMMENT_IMAGE_COUNT = 5;
export const MAX_COMMENT_IMAGE_SIZE = 5 * 1024 * 1024;
export const COMMENT_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const getCommentImageValidationError = (file: File) => {
  if (!COMMENT_IMAGE_MIME_TYPES.includes(file.type as (typeof COMMENT_IMAGE_MIME_TYPES)[number])) {
    return "Choose a JPEG, PNG, or WebP image.";
  }
  if (file.size === 0) return "This image file is empty.";
  if (file.size > MAX_COMMENT_IMAGE_SIZE) return "Images must be 5 MiB or smaller.";
  return null;
};

export const formatImageFileSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const SelectedImageCard = ({
  selection,
  disabled,
  onRemove,
}: {
  selection: SelectedCommentImage;
  disabled: boolean;
  onRemove: (id: string) => void;
}) => {
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;
    const url = URL.createObjectURL(selection.file);
    image.src = url;
    return () => {
      image.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [selection.file]);

  return (
    <li className="min-w-0 overflow-hidden rounded-lg border bg-background">
      <div className="relative flex aspect-video items-center justify-center bg-muted/50">
        <img ref={imageRef} alt="" className="h-full w-full object-contain" />
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          className="absolute right-1.5 top-1.5 shadow-sm"
          aria-label={`Remove ${selection.file.name}`}
          disabled={disabled}
          onClick={() => onRemove(selection.id)}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <div className="space-y-1 p-2">
        <p className="truncate text-xs font-medium" title={selection.file.name}>
          {selection.file.name}
        </p>
        <p className="text-[11px] text-muted-foreground">
          {formatImageFileSize(selection.file.size)}
        </p>
        {selection.error && (
          <p className="text-xs text-destructive" role="alert">{selection.error}</p>
        )}
      </div>
    </li>
  );
};

const CommentImageSelection = ({
  images,
  onRemove,
  disabled = false,
}: {
  images: SelectedCommentImage[];
  onRemove: (id: string) => void;
  disabled?: boolean;
}) => {
  if (images.length === 0) return null;

  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" aria-label="Selected comment images">
      {images.map((selection) => (
        <SelectedImageCard
          key={selection.id}
          selection={selection}
          disabled={disabled}
          onRemove={onRemove}
        />
      ))}
    </ul>
  );
};

export default CommentImageSelection;
