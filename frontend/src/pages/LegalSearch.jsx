import { useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost, apiUpload } from "../api/client.js";
import FormField, { inputClass } from "../components/FormField.jsx";
import { Card, ErrorText, Thinking, dangerLink, primaryBtn, secondaryBtn } from "../components/ui.jsx";

const EXAMPLES = [
  "What is the punishment for house-breaking at night to commit theft?",
  "How must police record a search and seizure?",
  "Is a confession made to a police officer admissible?",
  "Which sections apply to an OTP / phishing fraud?",
];

// One retrieved law section with its similarity score
function SourceCard({ hit }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-slate-800">{hit.section}</p>
        <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700" title="How close in meaning (1 = identical)">
          match {Math.round(hit.score * 100)}%
        </span>
      </div>
      <p className="text-xs text-slate-400">{hit.doc_title}</p>
      <p className="mt-2 text-sm text-slate-700">{hit.text.replace(/^.*\n/, "")}</p>
    </div>
  );
}

function Documents() {
  const [docs, setDocs] = useState([]);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = () => apiGet("/legal/documents").then(setDocs).catch((err) => setError(err.message));
  useEffect(() => {
    load();
  }, []);

  async function upload(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData();
    data.append("file", file);
    if (title) data.append("title", title);
    try {
      await apiUpload("/legal/documents", data);
      setTitle("");
      setFile(null);
      e.target.reset();
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(doc) {
    if (!window.confirm(`Remove "${doc.title}" from the knowledge base?`)) return;
    try {
      await apiDelete(`/legal/documents/${doc.doc_id}`);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Card title="Knowledge base documents">
      <ul className="divide-y divide-slate-100">
        {docs.map((d) => (
          <li key={d.doc_id} className="flex items-center justify-between gap-2 py-2">
            <div>
              <p className="text-sm text-slate-800">{d.title}</p>
              <p className="text-xs text-slate-400">{d.chunks} sections · added by {d.uploaded_by}</p>
            </div>
            <button onClick={() => remove(d)} className={dangerLink}>Remove</button>
          </li>
        ))}
      </ul>
      {docs.length === 0 && <p className="text-sm text-slate-400">Loading documents (the first start can take a minute)...</p>}

      <form onSubmit={upload} className="mt-4 space-y-2 border-t border-slate-100 pt-4">
        <p className="text-sm font-medium text-slate-700">Add a document (.pdf, .txt, .md)</p>
        <input type="file" required accept=".pdf,.txt,.md" onChange={(e) => setFile(e.target.files[0])} className={inputClass} />
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={inputClass} placeholder="Title (optional)" />
        <ErrorText>{error}</ErrorText>
        <button type="submit" disabled={busy || !file} className={secondaryBtn}>{busy ? "Adding..." : "Add to knowledge base"}</button>
      </form>
    </Card>
  );
}

export default function LegalSearch() {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("ask"); // "ask" = AI answer, "search" = sections only
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(e, text = query) {
    e?.preventDefault();
    setQuery(text);
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const body = { query: text, n_results: 5 };
      setResult(mode === "ask" ? await apiPost("/legal/ask", body) : { sources: await apiPost("/legal/search", body) });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Legal Knowledge Search</h2>
        <p className="text-sm text-slate-500">
          Searches law sections by meaning (ChromaDB), then the AI answers using only those sections.
          Built-in summaries cover BNS, BNSS, BSA, IT Act, NDPS and investigation guidelines - always verify with the official act.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <form onSubmit={submit} className="space-y-3">
              <FormField label="Your legal question">
                <textarea required minLength={3} rows={2} value={query} onChange={(e) => setQuery(e.target.value)}
                  className={inputClass} placeholder="e.g. What sections apply to chain snatching?" />
              </FormField>
              <div className="flex flex-wrap items-center gap-4">
                <button type="submit" disabled={loading} className={primaryBtn}>{loading ? "Searching..." : "Search"}</button>
                <label className="flex items-center gap-1 text-sm text-slate-600">
                  <input type="radio" checked={mode === "ask"} onChange={() => setMode("ask")} /> AI answer
                </label>
                <label className="flex items-center gap-1 text-sm text-slate-600">
                  <input type="radio" checked={mode === "search"} onChange={() => setMode("search")} /> Sections only
                </label>
              </div>
            </form>
            <div className="mt-3 flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => (
                <button key={ex} onClick={() => submit(null, ex)} disabled={loading}
                  className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600 hover:bg-slate-200">
                  {ex}
                </button>
              ))}
            </div>
          </Card>

          {loading && <Thinking text={mode === "ask" ? "Finding sections and writing an answer" : "Searching"} />}
          <ErrorText>{error}</ErrorText>

          {result?.answer && (
            <Card title="Answer">
              <p className="whitespace-pre-wrap text-sm text-slate-800">{result.answer}</p>
              {result.cited_sources?.length > 0 && (
                <p className="mt-3 text-xs text-slate-500">Cited: {result.cited_sources.join("; ")}</p>
              )}
            </Card>
          )}
          {result?.sources && (
            <Card title="Most relevant sections">
              <div className="space-y-3">
                {result.sources.map((hit, i) => <SourceCard key={i} hit={hit} />)}
              </div>
            </Card>
          )}
        </div>

        <Documents />
      </div>
    </div>
  );
}
