import React from "react";

function renderInlineMarkdown(text: string): React.ReactNode {
  const parts = text.split(
    /(\[[^\]]+\]\(https?:\/\/[^)]+\)|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g
  );
  return parts.map((part, i) => {
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={i}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline decoration-white/30 underline-offset-2 hover:text-primary"
        >
          {linkMatch[1]}
        </a>
      );
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-primary">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={i} className="italic text-primary">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={i}
          className="rounded bg-[var(--color-background-muted)] px-1.5 py-0.5 font-mono text-xs text-primary"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export function renderFormattedText(text: string): React.ReactNode {
  return text.split("\n").map((line, lineIdx) => {
    const trimmed = line.trim();
    if (trimmed === "") return <div key={lineIdx} className="h-2" />;
    if (trimmed.startsWith("### ")) {
      return (
        <h3 key={lineIdx} className="mt-2 text-sm font-semibold text-primary">
          {renderInlineMarkdown(trimmed.slice(4))}
        </h3>
      );
    }
    if (trimmed.startsWith("## ")) {
      return (
        <h2 key={lineIdx} className="mt-2 text-sm font-bold text-primary">
          {renderInlineMarkdown(trimmed.slice(3))}
        </h2>
      );
    }
    if (trimmed.startsWith("# ")) {
      return (
        <h1 key={lineIdx} className="mt-1 text-base font-bold text-primary">
          {renderInlineMarkdown(trimmed.slice(2))}
        </h1>
      );
    }
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      return (
        <div key={lineIdx} className="flex gap-2 pl-1">
          <span className="text-primary">•</span>
          <span className="flex-1">{renderInlineMarkdown(trimmed.slice(2))}</span>
        </div>
      );
    }
    const numbered = trimmed.match(/^(\d{1,3}[.)])\s+(.*)$/);
    if (numbered) {
      return (
        <div key={lineIdx} className="flex gap-2 pl-1">
          <span className="text-secondary">{numbered[1]}</span>
          <span className="flex-1">{renderInlineMarkdown(numbered[2])}</span>
        </div>
      );
    }
    return <div key={lineIdx}>{renderInlineMarkdown(line)}</div>;
  });
}
