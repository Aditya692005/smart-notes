import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { linkTimestamps, timeFromLink } from "../utils/timestamps.js";

// onSeek(seconds) (optional): the times in part headings, e.g. "## Joins (12:05 - 24:40)",
// become buttons that jump to that moment
function NotesView({ notes, onSeek }) {
  // Links in the notes: our "#t=725" time links, or ordinary links (opened in a new tab)
  const components = {
    a: ({ href, children }) => {
      const seconds = timeFromLink(href);
      if (seconds === null) {
        return (
          <a href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        );
      }
      return onSeek ? (
        <button type="button" className="btn btn-link p-0 align-baseline" style={{ fontSize: "inherit" }} onClick={() => onSeek(seconds)}>
          {children}
        </button>
      ) : (
        children
      );
    },
  };

  return (
    <div>
      {notes.summary && (
        <div className="alert alert-light border">
          <h3 className="h6 text-uppercase text-muted mb-2">Summary</h3>
          <p className="mb-0">{notes.summary}</p>
        </div>
      )}

      {notes.keyPoints?.length > 0 && (
        <section className="mb-4">
          <h3 className="h5">Key points</h3>
          <ul className="mb-0">
            {notes.keyPoints.map((point, i) => (
              <li key={i}>{point}</li>
            ))}
          </ul>
        </section>
      )}

      {notes.actionItems?.length > 0 && (
        <section className="mb-4">
          <h3 className="h5">Action items</h3>
          <ul className="list-unstyled mb-0">
            {notes.actionItems.map((item, i) => (
              <li key={i}>
                <input type="checkbox" className="form-check-input me-2" aria-label={item} />
                {item}
              </li>
            ))}
          </ul>
        </section>
      )}

      {notes.keywords?.length > 0 && (
        <section className="mb-4">
          <h3 className="h5">Keywords</h3>
          {notes.keywords.map((word) => (
            <span key={word} className="badge text-bg-light border me-1 mb-1">
              {word}
            </span>
          ))}
        </section>
      )}

      {notes.markdown && (
        <section>
          <h3 className="h5">Detailed notes</h3>
          <div>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
              {linkTimestamps(notes.markdown)}
            </ReactMarkdown>
          </div>
        </section>
      )}
    </div>
  );
}

export default NotesView;
