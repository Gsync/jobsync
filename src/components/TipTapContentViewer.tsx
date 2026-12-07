"use client";
import { EditorContent, useEditor } from "@tiptap/react";
import { useEffect } from "react";
import { richTextExtensions } from "./richTextExtensions";

export const TipTapContentViewer = ({
  content,
  immediate,
}: {
  content: string;
  immediate?: boolean;
}) => {
  const editor = useEditor({
    extensions: richTextExtensions,
    content: immediate ? content : "",
    editable: false,
    immediatelyRender: !!immediate,
  });
  useEffect(() => {
    editor?.commands.setContent(content);
  }, [content, editor]);
  return <EditorContent editor={editor} />;
};
