import { describe, expect, it } from "vitest";
import {
  createTaskCommentSchema,
  updateTaskCommentSchema,
} from "../src/schema/taskComment.schema.js";

const rich = (content: unknown[]) => ({ version: 1, type: "doc", content });
const paragraph = (...content: unknown[]) => ({ type: "paragraph", content });

describe("task comment content schema", () => {
  it("accepts legacy text and structured rich-text comments", () => {
    expect(createTaskCommentSchema.safeParse({ content: "A legacy comment" }).success).toBe(true);
    const result = createTaskCommentSchema.safeParse({
      contentContent: rich([
        paragraph(
          { type: "text", text: "Please review " },
          { type: "mention", attrs: { id: 42, label: "Ada Lovelace", mentionSuggestionChar: "@" } },
        ),
      ]),
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.contentContent?.content[0]).toMatchObject({
        content: [{ type: "text" }, { type: "mention", attrs: { id: 42 } }],
      });
    }
  });

  it("requires exactly one legacy or structured content field", () => {
    expect(createTaskCommentSchema.safeParse({}).success).toBe(false);
    expect(createTaskCommentSchema.safeParse({ content: "old", contentContent: rich([paragraph()]) }).success).toBe(false);
    expect(createTaskCommentSchema.safeParse({ content: "   " }).success).toBe(false);
    expect(updateTaskCommentSchema.safeParse({ content: "updated" }).success).toBe(true);
  });

  it("rejects malformed, out-of-range, and unsupported mention data", () => {
    for (const id of [0, -2, 9007199254740992, 1.5, "42", "not-an-id"]) {
      expect(createTaskCommentSchema.safeParse({
        contentContent: rich([paragraph({ type: "mention", attrs: { id } })]),
      }).success).toBe(false);
    }
    expect(createTaskCommentSchema.safeParse({
      contentContent: rich([paragraph({ type: "mention", attrs: { id: 42, email: "secret@example.test" } })]),
    }).success).toBe(false);
    expect(createTaskCommentSchema.safeParse({
      contentContent: rich([paragraph({ type: "text", text: "x", marks: [{ type: "highlight" }] })]),
    }).success).toBe(false);
  });

  it("rejects empty comments, images, and oversized documents", () => {
    expect(createTaskCommentSchema.safeParse({ contentContent: rich([]) }).success).toBe(false);
    expect(createTaskCommentSchema.safeParse({ contentContent: rich([paragraph({ type: "text", text: "  " })]) }).success).toBe(false);
    expect(createTaskCommentSchema.safeParse({
      contentContent: rich([{ type: "image", attrs: { src: "https://cdn.example.test/image.png" } }]),
    }).success).toBe(false);
    expect(createTaskCommentSchema.safeParse({
      contentContent: rich([paragraph({ type: "text", text: "x".repeat(2_001) })]),
    }).success).toBe(false);
    expect(createTaskCommentSchema.safeParse({
      contentContent: rich([paragraph({ type: "text", text: "x".repeat(70_000) })]),
    }).success).toBe(false);
  });
});
