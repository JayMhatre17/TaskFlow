"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Extensions } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Eraser,
  ImagePlus,
  Italic,
  LoaderCircle,
  Link2,
  List,
  ListOrdered,
  Minus,
  Plus,
  Quote,
  Redo2,
  Strikethrough,
  Table2,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
} from "lucide-react";
import type { RichTextDocument } from "@/lib/api/rich-text.types";
import type { DescriptionImageUpload } from "@/lib/api/description-image.api";
import { ApiError } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import {
  fromEditorJson,
  isSafeRichTextLinkUrl,
  toEditorJson,
} from "./rich-text.utils";
import { richTextExtensions } from "./rich-text-extensions";
import { richTextEditorContentClassName } from "./rich-text.styles";

type RichTextEditorProps = {
  initialContent: RichTextDocument | null;
  onChange: (content: RichTextDocument | null) => void;
  disabled?: boolean;
  label?: string;
  extraExtensions?: Extensions;
  placeholder?: string;
  showImageNote?: boolean;
  clearLabel?: string;
  onImageFiles?: (files: File[]) => void;
  onImageUpload?: (file: File) => Promise<DescriptionImageUpload>;
  onImageUploadStateChange?: (uploading: boolean) => void;
  imageUnavailableMessage?: string;
  imageActionDisabled?: boolean;
};

const noExtraExtensions: Extensions = [];
const MAX_DESCRIPTION_IMAGES = 10;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const supportedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

const countInternalDescriptionImages = (value: unknown): number => {
  const ids = new Set<number>();
  const visit = (node: unknown) => {
    if (typeof node !== "object" || node === null || Array.isArray(node)) return;
    const candidate = node as { type?: unknown; attrs?: { src?: unknown }; content?: unknown };
    if (candidate.type === "image" && typeof candidate.attrs?.src === "string") {
      const match = /^\/api\/description-images\/([1-9]\d*)$/.exec(candidate.attrs.src);
      if (match) {
        const id = Number(match[1]);
        if (Number.isSafeInteger(id)) ids.add(id);
      }
    }
    if (Array.isArray(candidate.content)) candidate.content.forEach(visit);
  };
  visit(value);
  return ids.size;
};

const hasUnsupportedTablePaste = (html: string) => {
  if (!html.toLowerCase().includes("<table")) return false;
  const parsed = new DOMParser().parseFromString(html, "text/html");
  return Array.from(parsed.querySelectorAll("td, th")).some((cell) => {
    const colspan = Number(cell.getAttribute("colspan") ?? 1);
    const rowspan = Number(cell.getAttribute("rowspan") ?? 1);
    return (
      colspan !== 1 ||
      rowspan !== 1 ||
      cell.hasAttribute("width") ||
      (cell.getAttribute("style") ?? "").toLowerCase().includes("width:")
    );
  });
};

