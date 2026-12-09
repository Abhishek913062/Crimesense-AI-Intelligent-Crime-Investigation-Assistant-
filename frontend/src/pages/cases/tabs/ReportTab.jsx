import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AIHeader, EmptyState, ErrorText, Thinking, secondaryBtn } from "../../../components/ui.jsx";
import useAnalysis from "../../../hooks/useAnalysis.js";

// Save the report as a .md file
function download(markdown, caseNumber) {
  const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${caseNumber}-report.md` });
  a.click();
  URL.revokeObjectURL(url);
}

export default function ReportTab({ caseId, caseNumber }) {
  const { saved, loading, running, error, run } = useAnalysis(caseId, "report");
  const markdown = saved?.result?.markdown;

  return (
    <div className="space-y-4">
      <div className="print:hidden space-y-4">
        <AIHeader
          description="Writes a formal investigation report from the case details, evidence, statements and all earlier AI analyses."
          saved={saved} running={running} onRun={run} runLabel="report"
        />
        {running && <Thinking text="Writing the report" />}
        <ErrorText>{error}</ErrorText>
        {loading && <p className="text-sm text-slate-500">Loading...</p>}
        {!loading && !markdown && !running && (
          <EmptyState>No report yet. For the best report, run the other AI features first.</EmptyState>
        )}
        {markdown && (
          <div className="flex gap-2">
            {/* The browser's print dialog can also "Save as PDF" */}
            <button onClick={() => window.print()} className={secondaryBtn}>Print / Save as PDF</button>
            <button onClick={() => download(markdown, caseNumber)} className={secondaryBtn}>Download .md</button>
          </div>
        )}
      </div>

      {markdown && (
        <article className="report rounded-xl bg-white p-8 shadow-sm print:p-0 print:shadow-none">
          <Markdown remarkPlugins={[remarkGfm]}>{markdown}</Markdown>
        </article>
      )}
    </div>
  );
}
