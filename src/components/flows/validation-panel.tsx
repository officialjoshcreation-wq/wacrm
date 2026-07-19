"use client";

/**
 * Validation panel — redesigned for non-technical users.
 *
 * Each issue shows:
 *  - A human-friendly "what is wrong" title
 *  - A plain-language "how to fix it" guide (expandable)
 *  - A "Go to node" button that flashes the node on canvas
 *
 * The panel collapses to a summary bar so it never steals canvas space.
 */

import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CircleCheck,
  TriangleAlert,
  Lightbulb,
  ArrowRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { ValidationIssue } from "@/lib/flows/validate";
import { useFlowEditor } from "./flow-editor-state";

// ─────────────────────────────────────────────────────────────
// Human-friendly error guide lookup
// Maps raw message patterns → { title, guide }
// ─────────────────────────────────────────────────────────────
interface ErrorGuide {
  title: string;   // Short human title (replaces technical message)
  guide: string;   // Step-by-step plain English fix
}

function getGuide(message: string): ErrorGuide {
  // Button / row needs a next node
  if (/Button \d+ needs a next node/.test(message)) {
    const num = message.match(/Button (\d+)/)?.[1] ?? "?";
    return {
      title: `Button ${num} ka next step set nahi hai`,
      guide: `Button ${num} press karne ke baad flow kahan jayega yeh set karo:\n1. Is node ko click karo (List view mein)\n2. Button ${num} ke neeche "Next node" dropdown dikhega\n3. Wahan se koi next step select karo (jaise "Handoff to Agent" ya "End")\n4. Save karo`,
    };
  }
  if (/Row \d+ needs a next node/.test(message)) {
    const num = message.match(/Row (\d+)/)?.[1] ?? "?";
    return {
      title: `List Row ${num} ka next step set nahi hai`,
      guide: `Row ${num} select karne ke baad flow kahan jayega yeh batao:\n1. Is node ko List view mein kholo\n2. Row ${num} ke "Next node" field mein koi node select karo\n3. Save karo`,
    };
  }

  // Unreachable node
  if (/is unreachable from the entry node/.test(message)) {
    const nodeKey = message.match(/Node "([^"]+)"/)?.[1] ?? "node";
    return {
      title: `"${nodeKey}" node flow se connected nahi hai`,
      guide: `Yeh node canvas pe hai lekin koi bhi path isse reach nahi karta. Fix:\n1. Canvas mein koi doosra node dhundho jo is node se pehle aata ho\n2. Uss node ka "Next step" yahan set karo\nYA agar yeh node zaruri nahi hai toh delete kar do`,
    };
  }

  // No entry node
  if (/Pick an entry node/.test(message)) {
    return {
      title: "Flow ka starting point set nahi hai",
      guide: `Flow start kahan se hoga yeh batana zaroori hai:\n1. List view mein jayein\n2. Sabse upar "Entry Node" ka option dikhega\n3. Wahan "Start" ya pehla node select karo\n4. Save karo`,
    };
  }

  // Start node has no next
  if (/Start node must point/.test(message)) {
    return {
      title: "Start node ke baad koi step nahi hai",
      guide: `Start node ek gateway hai — isko agla step batana zaroori hai:\n1. Canvas ya List mein START node click karo\n2. "Next node" dropdown mein pehla real step select karo (e.g. "Welcome" message)\n3. Save karo`,
    };
  }

  // Send-buttons needs text body
  if (/Send-buttons node needs a text body/.test(message)) {
    return {
      title: "Buttons ke upar message text nahi likha",
      guide: `WhatsApp buttons ke saath ek message bhi bhejana zaroori hai:\n1. Is "Send Buttons" node ko click karo\n2. "Message text" field mein koi text likho (e.g. "Aap kya dekhna chahenge?")\n3. Save karo`,
    };
  }

  // Send-message needs text
  if (/Send-message node needs a text body/.test(message)) {
    return {
      title: "Message node mein koi text nahi hai",
      guide: `Yeh node message bhejne ka hai lekin message khali hai:\n1. Is node ko click karo\n2. "Message" field mein customer ko bhejne wala text likho\n3. Save karo`,
    };
  }

  // Send-media needs file
  if (/Send-media node needs a file/.test(message)) {
    return {
      title: "Media node mein koi file upload nahi hai",
      guide: `Image/Video/Document bhejne ke liye file chahiye:\n1. Is node ko click karo\n2. "Upload file" button se apni file upload karo\n3. Save karo`,
    };
  }

  // Send-list needs text
  if (/Send-list node needs a text body/.test(message)) {
    return {
      title: "List node mein message text nahi hai",
      guide: `List message ke upar ek description text hona chahiye:\n1. Is node ko click karo\n2. "Message text" field mein koi text type karo\n3. Save karo`,
    };
  }

  // Collect-input needs prompt
  if (/Collect-input needs a prompt/.test(message)) {
    return {
      title: "Customer se question nahi pucha gaya",
      guide: `Yeh node customer ka jawab collect karta hai — pehle question batao:\n1. Is node ko click karo\n2. "Prompt / Question" field mein likho jo customer ko poochna hai\n3. Save karo`,
    };
  }

  // Condition needs branches
  if (/Condition needs a node for the "true" branch/.test(message)) {
    return {
      title: `"Haan/True" wale case ka next step missing hai`,
      guide: `Condition true hone pe kahan jayega yeh set karo:\n1. Is Condition node ko click karo\n2. "If True → next node" mein koi node select karo\n3. Save karo`,
    };
  }
  if (/Condition needs a node for the "false" branch/.test(message)) {
    return {
      title: `"Nahi/False" wale case ka next step missing hai`,
      guide: `Condition false hone pe kahan jayega yeh set karo:\n1. Is Condition node ko click karo\n2. "If False → next node" mein koi node select karo\n3. Save karo`,
    };
  }

  // Keyword trigger
  if (/Keyword triggers need at least one keyword/.test(message)) {
    return {
      title: "Trigger keyword set nahi hai",
      guide: `Yeh flow tab start hoga jab customer koi keyword type kare — wo keyword batao:\n1. List view mein jayein → Trigger section\n2. "Keywords" field mein keyword add karo (e.g. "Hi", "Hello", "Menu")\n3. Save karo`,
    };
  }

  // No nodes
  if (/at least one node/.test(message)) {
    return {
      title: "Flow mein koi node nahi hai",
      guide: `Flow khali hai. Shuru karo:\n1. Canvas mein "+ Add node" button click karo\n2. "Start" node add karo\n3. Phir baaki steps add karo`,
    };
  }

  // Button needs a title
  if (/Button \d+ needs a title/.test(message)) {
    const num = message.match(/Button (\d+)/)?.[1] ?? "?";
    return {
      title: `Button ${num} ka naam missing hai`,
      guide: `WhatsApp button pe jo text dikhega wo likhna zaroori hai:\n1. Is node ko click karo\n2. Button ${num} ke "Title" field mein naam likho (max 20 characters)\n3. Save karo`,
    };
  }

  // Button title too long
  if (/title is over .* chars/.test(message)) {
    return {
      title: "Button ka naam bahut lamba hai",
      guide: `WhatsApp sirf 20 characters allow karta hai button title mein:\n1. Is node ko click karo\n2. Button ka naam chhota karo (max 20 characters)\n3. Save karo`,
    };
  }

  // Points to non-existent node
  if (/points to non-existent node/.test(message)) {
    const target = message.match(/node "([^"]+)"/)?.[1] ?? "?";
    return {
      title: `"${target}" naam ka node exist nahi karta`,
      guide: `Koi step aisa node point kar raha hai jo delete ho chuka hai:\n1. Is node ko click karo\n2. "Next node" dropdown mein sahi node select karo\n3. Save karo`,
    };
  }

  // Fallback — return the original message
  return {
    title: message,
    guide: "Is node ko click karke List view mein kholo aur missing information fill karo.",
  };
}

