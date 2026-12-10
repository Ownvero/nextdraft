import type { AgentRole } from "./types";

type ChatIntent =
  | { action: "chat"; role: AgentRole }
  | { action: "create" | "revise" | "retry"; role: "editor" };

const MENTIONED_ROLES: Partial<Record<string, AgentRole>> = {
  director: "chief",
  chief: "chief",
  cutter: "editor",
  editor: "editor",
  outreach: "outreach",
  scout: "researcher",
  research: "researcher",
  script: "scriptwriter",
  scriptwriter: "scriptwriter",
};

const RETRY = /^(?:retry|restart)\s+(?:it|(?:the|this)\s+(?:edit|video|render))\b/i;
const REVIEW_CONTEXT = /\b(?:for (?:the|these|my) (?:changes|revisions|edit notes)|(?:revision|edit(?:ing)?|rough[ -]cut) (?:feedback|notes)|the (?:intro|outro|opening|ending|cut|rough cut|edit|pacing|captions|subtitles|voiceover|audio|sound|footage|screen recording|zoom|transitions?)|(?:you|you've|you’ve) (?:cut|removed|missed|left out|skipped|forgot|zoomed)|too (?:many|much|little|long|short|loud|quiet)|\d{1,2}:\d{2})\b/i;
const EDIT_REQUEST = /\b(?:apply|revise|re-edit|re-render|recut|render again|redo|remake|trim|cut (?:it )?(?:out|down)|crop|zoom(?:ing)?|reframe|take (?:it )?out|(?:bring|put) (?:it )?back|restore|remove|replace|move|show|keep|shorten|extend|fix|change|add|include|less|more)\b/i;
const EDIT_SUBJECT = /\b(?:video|edit|cut|clip|scene|shot|footage|screen|intro|outro|opening|ending|zoom|caption|subtitle|voiceover|audio|music|visual|transition|b-roll|mistake|bit|app|software|facecam)s?\b/i;
const REFERS_TO_VIDEO_CONTENT = /\b(?:(?:in|from|into|out of) (?:the|this|my) (?:video|cut|edit|intro|outro|screen recording)|(?:the|that) (?:bit|clip|scene|part) where|on screen|at \d{1,2}:\d{2})\b/i;
const DIRECT_OUTREACH = /^(?:(?:draft|write|create|send|prepare|help me (?:draft|write|pitch))\s+(?:me\s+)?(?:(?:an?|the|my|outreach)\s+)?(?:[\w-]+\s+){0,4}(?:pitch|outreach email|sponsor proposal|brand deal email|partnership email)\b|(?:find|look for|check|search|review|follow up on|respond to|reply to)\b[^.!?\n]{0,90}\b(?:sponsors?|sponsorships?|brand deals?|brand partnerships?|outreach leads?|inbox)\b|pitch\s+(?!in\b))/i;
const DIRECT_SCRIPT = /^(?:write|draft|outline|rewrite|revise|update|edit|create|brainstorm)\s+(?:me\s+)?(?:\w+\s+){0,4}(?:scripts?|hooks?|video ideas?)\b/i;
const DIRECT_RESEARCH = /^(?:research|find|look up|compare)\b[^.!?\n]{0,85}\b(?:trends?|competitors?|outliers?|creators?|formats?|ideas?)\b/i;

export function routeProjectChat(params: {
  prompt: string;
  role?: AgentRole;
  hasProjectVideo: boolean;
  hasFootage?: boolean;
  hasReference?: boolean;
}): ChatIntent {
  const { prompt, role, hasProjectVideo, hasFootage, hasReference } = params;
  // Only an address at the start of a message selects an agent. Handles and
  // agent names inside a brief are part of the content.
  const mention = prompt.match(/^@([a-z]+)(?=[\s,:]|$)/i);
  const name = mention?.[1].toLowerCase();
  const addressedRole = name && Object.hasOwn(MENTIONED_ROLES, name)
    ? MENTIONED_ROLES[name] : undefined;
  const explicitRole = role && role !== "chief" ? role : addressedRole;
  const request = (addressedRole && mention ? prompt.slice(mention[0].length) : prompt)
    .replace(/^[\s,:]*(?:(?:can|could|would) you\s+)?(?:please\s+)?/i, "");

  if (hasFootage) return { action: "create", role: "editor" };
  if (explicitRole && explicitRole !== "editor") return { action: "chat", role: explicitRole };

  const hasReviewContext = REVIEW_CONTEXT.test(request);
  const isQuestion =
    /^(?:why|what|when|where|who|how|did|do|is|are|has|have|was|were|will|check (?:if|whether)|tell me|explain|show me (?:what|where|the (?:latest|current|final) (?:video|cut|render)))\b/i.test(request) ||
    (/\?$/.test(request) && !hasReviewContext &&
      !/^(?:revise|re-edit|redo|remake|re-render|render|keep|show|remove|cut|trim|crop|zoom|fix|change|add|move|replace|bring|put|include|make|use|swap|speed|slow|retry|restart)\b/i.test(request));
  const explicitlyNewVideo = /^(?:create|start|make|edit|render)\s+(?:me\s+)?(?:a\s+)?(?:new|another|separate)\s+(?:video|edit|cut)\b/i.test(request);
  const outreachRequest = DIRECT_OUTREACH.test(request) &&
    !(hasProjectVideo && REFERS_TO_VIDEO_CONTENT.test(request));

  if (hasProjectVideo && !isQuestion) {
    if (RETRY.test(request) && !hasReference) return { action: "retry", role: "editor" };
    if (explicitlyNewVideo) return { action: "create", role: "editor" };
    const isVideoFeedback =
      hasReviewContext ||
      /^(?:re-?render|render v\d+|revise|recut)\b/i.test(request) ||
      /^(?:make (?:it|this) (?:snappier|punchier|shorter|longer|quieter|louder|less rushed)|fix it)\b/i.test(request) ||
      (EDIT_REQUEST.test(request) && EDIT_SUBJECT.test(request));
    // A direct request about a script or research can still use those agents
    // inside a video project. A mention of those topics in a note cannot.
    if (outreachRequest) return { action: "chat", role: "outreach" };
    if (DIRECT_SCRIPT.test(request) && !REFERS_TO_VIDEO_CONTENT.test(request)) {
      return { action: "chat", role: "scriptwriter" };
    }
    if (isVideoFeedback || hasReference) return { action: "revise", role: "editor" };
    if (DIRECT_RESEARCH.test(request)) return { action: "chat", role: "researcher" };
  }

  if (hasReference && !hasProjectVideo) return { action: "create", role: "editor" };
  if (explicitRole === "editor") {
    return !hasProjectVideo && /\b(?:edit|render|create|make|replicate|clone|animate|intro|reel|short|video|hyperframes)\b/i.test(request) && !isQuestion
      ? { action: "create", role: "editor" }
      : { action: "chat", role: "editor" };
  }
  if (outreachRequest) return { action: "chat", role: "outreach" };
  if (hasProjectVideo) return { action: "chat", role: "chief" };
  if (/\b(?:script|scripts|hook|hooks|caption|captions|write a video)\b/i.test(request)) {
    return { action: "chat", role: "scriptwriter" };
  }
  if (/\b(?:premiere|ffmpeg|rough cut|b-roll|edit this video|edit my video)\b/i.test(request)) {
    return { action: "chat", role: "editor" };
  }
  if (/\b(?:research|trend|trends|competitor|competitors|outlier|outliers)\b/i.test(request)) {
    return { action: "chat", role: "researcher" };
  }
  return { action: "chat", role: "chief" };
}
