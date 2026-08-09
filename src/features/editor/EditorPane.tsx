import CodeMirror from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { search } from "@codemirror/search";
import { closeBrackets, autocompletion } from "@codemirror/autocomplete";
import { history, historyKeymap, defaultKeymap } from "@codemirror/commands";
import { highlightActiveLine, keymap, lineNumbers, EditorView } from "@codemirror/view";
import type { OpenTab } from "../../stores/appStore";

interface Props {
  tab: OpenTab;
  onChange(content: string): void;
  onCursor(line: number, column: number): void;
  lineNumbersEnabled: boolean;
  softWrap: boolean;
}

export function EditorPane({ tab, onChange, onCursor, lineNumbersEnabled, softWrap }: Props) {
  const extensions = [
    markdown(),
    search(),
    history(),
    closeBrackets(),
    autocompletion(),
    highlightActiveLine(),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    EditorView.updateListener.of((update) => {
      if (!update.selectionSet) return;
      const head = update.state.selection.main.head;
      const line = update.state.doc.lineAt(head);
      onCursor(line.number, head - line.from + 1);
    }),
  ];
  if (lineNumbersEnabled) extensions.unshift(lineNumbers());
  if (softWrap) extensions.push(EditorView.lineWrapping);

  return (
    <CodeMirror
      basicSetup={false}
      className="editor-pane"
      extensions={extensions}
      height="100%"
      onChange={onChange}
      theme={document.documentElement.classList.contains("dark") ? "dark" : "light"}
      value={tab.content}
    />
  );
}
