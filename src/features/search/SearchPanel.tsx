import { Search } from "lucide-react";
import type { SearchResult } from "../../types/domain";

interface Props {
  query: string;
  placeholder: string;
  results: SearchResult[];
  onQuery(query: string): void;
  onOpen(path: string): void;
}

export function SearchPanel({ query, placeholder, results, onQuery, onOpen }: Props) {
  return (
    <section className="panel-stack">
      <label className="search-box">
        <Search size={15} />
        <input
          onChange={(event) => onQuery(event.target.value)}
          placeholder={placeholder}
          value={query}
        />
      </label>
      <div className="search-results">
        {results.map((result) => (
          <button className="search-result" key={`${result.path}-${result.rank}`} onClick={() => onOpen(result.path)} type="button">
            <strong>{result.title || result.relativePath}</strong>
            <span>{result.relativePath}</span>
            <p>{result.snippet}</p>
          </button>
        ))}
      </div>
    </section>
  );
}
