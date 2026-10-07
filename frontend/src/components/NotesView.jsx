import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

function NotesView({ notes }) {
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
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{notes.markdown}</ReactMarkdown>
          </div>
        </section>
      )}
    </div>
  );
}

export default NotesView;
