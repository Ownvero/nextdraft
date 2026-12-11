export const exportResolutions = {
  "4k": { width: 3840, height: 2160 },
  "1440p": { width: 2560, height: 1440 },
  "1080p": { width: 1920, height: 1080 },
  "720p": { width: 1280, height: 720 },
  "480p": { width: 854, height: 480 },
} as const;

export type ExportResolution = keyof typeof exportResolutions;
export type ExportDimensions = { width: number; height: number };
export const defaultExportResolution: ExportResolution = "4k";

export function isExportResolution(value: unknown): value is ExportResolution {
  return typeof value === "string" && Object.hasOwn(exportResolutions, value);
}

export function requestedExportResolution(brief: string): ExportResolution | undefined {
  const resolution = "(4k|2160p|1440p|1080p|720p|480p|[0-9]{3,4}[ \t]*[x×][ \t]*[0-9]{3,4})";
  const standalone = brief.trim().match(new RegExp(`^${resolution}(?:[ \t]+please)?[.!]?$`, "i"));
  const targets = new RegExp(
    `\\b(?:export|render|output|deliver|resolution|finish|make it|give me)\\b(?:[ \t]+[\\w-]+){0,5}[ \t:=]*\\b${resolution}\\b(?![ \t]+(?:source|footage|clip|input)\\b)|\\b${resolution}[ \t]+(?:export|output|master|render)\\b`,
    "gi",
  );
  const last = [...brief.matchAll(targets)].at(-1);
  const label = (standalone?.[1] ?? last?.slice(1).find(Boolean))?.toLowerCase();
  if (label === "2160p") return "4k";
  if (isExportResolution(label)) return label;
  const dimensions = label?.match(/^(\d+)\s*[x×]\s*(\d+)$/);
  if (!dimensions) return;
  const [, width, height] = dimensions.map(Number);
  return (Object.keys(exportResolutions) as ExportResolution[]).find((preset) =>
    exportCanvasOptions(preset).some((canvas) => canvas.width === width && canvas.height === height)
  );
}

export function exportCanvasOptions(preset: ExportResolution): ExportDimensions[] {
  const { width, height } = exportResolutions[preset];
  return [
    { width, height },
    { width: height, height: width },
    { width: height, height },
  ];
}

export function selectExportCanvas(
  preset: ExportResolution,
  source: ExportDimensions,
  vertical: boolean,
): ExportDimensions {
  const [landscape, portrait, square] = exportCanvasOptions(preset);
  if (vertical || source.height > source.width) return portrait;
  return source.height === source.width ? square : landscape;
}
