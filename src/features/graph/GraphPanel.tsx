import type { GraphData } from "../../types/domain";
import { useMemo, useState } from "react";

interface Props {
  graph: GraphData;
  currentPath?: string;
  onOpen(path: string): void;
}

export function GraphPanel({ graph, currentPath, onOpen }: Props) {
  const [query, setQuery] = useState("");
  const [localOnly, setLocalOnly] = useState(false);
  const [hideOrphans, setHideOrphans] = useState(false);
  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const connected = new Set<string>();
    graph.edges.forEach((edge) => {
      connected.add(edge.source);
      connected.add(edge.target);
    });
    const local = new Set<string>();
    if (currentPath) {
      local.add(currentPath);
      graph.edges.forEach((edge) => {
        if (edge.source === currentPath) local.add(edge.target);
        if (edge.target === currentPath) local.add(edge.source);
      });
    }
    const nodes = graph.nodes.filter((node) => {
      if (localOnly && currentPath && !local.has(node.path)) return false;
      if (hideOrphans && !connected.has(node.path)) return false;
      if (!normalizedQuery) return true;
      return [node.label, node.relativePath, node.group, ...node.tags]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery);
    });
    const visible = new Set(nodes.map((node) => node.path));
    const edges = graph.edges.filter((edge) => visible.has(edge.source) && visible.has(edge.target));
    return { nodes, edges };
  }, [currentPath, graph.edges, graph.nodes, hideOrphans, localOnly, query]);

  const width = 760;
  const height = 520;
  const radius = Math.min(width, height) / 2 - 70;
  const nodes = filtered.nodes.map((node, index) => {
    const angle = (Math.PI * 2 * index) / Math.max(1, filtered.nodes.length);
    return {
      ...node,
      x: width / 2 + Math.cos(angle) * radius,
      y: height / 2 + Math.sin(angle) * radius,
    };
  });
  const byId = new Map(nodes.map((node) => [node.id, node]));

  return (
    <div className="graph-panel">
      <div className="graph-toolbar">
        <input
          aria-label="Filter graph"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="筛选节点"
          value={query}
        />
        <label>
          <input checked={localOnly} onChange={(event) => setLocalOnly(event.target.checked)} type="checkbox" />
          当前关联
        </label>
        <label>
          <input checked={hideOrphans} onChange={(event) => setHideOrphans(event.target.checked)} type="checkbox" />
          隐藏孤点
        </label>
      </div>
      <div className="graph-summary">
        {filtered.nodes.length} 个节点 / {filtered.edges.length} 条链接
      </div>
      {filtered.nodes.length === 0 ? (
        <div className="empty-state">暂无可显示的图谱节点</div>
      ) : (
      <svg role="img" viewBox={`0 0 ${width} ${height}`}>
        {filtered.edges.map((edge, index) => {
          const source = byId.get(String(edge.source));
          const target = byId.get(String(edge.target));
          if (!source || !target) return null;
          return (
            <line
              className="graph-edge"
              key={`${edge.source}-${edge.target}-${index}`}
              x1={source.x}
              x2={target.x}
              y1={source.y}
              y2={target.y}
            />
          );
        })}
        {nodes.map((node) => (
          <g
            className={node.path === currentPath ? "graph-node graph-node--active" : "graph-node"}
            key={node.id}
            onClick={() => onOpen(node.path)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") onOpen(node.path);
            }}
            tabIndex={0}
          >
            <circle cx={node.x} cy={node.y} r={node.path === currentPath ? 14 : 10} />
            <text x={node.x + 14} y={node.y + 4}>
              {node.label}
            </text>
          </g>
        ))}
      </svg>
      )}
    </div>
  );
}
