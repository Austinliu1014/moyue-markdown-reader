import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GraphPanel } from "../../src/features/graph/GraphPanel";
import type { GraphData } from "../../src/types/domain";

const graph: GraphData = {
  nodes: [
    { id: "/vault/A.md", label: "Alpha", path: "/vault/A.md", relativePath: "A.md", group: "", tags: ["AI"] },
    { id: "/vault/B.md", label: "Beta", path: "/vault/B.md", relativePath: "B.md", group: "", tags: ["产品"] },
    { id: "/vault/C.md", label: "Gamma", path: "/vault/C.md", relativePath: "C.md", group: "", tags: [] },
  ],
  edges: [{ source: "/vault/A.md", target: "/vault/B.md", kind: "wiki" }],
};

describe("GraphPanel", () => {
  it("filters nodes and opens a node from the graph", () => {
    const onOpen = vi.fn();
    render(<GraphPanel currentPath="/vault/A.md" graph={graph} onOpen={onOpen} />);

    expect(screen.getByText("3 个节点 / 1 条链接")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Filter graph"), { target: { value: "Beta" } });
    expect(screen.getByText("1 个节点 / 0 条链接")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Beta"));
    expect(onOpen).toHaveBeenCalledWith("/vault/B.md");
  });

  it("can show only the active document neighborhood", () => {
    render(<GraphPanel currentPath="/vault/C.md" graph={graph} onOpen={vi.fn()} />);

    fireEvent.click(screen.getByLabelText("当前关联"));
    expect(screen.getByText("1 个节点 / 0 条链接")).toBeInTheDocument();
  });
});
