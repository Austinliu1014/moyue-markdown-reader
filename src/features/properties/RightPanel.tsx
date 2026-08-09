import { extractMetadata, documentStats } from "../../markdown/renderer/markdown";
import type { LinkInfo } from "../../types/domain";
import type { OpenTab } from "../../stores/appStore";

interface Props {
  tab?: OpenTab;
  backlinks: LinkInfo[];
  emptyText: string;
  onOpen(path: string): void;
}

export function RightPanel({ tab, backlinks, emptyText, onOpen }: Props) {
  if (!tab) return <aside className="right-panel-empty">{emptyText}</aside>;
  const metadata = extractMetadata(tab.content);
  const stats = documentStats(tab.content);
  return (
    <aside className="right-panel-content">
      <section>
        <h3>Outline</h3>
        {metadata.outline.map((item) => (
          <a className="outline-link" href={`#${item.id}`} key={`${item.id}-${item.line}`} style={{ paddingLeft: (item.level - 1) * 10 }}>
            {item.text}
          </a>
        ))}
      </section>
      <section>
        <h3>Properties</h3>
        <dl className="property-list">
          <dt>Title</dt>
          <dd>{metadata.title}</dd>
          <dt>Words</dt>
          <dd>{stats.words}</dd>
          <dt>Characters</dt>
          <dd>{stats.characters}</dd>
          <dt>Read</dt>
          <dd>{stats.readingMinutes} min</dd>
        </dl>
        {Object.entries(metadata.frontmatter).map(([key, value]) => (
          <div className="property-row" key={key}>
            <span>{key}</span>
            <code>{formatValue(value)}</code>
          </div>
        ))}
      </section>
      <section>
        <h3>Tags</h3>
        <div className="tag-list">
          {metadata.tags.map((tag) => (
            <span className="tag-chip" key={tag}>
              #{tag}
            </span>
          ))}
        </div>
      </section>
      <section>
        <h3>Backlinks</h3>
        {backlinks.map((link) => (
          <button className="link-card link-card--button" key={`${link.sourcePath}-${link.line}`} onClick={() => onOpen(link.sourcePath)} type="button">
            <strong>{link.sourcePath.split("/").pop()}</strong>
            <span>{link.context}</span>
          </button>
        ))}
      </section>
      <section>
        <h3>Outgoing</h3>
        {metadata.links.map((link) => (
          <div className="link-card" key={`${link.target}-${link.line}`}>
            <strong>{link.target}</strong>
            <span>{link.kind}</span>
          </div>
        ))}
      </section>
    </aside>
  );
}

function formatValue(value: unknown) {
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
