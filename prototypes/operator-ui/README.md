# SAHAY operator UI concepts

Throwaway, self-contained interface prototypes for choosing a frontend direction. These are not the production application and do not call an AI API.

Open `index.html` in a local browser to compare:

- `social-feed.html`: an Instagram-inspired report feed with priority filters, saved reports, internal notes, and a review panel. `feed-media.js` provides local video upload, recording, and preview.
- `review-desk.html`: light incident cards, a wider source-first review workspace, and an action footer.
- `night-console.html`: a dark, dense incident table with a focused inspector.

Both use fictional reports and support report selection, search, priority filtering, triage confirmation, editing, rejection with undo, and buffered replay arrivals. The light concept also has a manual intake preview that preserves unknown fields rather than pretending to run extraction.

Confirmation records an operator review. It does not verify an incident or location, contact anyone, or dispatch resources. New arrivals wait for an explicit operator action before entering the visible ordering.

State lives only in browser memory. Refreshing or selecting Reset demo restores the original examples.

The social concept accepts synthetic MP4, WebM, and Ogg clips up to 25 MiB and 30 seconds. Camera recording starts only after an explicit user action; microphone capture is optional and off by default. Recording availability depends on browser support and permissions. Clips stay in local object URLs and are not uploaded or analyzed. New reports remain unassessed, and blank locations stay Unknown. Operator triage must be recorded before confirmation is enabled.

## Updating the concepts

Shared interaction logic lives in the self-contained night-console source. Regenerate the derived light concept after changing that source:

```powershell
python prototypes/operator-ui/build-review-desk.py
```

The generator applies the light layout, source ordering, intake preview, and suggestion presentation. The comparison page is independent. There are no external fonts, image downloads, build dependencies, or credentials.

After choosing a direction, translate the selected workflow into reusable frontend components and cover the production behavior with automated tests. Do not treat these mockups as evidence of backend performance or model accuracy.
