import { Mention } from "@tiptap/extension-mention";
import type { MentionOptions } from "@tiptap/extension-mention";
import { PluginKey } from "@tiptap/pm/state";
import type { Node as TiptapNode } from "@tiptap/core";
import {
  exitSuggestion,
  type SuggestionKeyDownProps,
  type SuggestionProps,
} from "@tiptap/suggestion";

export type MentionableUser = {
  id: number;
  name: string;
  email: string;
};

export type MentionCandidateStore = object;
const mentionCandidateStores = new WeakMap<MentionCandidateStore, MentionableUser[]>();

export const createMentionCandidateStore = (): MentionCandidateStore => ({});
export const setMentionCandidateStore = (
  store: MentionCandidateStore,
  candidates: MentionableUser[],
) => mentionCandidateStores.set(store, candidates);

const mentionPluginKey = new PluginKey("taskCommentMention");
const mentionClasses = "task-comment-mention rounded bg-primary/10 px-1 font-medium text-primary";
// The installed Mention singleton exposes its default attrs in the declaration;
// this editor's suggestion item is the safe project-member summary instead.
const UserMention = Mention as unknown as TiptapNode<
  MentionOptions<MentionableUser, MentionableUser>
>;

const getMentionLabel = (
  node: { attrs: Record<string, unknown> },
  currentUserId?: number,
) => {
  if (currentUserId !== undefined && node.attrs.id === currentUserId) return "You";
  return String(node.attrs.label ?? node.attrs.id ?? "Former member");
};

export const createTaskCommentMentionRenderer = (currentUserId?: number) =>
  UserMention.configure({
    HTMLAttributes: { class: mentionClasses },
    renderText: ({ node }) => `@${getMentionLabel(node, currentUserId)}`,
    renderHTML: ({ node }) => [
      "span",
      { class: mentionClasses, "data-type": "mention" },
      `@${getMentionLabel(node, currentUserId)}`,
    ],
    suggestion: { items: () => [] },
  });

