"""Multi-agent investigation recommendations, coordinated with LangGraph.

Simple idea of LangGraph:
- You draw a flowchart of steps. Each step is a NODE (a Python function = one "agent").
- All nodes share one STATE dictionary. A node reads the state and returns new keys to add.
- EDGES say which node runs after which. Nodes with the same starting point run in parallel.

Our flowchart:

            ┌─> evidence_agent  ─┐
    START ──┼─> statement_agent ─┼──> coordinator ──> END
            └─> legal_agent     ─┘

Each specialist looks at the case from one angle; the coordinator merges their findings
into a final list of recommendations.
"""
import asyncio
import json
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from app.db import chroma
from app.models.ai import AgentFinding, RecommendationReport
from app.services import llm


class InvestigationState(TypedDict, total=False):
    case_text: str            # whole case as text (input)
    prior_analyses: str       # saved contradictions / alibis / correlations (input)
    legal_query: str          # what to search in the legal knowledge base (input)
    evidence_findings: dict   # written by evidence_agent
    statement_findings: dict  # written by statement_agent
    legal_findings: dict      # written by legal_agent
    legal_sources: list       # law sections the legal agent used
    report: dict              # written by coordinator (final output)


async def evidence_agent(state: InvestigationState) -> dict:
    """Forensic specialist: what does the physical/digital evidence show, what is missing?"""
    prompt = f"""You are the EVIDENCE specialist on an investigation team.
Review only the evidence and crime-scene information in this case.
List key findings, and concerns such as missing evidence, untested items or chain-of-custody gaps.

{state['case_text']}"""
    result = await llm.generate_json(prompt, AgentFinding)
    return {"evidence_findings": result.model_dump()}


async def statement_agent(state: InvestigationState) -> dict:
    """Interview specialist: credibility, contradictions, alibis, who to re-interview."""
    prompt = f"""You are the WITNESS & SUSPECT specialist on an investigation team.
Review the statements: credibility, contradictions, alibis, motives and who should be re-interviewed.

{state['case_text']}

Earlier AI analyses for this case (may be empty):
{state.get('prior_analyses') or 'none'}"""
    result = await llm.generate_json(prompt, AgentFinding)
    return {"statement_findings": result.model_dump()}


async def legal_agent(state: InvestigationState) -> dict:
    """Legal specialist: uses ChromaDB (RAG) to find laws and procedures that apply."""
    hits = await asyncio.to_thread(chroma.search, state["legal_query"], 6)
    extracts = "\n\n".join(f"[{h['section']}]\n{h['text']}" for h in hits)
    prompt = f"""You are the LEGAL specialist on an investigation team.
Using ONLY the legal extracts below, list which sections may apply to this case and why,
and any procedural requirements the officers must follow (searches, statements, evidence rules).

CASE:
{state['case_text']}

LEGAL EXTRACTS:
{extracts}"""
    result = await llm.generate_json(prompt, AgentFinding)
    return {"legal_findings": result.model_dump(), "legal_sources": [h["section"] for h in hits]}


async def coordinator(state: InvestigationState) -> dict:
    """Lead investigator: merges the three specialists' findings into one plan."""
    team = json.dumps(
        {
            "evidence_specialist": state["evidence_findings"],
            "witness_suspect_specialist": state["statement_findings"],
            "legal_specialist": state["legal_findings"],
        },
        indent=2,
    )
    prompt = f"""You are the LEAD INVESTIGATOR. Your team of specialists reported the findings below.
Combine them into a clear, prioritised list of next investigation steps (most important first),
the laws that may apply, and the risks or weak points of the current investigation.
For every step, cite the case refs (E/S/D/N/T) it is based on.

CASE:
{state['case_text']}

TEAM FINDINGS:
{team}"""
    result = await llm.generate_json(prompt, RecommendationReport)
    return {"report": result.model_dump()}


def build_graph():
    """Draw the flowchart and compile it into something we can run."""
    graph = StateGraph(InvestigationState)
    graph.add_node("evidence_agent", evidence_agent)
    graph.add_node("statement_agent", statement_agent)
    graph.add_node("legal_agent", legal_agent)
    graph.add_node("coordinator", coordinator)

    # The three specialists start at the same time (parallel)...
    for name in ("evidence_agent", "statement_agent", "legal_agent"):
        graph.add_edge(START, name)
    # ...and the coordinator waits until all three are finished
    graph.add_edge(["evidence_agent", "statement_agent", "legal_agent"], "coordinator")
    graph.add_edge("coordinator", END)
    return graph.compile()


investigation_graph = build_graph()


async def run_investigation(case_text: str, prior_analyses: str, legal_query: str) -> InvestigationState:
    """Run the whole multi-agent flow and return the final state."""
    return await investigation_graph.ainvoke(
        {"case_text": case_text, "prior_analyses": prior_analyses, "legal_query": legal_query}
    )