const RichTextEditor = ({
  initialContent,
  onChange,
  disabled = false,
  label = "Description editor",
  extraExtensions = noExtraExtensions,
  placeholder = "Write a description...",
  showImageNote = true,
  clearLabel = "Clear description",
  onImageFiles,
  onImageUpload,
  onImageUploadStateChange,
  imageUnavailableMessage,
  imageActionDisabled = false,
}: RichTextEditorProps) => {
  const [revision, setRevision] = useState(0);
  const [linkPanelOpen, setLinkPanelOpen] = useState(false);
  const [linkHref, setLinkHref] = useState("");
  const selectionRef = useRef({ from: 1, to: 1 });
  const imageInputRef = useRef<HTMLInputElement>(null);
  const onImageFilesRef = useRef(onImageFiles);
  const onImageUploadRef = useRef(onImageUpload);
  const imageUploadStateChangeRef = useRef(onImageUploadStateChange);
  const imageFilesHandlerRef = useRef<(files: File[]) => void>(() => undefined);
  const imageUploadInProgressRef = useRef(false);
  const [isImageDragActive, setIsImageDragActive] = useState(false);
  const [isImageUploading, setIsImageUploading] = useState(false);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);
  useEffect(() => {
    onImageFilesRef.current = onImageFiles;
    onImageUploadRef.current = onImageUpload;
    imageUploadStateChangeRef.current = onImageUploadStateChange;
  }, [onImageFiles, onImageUpload, onImageUploadStateChange]);
  const editorContent = useMemo(() => toEditorJson(initialContent), [initialContent]);
  const extensions = useMemo(
    () => [...richTextExtensions, ...extraExtensions],
    [extraExtensions],
  );
  const editor = useEditor({
    extensions,
    content: editorContent,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: richTextEditorContentClassName,
        role: "textbox",
        "aria-label": label,
        "aria-multiline": "true",
        "data-rich-text-editor": "true",
      },
      handlePaste: (view, event) => {
        const html = event.clipboardData?.getData("text/html") ?? "";
        const imageFiles = Array.from(event.clipboardData?.items ?? [])
          .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
          .map((item) => item.getAsFile())
          .filter((file): file is File => file !== null);
        if (imageFiles.length && (onImageFilesRef.current || onImageUploadRef.current)) {
          const plainText = event.clipboardData?.getData("text/plain") ?? "";
          if (plainText) {
            view.dispatch(view.state.tr.insertText(plainText));
          }
          imageFilesHandlerRef.current(imageFiles);
          return true;
        }
        const hasImageFile = imageFiles.length > 0;
        return hasImageFile || /<img\b/i.test(html) || hasUnsupportedTablePaste(html);
      },
      handleDrop: (_view, event) => {
        const html = event.dataTransfer?.getData("text/html") ?? "";
        const imageFiles = Array.from(event.dataTransfer?.files ?? []).filter(
          (file) =>
            file.type.startsWith("image/") ||
            /\.(?:jpe?g|png|webp)$/i.test(file.name),
        );
        if (imageFiles.length && (onImageFilesRef.current || onImageUploadRef.current)) {
          event.preventDefault();
          imageFilesHandlerRef.current(imageFiles);
          setIsImageDragActive(false);
          return true;
        }
        const hasImageFile = imageFiles.length > 0;
        const blocked = hasImageFile || /<img\b/i.test(html) || hasUnsupportedTablePaste(html);
        if (blocked) event.preventDefault();
        setIsImageDragActive(false);
        return blocked;
      },
    },
    onUpdate: ({ editor: updatedEditor }) => {
      onChange(fromEditorJson(updatedEditor.getJSON()));
      setRevision((current) => current + 1);
    },
    onCreate: ({ editor: createdEditor }) => {
      selectionRef.current = {
        from: createdEditor.state.selection.from,
        to: createdEditor.state.selection.to,
      };
    },
    onSelectionUpdate: ({ editor: updatedEditor }) => {
      selectionRef.current = {
        from: updatedEditor.state.selection.from,
        to: updatedEditor.state.selection.to,
      };
      setRevision((current) => current + 1);
    },
    onTransaction: () => setRevision((current) => current + 1),
  });

  useEffect(() => {
    editor?.setEditable(!disabled && !isImageUploading);
  }, [disabled, editor, isImageUploading]);

  const toggle = (command: () => void) => (event: React.MouseEvent) => {
    event.preventDefault();
    if (!disabled) command();
  };

  const rememberSelection = () => {
    if (!editor) return;
    selectionRef.current = {
      from: editor.state.selection.from,
      to: editor.state.selection.to,
    };
  };

  const getSavedSelection = useCallback(() => {
    if (!editor) return { from: 1, to: 1 };
    const lastValidPosition = Math.max(1, editor.state.doc.content.size - 1);
    const from = Math.min(Math.max(selectionRef.current.from, 1), lastValidPosition);
    const to = Math.min(
      Math.max(selectionRef.current.to, from),
      lastValidPosition,
    );
    return { from, to };
  }, [editor]);

  const uploadAndInsertImages = useCallback(async (files: File[]) => {
    if (!editor || !onImageUpload || disabled || imageUploadInProgressRef.current) return;
    setImageUploadError(null);

    const remaining = MAX_DESCRIPTION_IMAGES - countInternalDescriptionImages(editor.getJSON());
    if (remaining <= 0 || files.length > remaining) {
      setImageUploadError(
        remaining <= 0
          ? `A description can contain at most ${MAX_DESCRIPTION_IMAGES} uploaded images.`
          : `You can add ${remaining} more uploaded image${remaining === 1 ? "" : "s"} to this description.`,
      );
      return;
    }

    const invalidFile = files.find(
      (file) => !supportedImageTypes.has(file.type) || file.size > MAX_IMAGE_BYTES || file.size === 0,
    );
    if (invalidFile) {
      setImageUploadError(
        !supportedImageTypes.has(invalidFile.type)
          ? "Choose JPEG, PNG, or WebP images."
          : "Each image must be larger than 0 bytes and no more than 5 MiB.",
      );
      return;
    }

    imageUploadInProgressRef.current = true;
    const insertionSelection = getSavedSelection();
    setIsImageUploading(true);
    imageUploadStateChangeRef.current?.(true);

    let uploadError: string | null = null;
    try {
      const results = await Promise.allSettled(
        files.map((file) => Promise.resolve().then(() => onImageUpload(file))),
      );
      const uploadedImages: DescriptionImageUpload[] = [];
      const failedUploads: string[] = [];

      results.forEach((result, index) => {
        if (result.status === "fulfilled") {
          uploadedImages.push(result.value);
          return;
        }

        const reason = result.reason instanceof ApiError
          ? result.reason.message
          : "Upload failed. Try again.";
        failedUploads.push(`${files[index]?.name ?? "Selected image"}: ${reason}`);
      });

      if (uploadedImages.length > 0) {
        const lastPosition = Math.max(1, editor.state.doc.content.size - 1);
        const from = Math.min(insertionSelection.from, lastPosition);
        const to = Math.min(Math.max(insertionSelection.to, from), lastPosition);
        const imageNodes = uploadedImages.map((image) => ({
          type: "image",
          attrs: { src: image.url, alt: "Uploaded image", title: null },
        }));

        try {
          const inserted = editor.commands.insertContentAt(
            { from, to },
            imageNodes,
            { updateSelection: true },
          );
          if (inserted) {
            editor.commands.focus();
          } else {
            uploadError = "Images uploaded successfully, but could not be inserted into the description.";
          }
        } catch {
          uploadError = "Images uploaded successfully, but could not be inserted into the description.";
        }
      }

      const errors = [
        ...(uploadError ? [uploadError] : []),
        ...(failedUploads.length > 0 ? [`Some images could not be uploaded: ${failedUploads.join("; ")}`] : []),
      ];
      if (errors.length > 0) setImageUploadError(errors.join(" "));
    } finally {
      imageUploadInProgressRef.current = false;
      setIsImageUploading(false);
      imageUploadStateChangeRef.current?.(false);
    }
  }, [disabled, editor, getSavedSelection, onImageUpload]);

  useEffect(() => {
    imageFilesHandlerRef.current = (files) => {
      if (onImageUploadRef.current) {
        void uploadAndInsertImages(files);
      } else {
        onImageFilesRef.current?.(files);
      }
    };
  }, [uploadAndInsertImages]);

  const applyBlockStyle = (value: string) => {
    if (!editor || disabled) return;
    const selection = getSavedSelection();
    const chain = editor.chain().focus().setTextSelection(selection);

    if (value === "paragraph") {
      chain.setParagraph().run();
      return;
    }

    if (value === "1" || value === "2" || value === "3") {
      chain.setHeading({ level: Number(value) as 1 | 2 | 3 }).run();
    }
  };

  const blockStyle = (() => {
    if (!editor) return "paragraph";
    const selection = editor.state.selection;
    const styles = new Set<string>();

    if (selection.empty) {
      const parent = selection.$from.parent;
      if (parent.type.name === "heading") {
        styles.add(String(parent.attrs.level));
      } else if (parent.type.name === "paragraph") {
        styles.add("paragraph");
      }
    } else {
      editor.state.doc.nodesBetween(selection.from, selection.to, (node) => {
        if (node.type.name === "heading") {
          styles.add(String(node.attrs.level));
        } else if (node.type.name === "paragraph") {
          styles.add("paragraph");
        }
      });
    }

    if (styles.size === 1) return [...styles][0];
    return styles.size > 1 ? "mixed" : "paragraph";
  })();

  const openLinkPanel = () => {
    if (!editor || disabled) return;
    setLinkHref(String(editor.getAttributes("link").href ?? ""));
    setLinkPanelOpen((open) => !open);
  };

  const applyLink = () => {
    if (!editor || !isSafeRichTextLinkUrl(linkHref)) return;
    editor
      .chain()
      .focus()
      .setTextSelection(getSavedSelection())
      .setLink({
        href: linkHref,
        target: "_blank",
        rel: "noopener noreferrer",
      })
      .run();
    setLinkPanelOpen(false);
  };

  const removeLink = () => {
    editor
      ?.chain()
      .focus()
      .setTextSelection(getSavedSelection())
      .unsetLink()
      .run();
    setLinkPanelOpen(false);
  };

  const toolbarButton = (
    labelText: string,
    icon: React.ReactNode,
    active: boolean,
    action: (event: React.MouseEvent) => void,
    isDisabled = disabled,
  ) => (
    <Button
      key={labelText}
      type="button"
      size="icon-sm"
      variant={active ? "secondary" : "ghost"}
      className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
      aria-label={labelText}
      aria-pressed={active}
      title={labelText}
      disabled={isDisabled}
      onMouseDown={(event) => {
        rememberSelection();
        event.preventDefault();
      }}
      onClick={action}
    >
      {icon}
    </Button>
  );

  const divider = <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-border" />;

  const group = (name: string, children: React.ReactNode) => (
    <div className="flex min-w-0 items-center gap-0.5 rounded-lg bg-background/70 p-0.5" role="group" aria-label={name}>
      {children}
    </div>
  );

  // Selection and command state are reflected in the compact toolbar.
  void revision;

  return (
    <div className="min-w-0 space-y-2">
      <div
        className="flex min-w-0 flex-wrap items-center gap-1.5 rounded-xl border border-border/80 bg-muted/40 p-1.5 shadow-sm"
        role="toolbar"
        aria-label="Rich text formatting"
      >
        {group("Block style", <>
          <label className="sr-only" htmlFor={`${label.replaceAll(" ", "-")}-heading`}>Block style</label>
          <select
            id={`${label.replaceAll(" ", "-")}-heading`}
            className="h-8 w-36 max-w-full rounded-md border border-transparent bg-transparent px-2 text-sm font-medium text-foreground outline-none transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Block style"
            disabled={!editor || disabled}
            value={blockStyle}
            onMouseDownCapture={rememberSelection}
            onKeyDownCapture={rememberSelection}
            onChange={(event) => applyBlockStyle(event.target.value)}
          >
            <option value="paragraph">Paragraph</option>
            <option value="1">Heading 1</option>
            <option value="2">Heading 2</option>
            <option value="3">Heading 3</option>
            <option value="mixed" disabled>Mixed blocks</option>
          </select>
        </>)}
        {divider}
        {group("Text formatting", <>
          {toolbarButton("Bold", <Bold className="size-4" />, Boolean(editor?.isActive("bold")), toggle(() => editor?.chain().focus().toggleBold().run()))}
          {toolbarButton("Italic", <Italic className="size-4" />, Boolean(editor?.isActive("italic")), toggle(() => editor?.chain().focus().toggleItalic().run()))}
          {toolbarButton("Underline", <UnderlineIcon className="size-4" />, Boolean(editor?.isActive("underline")), toggle(() => editor?.chain().focus().toggleUnderline().run()))}
          {toolbarButton("Strikethrough", <Strikethrough className="size-4" />, Boolean(editor?.isActive("strike")), toggle(() => editor?.chain().focus().toggleStrike().run()))}
          {toolbarButton("Link", <Link2 className="size-4" />, Boolean(editor?.isActive("link")), toggle(openLinkPanel))}
        </>)}
        {divider}
        {group("Lists and quote", <>
          {toolbarButton("Bulleted list", <List className="size-4" />, Boolean(editor?.isActive("bulletList")), toggle(() => editor?.chain().focus().toggleBulletList().run()))}
          {toolbarButton("Numbered list", <ListOrdered className="size-4" />, Boolean(editor?.isActive("orderedList")), toggle(() => editor?.chain().focus().toggleOrderedList().run()))}
          {toolbarButton("Blockquote", <Quote className="size-4" />, Boolean(editor?.isActive("blockquote")), toggle(() => editor?.chain().focus().toggleBlockquote().run()))}
        </>)}
        {divider}
        {group("Text alignment", <>
          {toolbarButton("Align left", <AlignLeft className="size-4" />, editor?.isActive({ textAlign: "left" }) ?? false, toggle(() => editor?.chain().focus().setTextAlign("left").run()))}
          {toolbarButton("Align center", <AlignCenter className="size-4" />, editor?.isActive({ textAlign: "center" }) ?? false, toggle(() => editor?.chain().focus().setTextAlign("center").run()))}
          {toolbarButton("Align right", <AlignRight className="size-4" />, editor?.isActive({ textAlign: "right" }) ?? false, toggle(() => editor?.chain().focus().setTextAlign("right").run()))}
          {toolbarButton("Justify", <AlignJustify className="size-4" />, editor?.isActive({ textAlign: "justify" }) ?? false, toggle(() => editor?.chain().focus().setTextAlign("justify").run()))}
        </>)}
        {divider}
        {group("Insert and table controls", <>
          {toolbarButton("Insert table", <Table2 className="size-4" />, false, toggle(() => editor?.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run()))}
          {onImageFiles || onImageUpload ? (
            <>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                multiple
                className="sr-only"
                aria-label={onImageUpload ? "Choose description images" : "Choose comment images"}
                disabled={disabled || imageActionDisabled || isImageUploading}
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  if (files.length) imageFilesHandlerRef.current(files);
                  event.currentTarget.value = "";
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 gap-1.5 px-2 text-xs text-muted-foreground"
                disabled={!editor || disabled || imageActionDisabled || isImageUploading}
                title={onImageUpload ? "Upload JPEG, PNG, or WebP images (up to 5 MiB each)" : "Attach JPEG, PNG, or WebP images (up to 5 MiB each)"}
                aria-label={onImageUpload ? "Upload description images" : "Attach images"}
                onMouseDown={(event) => {
                  rememberSelection();
                  event.preventDefault();
                }}
                onClick={() => imageInputRef.current?.click()}
              >
                {isImageUploading ? (
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ImagePlus className="size-4" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {isImageUploading ? "Uploading..." : onImageUpload ? "Upload images" : "Attach images"}
                </span>
              </Button>
            </>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 gap-1.5 px-2 text-xs text-muted-foreground"
              disabled
              title={imageUnavailableMessage ?? "Image uploads are not available in this editor"}
              aria-label={imageUnavailableMessage ? "Save first to upload images" : "Image upload unavailable"}
            >
              <ImagePlus className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">{imageUnavailableMessage ? "Save to upload" : "Image unavailable"}</span>
            </Button>
          )}
          {editor?.isActive("image") && toolbarButton(
            "Remove image",
            <Trash2 className="size-4" />,
            false,
            toggle(() => editor.chain().focus().deleteSelection().run()),
          )}
          {editor?.isActive("table") && <>
            {toolbarButton("Add row", <Plus className="size-4" />, false, toggle(() => editor.chain().focus().addRowAfter().run()))}
            {toolbarButton("Delete row", <Minus className="size-4" />, false, toggle(() => editor.chain().focus().deleteRow().run()))}
            {toolbarButton("Add column", <Plus className="size-4" />, false, toggle(() => editor.chain().focus().addColumnAfter().run()))}
            {toolbarButton("Delete column", <Minus className="size-4" />, false, toggle(() => editor.chain().focus().deleteColumn().run()))}
            {toolbarButton("Delete table", <Trash2 className="size-4" />, false, toggle(() => editor.chain().focus().deleteTable().run()))}
          </>}
        </>)}
        {divider}
        {group("History and description", <>
          {toolbarButton("Undo", <Undo2 className="size-4" />, false, toggle(() => editor?.chain().focus().undo().run()), !editor || disabled || !editor.can().undo())}
          {toolbarButton("Redo", <Redo2 className="size-4" />, false, toggle(() => editor?.chain().focus().redo().run()), !editor || disabled || !editor.can().redo())}
          {toolbarButton(clearLabel, <Eraser className="size-4" />, false, (event) => {
            event.preventDefault();
            if (disabled) return;
            editor?.commands.clearContent();
            onChange(null);
          })}
        </>)}
      </div>

      {linkPanelOpen && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 shadow-sm" role="group" aria-label="Set link">
          <label className="sr-only" htmlFor={`${label.replaceAll(" ", "-")}-link`}>Link URL</label>
          <input
            id={`${label.replaceAll(" ", "-")}-link`}
            type="url"
            value={linkHref}
            onChange={(event) => setLinkHref(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                applyLink();
              }
            }}
            placeholder="https://example.com"
            className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
            autoComplete="url"
          />
          <Button type="button" size="sm" disabled={!isSafeRichTextLinkUrl(linkHref)} onClick={applyLink}>Apply link</Button>
          {editor?.isActive("link") && <Button type="button" size="sm" variant="outline" onClick={removeLink}>Remove link</Button>}
          <Button type="button" size="sm" variant="ghost" onClick={() => setLinkPanelOpen(false)}>Cancel</Button>
          {linkHref && !isSafeRichTextLinkUrl(linkHref) && (
            <p className="w-full text-sm text-destructive" role="alert">Use an absolute HTTP, HTTPS, or mailto URL.</p>
          )}
        </div>
      )}

      <div
        className={`relative min-w-0 overflow-x-auto rounded-xl border border-border/80 bg-background shadow-sm transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30 ${isImageDragActive ? "border-primary bg-primary/5 ring-2 ring-primary/30" : ""}`}
        onDragEnter={(event) => {
          if ((onImageFiles || onImageUpload) && Array.from(event.dataTransfer.types).includes("Files")) {
            setIsImageDragActive(true);
          }
        }}
        onDragOver={(event) => {
          if ((onImageFiles || onImageUpload) && Array.from(event.dataTransfer.types).includes("Files")) {
            event.preventDefault();
          }
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setIsImageDragActive(false);
          }
        }}
      >
        <EditorContent editor={editor} />
        {isImageDragActive && (onImageFiles || onImageUpload) && (
          <div className="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-background/90 text-sm font-medium text-primary">
            Drop images to {onImageUpload ? "upload" : "attach"}
          </div>
        )}
        {editor?.isEmpty && (
          <span className="pointer-events-none absolute left-5 top-4 text-[0.9375rem] leading-7 text-muted-foreground">
            {placeholder}
          </span>
        )}
      </div>
      {showImageNote && (
        <p className="text-xs leading-5 text-muted-foreground">
          {onImageUpload
            ? "JPEG, PNG, or WebP up to 5 MiB each. Up to 10 uploaded images per description; save the description to attach them."
            : imageUnavailableMessage ?? "Image uploads are not available yet. Existing HTTPS image embeds remain visible."}
        </p>
      )}
      {isImageUploading && (
        <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
          Uploading images… Keep this editor open until uploads finish.
        </p>
      )}
      {imageUploadError && <p className="text-sm text-destructive" role="alert">{imageUploadError}</p>}
    </div>
  );
};

export default RichTextEditor;
