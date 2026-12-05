// Marks a note's search index out of date (merge into a MongoDB update). The indexer
// (jobs/indexer.js) rebuilds it in the background; until then the old pieces stay
// searchable. Removing the token also cancels an indexing run already in progress for
// the note, which would otherwise save pieces of the old text.
export function needsReindex() {
  return {
    $set: { "searchIndex.status": "pending", "searchIndex.attempts": 0 },
    $unset: {
      "searchIndex.token": 1,
      "searchIndex.lockedUntil": 1,
      "searchIndex.runAfter": 1,
      "searchIndex.error": 1,
    },
  };
}
