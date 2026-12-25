import type { AgentRole } from "./types";

type ChatIntent =
  | { action: "chat"; role: AgentRole }
  | { action: "create" | "retry"; role: "editor" }
  | { action: "revise"; role: "editor"; handoffFromDirector: boolean };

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
// Words that name a piece of the video. "Trim the sponsor segment" is an edit, however much it sounds like a brand deal.
const VIDEO_PART = /\b(?:section|segment|part|bit|clip|scene|shot|mention|logo|intro|outro|opening|ending|voice(?:over)?|audio|music|zoom|captions?|subtitles?|jump cuts?|pacing|on screen|b-roll)\b/i;
const BUSINESS_TARGET = /\b(?:e-?mails?|inbox|proposal|dms?|invoice|contract|repl(?:y|ies) from)\b/i;
const WRITE_TO_BRAND = /^(?:draft|write|create|send|prepare|help me (?:draft|write|pitch))\s+(?:me\s+)?(?:(?:an?|the|my|outreach)\s+)?(?:[\w-]+\s+){0,4}(?:pitch|outreach email|sponsor proposal|brand deal email|partnership email)\b/i;
const FIND_BRANDS = /^(?:find|look for|check|search|review|follow up on|respond to|reply to)\b[^.!?\n]{0,90}\b(?:sponsors?|sponsorships?|brand deals?|brand partnerships?|outreach leads?|inbox)\b/i;
const PITCH_BRAND = /^pitch\s+(?:to\s+)?(?!(?:me|us|in|it|this|that|the|up|down|an?|my|our|your|some|more|new|\w+ (?:ideas?|hooks?|angles?|titles?|videos?))\b)[\w&.'’-]+\b|^pitch\b[^.!?\n]{0,60}\b(?:to\s+(?!match|sound|be\b)[\w&.'’-]+|brands?|sponsors?|compan(?:y|ies)|agenc(?:y|ies))\b/i;
const DIRECT_SCRIPT = /^(?:write|draft|outline|rewrite|revise|update|edit|create|generate|give me)\s+(?:me\s+)?(?:[\w-]+\s+){0,5}(?:scripts?|hooks?|video ideas?)\b/i;
// Thinking out loud. Rendering or handing off here would end the conversation the creator is trying to have.
const DELIBERATING = /^(?:(?:so|ok(?:ay)?|hmm+|honestly|actually|well|right|and|but)[\s,]+)*(?:i(?:['’]m| am| was|['’]ve been| have been)\s+(?:(?:just|still|also|really|kind of|sort of|now|a bit)\s+)*(?:wondering|thinking|considering|debating|torn|unsure|not (?:\w+ )?sure|worried|toying|in two minds)|i (?:wonder|don['’]t know|do not know|keep (?:thinking|wondering|going back))|let(?:['’]s| us) (?:discuss|talk|think|chat|brainstorm|explore|figure)|what if|what about if|suppose|(?:shall|should|could|can) we (?:discuss|talk|think|brainstorm)|help me (?:think|decide|figure|choose|understand|work out)|brainstorm|do you (?:think|reckon|agree)|your (?:thoughts|opinion|take))\b/i;
const NOT_YET = /\b(?:(?:don['’]t|do not|please don['’]t|not going to|no need to)\s+(?:edit|render|re-?render|change|touch|cut|start|do|apply|make)\b[^.!?\n]{0,25}\byet|before (?:you|we|i|cutter) (?:change|edit|touch|render|start|cut|make|do|redo|re-?render)s?\b|(?:talk|think|chat) (?:it|this|that|me|us) (?:through|over)|just (?:talking|thinking|discussing)|discuss (?:it|this) first|hold off)\b/i;
// "Everyone is chasing trends" is an opinion. "Trending AI tools" is a request.
const STATEMENT = /^(?:(?:so|and|but|honestly|maybe|ok(?:ay)?)[\s,]+)*(?:(?:i|i['’]\w+|my|we|we['’]\w+|our|everyone|everybody|people|it|it['’]s|that|that['’]s|this|there|they)\b|(?:\w+\s+){1,4}(?:is|are|was|were|feels?|seems?|sounds?|keeps?|does|do|don['’]t|doesn['’]t|isn['’]t|aren['’]t|didn['’]t|matters?|works?)\b)/i;
const CUT_COMMAND = /^(?:swap|cut|trim|crop|delete|remove|drop|mute|shorten|tighten|zoom)\b(?![^.!?\n]*\b(?:script|hooks?|titles?|description|list|leads?|notes?|memory|project)\b)/i;
const DIRECT_RESEARCH = /^(?:research|find|look up|compare)\b[^.!?\n]{0,85}\b(?:trends?|competitors?|outliers?|creators?|formats?|ideas?)\b/i;
const INFORMATION_REQUEST = /^(?:(?:why|what|when|where|who|how|did|do|does|is|are|has|have|was|were|will|can|could|would|should)\b|(?:tell me|explain|show me|describe|summarize|suggest|recommend|i wonder|i (?:just )?(?:need|want) to know|check (?:if|whether|that)|don['’]t|no need to)\b)/i;
const PLAN_REQUEST = /^(?:create|make|write|draft|give me|prepare|outline|generate)\b[^.!?\n]{0,95}\b(?:plan|checklist|instructions|guide|summary|report|notes|advice|suggestions)\b/i;
const ACTION_REQUEST = /^(?:apply|edit|revise|re-edit|redo|remake|re-render|recut|render|create|start|keep|show|remove|restore|cut|trim|crop|zoom|fix|change|add|move|replace|bring|put|include|make|use|swap|speed|slow|retry|restart)\b/i;

export function routeProjectChat(params: {
  prompt: string;
  strategyMode?: boolean;
  role?: AgentRole;
  hasProjectVideo: boolean;
  hasFootage?: boolean;
  hasReference?: boolean;
  /** Images or documents attached for an agent to read. */
  hasFiles?: boolean;
  /** The general conversation. An agent can be asked to look something up, but nothing is made here. */
  general?: boolean;
}): ChatIntent {
  if (params.strategyMode && !params.general) return { action: "chat", role: "chief" };
  const { prompt, role, hasProjectVideo, hasFootage, hasReference, hasFiles } = params;
  // Only an address at the start of a message selects an agent. Handles and
  // agent names inside a brief are part of the content.
  const mention = prompt.match(/^@([a-z]+)(?=[\s,:]|$)/i);
  const name = mention?.[1].toLowerCase();
  const addressedRole = name && Object.hasOwn(MENTIONED_ROLES, name)
    ? MENTIONED_ROLES[name] : undefined;
  const explicitRole = role && role !== "chief" ? role : addressedRole;
  if (params.general) {
    // Cutter works on a project's footage, and there is none here.
    return { action: "chat", role: addressedRole && addressedRole !== "editor" ? addressedRole : "chief" };
  }
  const request = (addressedRole && mention ? prompt.slice(mention[0].length) : prompt)
    .replace(/^[\s,:]*(?:please\s+)?(?:(?:can|could|would) you\s+)?(?:please\s+)?/i, "");

  const hasReviewContext = REVIEW_CONTEXT.test(request);
  const containsEditRequest = ACTION_REQUEST.test(request) ||
    /(?:[,;]|\b(?:and|so|then))\s*(?:(?:and|so|then)\s+)?(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:trim|remove|delete|add|cut|fix|shorten|tighten|move|replace|restore|keep|change|swap|re-?render|recut)\b/i.test(request);
  const isQuestion =
    INFORMATION_REQUEST.test(request) || PLAN_REQUEST.test(request) ||
    (request.endsWith("?") && !containsEditRequest);
  const explicitlyNewVideo = /^(?:create|start|make|edit|render)\s+(?:me\s+)?(?:a\s+)?(?:new|another|separate)\s+(?:video|edit|cut)\b/i.test(request);
  const aboutVideoPart = (VIDEO_PART.test(request) || REFERS_TO_VIDEO_CONTENT.test(request)) &&
    !BUSINESS_TARGET.test(request);
  const outreachRequest = !aboutVideoPart &&
    (WRITE_TO_BRAND.test(request) || FIND_BRANDS.test(request) || PITCH_BRAND.test(request));
  // "I'm not sure about the intro, trim it to five seconds" still ends in an instruction.
  const deliberating = NOT_YET.test(request) || (DELIBERATING.test(request) && !containsEditRequest);
  const directScriptRequest = DIRECT_SCRIPT.test(request) && !REFERS_TO_VIDEO_CONTENT.test(request);

  if (explicitRole && explicitRole !== "chief" && explicitRole !== "editor") {
    return { action: "chat", role: explicitRole };
  }
  if (deliberating && !hasFootage) return { action: "chat", role: explicitRole ?? "chief" };
  if (isQuestion) return { action: "chat", role: explicitRole ?? "chief" };

  if (explicitRole === "editor" && (outreachRequest || directScriptRequest || DIRECT_RESEARCH.test(request))) {
    return { action: "chat", role: "editor" };
  }
  if (explicitRole !== "chief" && explicitRole !== "editor") {
    if (outreachRequest) return { action: "chat", role: "outreach" };
    if (directScriptRequest) return { action: "chat", role: "scriptwriter" };
  }
  if (hasFootage) return { action: "create", role: "editor" };
  // Files alone are for an agent to read, not a render request.
  if (hasFiles && !hasReference) return { action: "chat", role: explicitRole ?? "chief" };
  if (hasProjectVideo) {
    if (RETRY.test(request) && !hasReference) return { action: "retry", role: "editor" };
    if (explicitlyNewVideo) return { action: "create", role: "editor" };
    const isVideoFeedback =
      hasReviewContext ||
      /^(?:re-?render|render v\d+|revise|recut)\b/i.test(request) ||
      /^(?:make (?:it|this) (?:snappier|punchier|shorter|longer|quieter|louder|less rushed)|fix it)\b/i.test(request) ||
      (EDIT_REQUEST.test(request) && EDIT_SUBJECT.test(request));
    // With a cut on the table, "cut the ad read" can only mean one thing.
    const editsVideoPart = !BUSINESS_TARGET.test(request) && (
      CUT_COMMAND.test(request) ||
      VIDEO_PART.test(request) && (
        containsEditRequest && !/^(?:create|start|make|use|include)\b/i.test(request) ||
        /^make\s+(?:the|my|this|that|every|all)\b/i.test(request) ||
        EDIT_REQUEST.test(request) ||
        /\b(?:tighten|cut|pitch|punch|speed|slow|tighter|shorter|longer|draft|reply|adding|removing)\b/i.test(request)
      ));
    if (isVideoFeedback || editsVideoPart || hasReference) {
      return { action: "revise", role: "editor", handoffFromDirector: explicitRole !== "editor" };
    }
    if (!explicitRole && DIRECT_RESEARCH.test(request)) return { action: "chat", role: "researcher" };
  }

  if (hasReference && !hasProjectVideo) return { action: "create", role: "editor" };
  if (explicitRole === "editor") {
    return !hasProjectVideo && /^(?:edit|render|create|make|replicate|clone|animate)\b/i.test(request) && /\b(?:edit|cut|clip|intro|reel|short|video|animation|hyperframes)\b/i.test(request)
      ? { action: "create", role: "editor" }
      : { action: "chat", role: "editor" };
  }
  if (hasProjectVideo || explicitRole === "chief") return { action: "chat", role: "chief" };
  // No cut to change yet, so this is a question for Cutter rather than a render.
  if (aboutVideoPart && EDIT_REQUEST.test(request) && !directScriptRequest && !STATEMENT.test(request) &&
      !/\b(?:scripts?|hooks?)\b/i.test(request)) {
    return { action: "chat", role: "editor" };
  }
  // Mentioning a topic is not asking for the specialist who covers it.
  if (STATEMENT.test(request)) return { action: "chat", role: "chief" };
  if (/\b(?:script|scripts|hook|hooks|caption|captions|write a video)\b/i.test(request)) {
    return { action: "chat", role: "scriptwriter" };
  }
  if (/\b(?:premiere|ffmpeg|rough cut|b-roll|edit this video|edit my video)\b/i.test(request)) {
    return { action: "chat", role: "editor" };
  }
  if (/\b(?:research|trend|trends|competitor|competitors|outlier|outliers|trending)\b/i.test(request)) {
    return { action: "chat", role: "researcher" };
  }
  return { action: "chat", role: "chief" };
}
