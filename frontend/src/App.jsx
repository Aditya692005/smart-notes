import { getNotes, getNote } from "./api/notes.api.js";
function App() {
  return (
    <div className="container py-4">
      <h1>SmartNotes</h1>
      <p className="text-muted">Frontend is running.</p>
      <button className="btn btn-primary">Bootstrap works</button>
      <button
        className="btn btn-secondary ms-2"
        onClick={async () => console.log(await getNotes())}
      >
        Test getNotes
      </button>
      <button
        className="btn btn-secondary ms-2"
        onClick={() =>
          getNote("000000000000000000000000").catch((e) =>
            console.log(e.status, e.message),
          )
        }
      >
        Test 404
      </button>
    </div>
  );
}

export default App;