// ─────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────
export function ValidationPanel() {
  const { issues, requestFlash } = useFlowEditor();
  const [expanded, setExpanded] = useState(false);

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  // All clear
  if (issues.length === 0) {
    return (
      <div className="flex items-center gap-2.5 rounded-lg border border-emerald-600/30 bg-emerald-500/5 px-4 py-2.5 text-sm font-medium text-emerald-300">
        <CircleCheck className="h-4 w-4 shrink-0 text-emerald-400" />
        <span>Sab theek hai — flow activate karne ke liye tayar hai ✅</span>
      </div>
    );
  }

  const borderColor = errors.length > 0 ? "border-red-500/30" : "border-amber-500/30";
  const bgColor     = errors.length > 0 ? "bg-red-500/5"      : "bg-amber-500/5";

  return (
    <div className={cn("rounded-xl border overflow-hidden", borderColor, bgColor)}>
      {/* ── Summary bar ─────────────────────────────────────── */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/5 focus-visible:outline-none"
        aria-expanded={expanded}
      >
        {errors.length > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/20 px-2.5 py-1 text-[11px] font-bold text-red-300 ring-1 ring-red-500/25">
            <CircleAlert className="h-3 w-3" />
            {errors.length} Error{errors.length !== 1 ? "s" : ""}
          </span>
        )}
        {warnings.length > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-2.5 py-1 text-[11px] font-bold text-amber-300 ring-1 ring-amber-500/25">
            <TriangleAlert className="h-3 w-3" />
            {warnings.length} Warning{warnings.length !== 1 ? "s" : ""}
          </span>
        )}
        <span className="text-xs text-muted-foreground">
          {errors.length > 0
            ? `Activate karne se pehle ${errors.length} error${errors.length !== 1 ? "s" : ""} fix karo — neeche dekho`
            : "Warnings hain lekin activate ho sakta hai"}
        </span>
        <span className="ml-auto shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-white/10">
          {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </span>
      </button>

      {/* ── Expanded issue list ──────────────────────────────── */}
      {expanded && (
        <div className="border-t border-white/5">
          <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto p-3">
            {/* Errors first */}
            {errors.length > 0 && (
              <p className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-widest text-red-400/70">
                Errors — Fix karna zaroori hai
              </p>
            )}
            {errors.map((i, ix) => (
              <GuidedIssueLine
                key={`e-${ix}`}
                issue={i}
                onJump={requestFlash}
              />
            ))}

            {/* Warnings */}
            {warnings.length > 0 && (
              <p className="mb-1 mt-2 px-1 text-[10px] font-semibold uppercase tracking-widest text-amber-400/70">
                Warnings — Optional but recommended
              </p>
            )}
            {warnings.map((i, ix) => (
              <GuidedIssueLine
                key={`w-${ix}`}
                issue={i}
                onJump={requestFlash}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Single issue card with expandable guide
// ─────────────────────────────────────────────────────────────
function GuidedIssueLine({
  issue,
  onJump,
}: {
  issue: ValidationIssue;
  onJump?: (key: string) => void;
}) {
  const [guideOpen, setGuideOpen] = useState(false);
  const isError = issue.severity === "error";
  const { title, guide } = getGuide(issue.message);

  const borderColor   = isError ? "border-red-500/20"   : "border-amber-500/20";
  const bgHover       = isError ? "hover:bg-red-500/5"  : "hover:bg-amber-500/5";
  const iconColor     = isError ? "text-red-400"         : "text-amber-400";
  const titleColor    = isError ? "text-red-200"         : "text-amber-200";

  return (
    <div className={cn("rounded-lg border bg-white/[0.02] transition-colors", borderColor, bgHover)}>
      {/* Issue header row */}
      <div className="flex items-start gap-2.5 p-3">
        {/* Severity icon */}
        {isError ? (
          <CircleAlert className={cn("mt-0.5 h-4 w-4 shrink-0", iconColor)} />
        ) : (
          <TriangleAlert className={cn("mt-0.5 h-4 w-4 shrink-0", iconColor)} />
        )}

        {/* Title + node chip */}
        <div className="min-w-0 flex-1">
          {issue.node_key && (
            <code className="mb-1 block w-fit rounded bg-muted px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
              {issue.node_key}
            </code>
          )}
          <p className={cn("text-[13px] font-medium leading-snug", titleColor)}>
            {title}
          </p>
        </div>

        {/* Action buttons */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Jump to node button */}
          {issue.node_key && onJump && (
            <button
              type="button"
              onClick={() => onJump(issue.node_key!)}
              title="Canvas mein is node par jayein"
              className="inline-flex items-center gap-1 rounded-md bg-white/5 px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
            >
              <ArrowRight className="h-3 w-3" />
              Go
            </button>
          )}
          {/* How to fix toggle */}
          <button
            type="button"
            onClick={() => setGuideOpen((v) => !v)}
            title="Kaise fix karein?"
            className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-1 text-[11px] text-primary/80 transition-colors hover:bg-primary/20 hover:text-primary"
          >
            <Lightbulb className="h-3 w-3" />
            {guideOpen ? "Hide" : "Fix karo"}
          </button>
        </div>
      </div>

      {/* Expandable step-by-step guide */}
      {guideOpen && (
        <div className="mx-3 mb-3 rounded-lg border border-primary/20 bg-primary/5 p-3">
          <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-primary/60">
            <Lightbulb className="h-3 w-3" />
            Kaise fix karein
          </p>
          <pre className="whitespace-pre-wrap font-sans text-[12.5px] leading-relaxed text-foreground/80">
            {guide}
          </pre>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Re-exported for list-view / trigger panel inline use
// ─────────────────────────────────────────────────────────────
export function IssueLine({
  issue,
  onJump,
}: {
  issue: ValidationIssue;
  onJump?: (key: string) => void;
}) {
  return <GuidedIssueLine issue={issue} onJump={onJump} />;
}
