import { ChevronRight, FileText, Folder, FolderOpen, Image, Paperclip, Star } from "lucide-react";
import { useState } from "react";
import { clsx } from "clsx";
import type { FileNode } from "../../types/domain";
import { isReadable } from "../../services/documents";

interface Props {
  nodes: FileNode[];
  activePath?: string;
  onOpen(path: string): void;
  onFavorite(path: string): void;
}

export function FileTree({ nodes, activePath, onOpen, onFavorite }: Props) {
  return (
    <div className="file-tree">
      {nodes.map((node) => (
        <TreeNode
          activePath={activePath}
          key={node.path}
          node={node}
          onFavorite={onFavorite}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}

interface TreeNodeProps {
  node: FileNode;
  activePath?: string;
  onOpen(path: string): void;
  onFavorite(path: string): void;
}

function TreeNode({ node, activePath, onOpen, onFavorite }: TreeNodeProps) {
  const [expanded, setExpanded] = useState(true);
  const icon = node.isDir ? (
    expanded ? <FolderOpen size={16} /> : <Folder size={16} />
  ) : /\.(png|jpe?g|gif|webp|svg)$/i.test(node.name) ? (
    <Image size={16} />
  ) : isReadable(node.name) ? (
    <FileText size={16} />
  ) : (
    <Paperclip size={16} />
  );

  return (
    <div>
      <div
        className={clsx("tree-row", activePath === node.path && "tree-row--active")}
        onDoubleClick={() => (node.isDir ? setExpanded(!expanded) : onOpen(node.path))}
      >
        <button
          aria-label={node.isDir ? "Toggle folder" : "Open file"}
          className="tree-expander"
          onClick={() => (node.isDir ? setExpanded(!expanded) : onOpen(node.path))}
          type="button"
        >
          {node.isDir ? <ChevronRight className={clsx(expanded && "rotate-90")} size={14} /> : icon}
        </button>
        {node.isDir && icon}
        <button className="tree-name" onClick={() => (node.isDir ? setExpanded(!expanded) : onOpen(node.path))} type="button">
          {node.name}
        </button>
        {!node.isDir && (
          <button
            aria-label="Toggle favorite"
            className={clsx("tree-favorite", node.favorite && "tree-favorite--on")}
            onClick={() => onFavorite(node.path)}
            type="button"
          >
            <Star size={13} />
          </button>
        )}
      </div>
      {node.isDir && expanded && node.children.length > 0 && (
        <div className="tree-children">
          {node.children.map((child) => (
            <TreeNode
              activePath={activePath}
              key={child.path}
              node={child}
              onFavorite={onFavorite}
              onOpen={onOpen}
            />
          ))}
        </div>
      )}
    </div>
  );
}