export const createTaskCommentMentionExtension = (
  store: MentionCandidateStore,
  currentUserId?: number,
) =>
  UserMention.configure({
    HTMLAttributes: { class: mentionClasses },
    renderText: ({ node }) => `@${getMentionLabel(node, currentUserId)}`,
    renderHTML: ({ node }) => [
      "span",
      { class: mentionClasses, "data-type": "mention" },
      `@${getMentionLabel(node, currentUserId)}`,
    ],
    suggestion: {
      char: "@",
      pluginKey: mentionPluginKey,
      minQueryLength: 0,
      debounce: 100,
      allowedPrefixes: [" ", "(", "[", "{", "\n", "\t"],
      allow: ({ state, range }) => {
        const beforeTrigger = state.doc.textBetween(
          Math.max(0, range.from - 1),
          range.from,
        );
        return !/[\p{L}\p{N}._%+-]$/u.test(beforeTrigger);
      },
      items: ({ query }) => {
        const normalizedQuery = query.trim().toLocaleLowerCase();
        return (mentionCandidateStores.get(store) ?? [])
          .filter((candidate) =>
            `${candidate.name} ${candidate.email}`
              .toLocaleLowerCase()
              .includes(normalizedQuery),
          )
          .slice(0, 8);
      },
      command: ({ editor, range, props }) => {
        editor
          .chain()
          .focus()
          .insertContentAt(range, [
            {
              type: "mention",
              attrs: {
                id: props.id,
                label: props.name,
                mentionSuggestionChar: "@",
              },
            },
            { type: "text", text: " " },
          ])
          .run();
      },
      render: () => {
        let popup: HTMLDivElement | null = null;
        let currentProps: SuggestionProps<MentionableUser, MentionableUser> | null = null;
        let selectedIndex = 0;

        const positionPopup = () => {
          if (!popup || !currentProps?.clientRect) return;
          const rect = currentProps.clientRect();
          if (!rect) return;
          const width = Math.min(300, window.innerWidth - 16);
          const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
          const estimatedHeight = Math.min(280, Math.max(60, currentProps.items.length * 54 + 16));
          const top = rect.bottom + estimatedHeight < window.innerHeight - 8
            ? rect.bottom + 6
            : Math.max(8, rect.top - estimatedHeight - 6);
          popup.style.left = `${left}px`;
          popup.style.top = `${top}px`;
          popup.style.width = `${width}px`;
        };

        const choose = (item: MentionableUser) => currentProps?.command(item);

        const paintPopup = () => {
          if (!popup || !currentProps) return;
          const menu = popup;
          menu.replaceChildren();
          menu.setAttribute("aria-label", "Project member suggestions");
          menu.setAttribute("role", "listbox");
          menu.className = "fixed z-[100] max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg";

          if (currentProps.items.length === 0) {
            const empty = document.createElement("p");
            empty.className = "px-3 py-2 text-sm text-muted-foreground";
            empty.textContent = "No active project members found";
            menu.append(empty);
            positionPopup();
            return;
          }

          currentProps.items.forEach((item: MentionableUser, index: number) => {
            const button = document.createElement("button");
            button.type = "button";
            button.setAttribute("role", "option");
            button.setAttribute("aria-selected", String(index === selectedIndex));
            button.className = `flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors ${index === selectedIndex ? "bg-accent text-accent-foreground" : "hover:bg-muted"}`;
            button.addEventListener("mousedown", (event) => event.preventDefault());
            button.addEventListener("click", () => choose(item));

            const avatar = document.createElement("span");
            avatar.className = "flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary";
            avatar.textContent = item.name.trim().charAt(0).toLocaleUpperCase() || "?";
            const identity = document.createElement("span");
            identity.className = "min-w-0 flex-1";
            const name = document.createElement("span");
            name.className = "block truncate text-sm font-medium";
            name.textContent = item.name;
            const email = document.createElement("span");
            email.className = "block truncate text-xs text-muted-foreground";
            email.textContent = item.email;
            identity.append(name, email);
            button.append(avatar, identity);
            menu.append(button);
          });
          positionPopup();
        };

        const onOutsidePointer = (event: PointerEvent) => {
          const target = event.target;
          if (!currentProps || !(target instanceof Node)) return;
          if (popup?.contains(target) || currentProps.editor.view.dom.contains(target)) return;
          exitSuggestion(currentProps.editor.view, mentionPluginKey);
        };
        const onViewportChange = () => positionPopup();

        const closePopup = () => {
          document.removeEventListener("pointerdown", onOutsidePointer, true);
          window.removeEventListener("resize", onViewportChange);
          window.removeEventListener("scroll", onViewportChange, true);
          popup?.remove();
          popup = null;
          currentProps = null;
          selectedIndex = 0;
        };

        return {
          onStart: (props: SuggestionProps<MentionableUser, MentionableUser>) => {
            currentProps = props;
            selectedIndex = 0;
            popup = document.createElement("div");
            paintPopup();
            document.body.append(popup);
            document.addEventListener("pointerdown", onOutsidePointer, true);
            window.addEventListener("resize", onViewportChange);
            window.addEventListener("scroll", onViewportChange, true);
          },
          onUpdate: (props: SuggestionProps<MentionableUser, MentionableUser>) => {
            currentProps = props;
            selectedIndex = Math.min(selectedIndex, Math.max(0, props.items.length - 1));
            paintPopup();
          },
          onExit: closePopup,
          onKeyDown: ({ event }: SuggestionKeyDownProps) => {
            if (!currentProps) return false;
            if (event.key === "ArrowDown" && currentProps.items.length) {
              selectedIndex = (selectedIndex + 1) % currentProps.items.length;
              paintPopup();
              return true;
            }
            if (event.key === "ArrowUp" && currentProps.items.length) {
              selectedIndex = (selectedIndex - 1 + currentProps.items.length) % currentProps.items.length;
              paintPopup();
              return true;
            }
            if (event.key === "Enter" && currentProps.items.length) {
              choose(currentProps.items[selectedIndex]);
              return true;
            }
            if (event.key === "Escape") {
              exitSuggestion(currentProps.editor.view, mentionPluginKey);
              return true;
            }
            return false;
          },
        };
      },
    },
  });
