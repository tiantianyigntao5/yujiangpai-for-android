import type { AssetsManager } from "@gi-tcg/assets-manager";
import type { GameState } from "@gi-tcg/core";
import type { Translator } from "../i18n";
import {
  replayModeLabel,
  replayPhaseLabel,
  replayPlayerName,
  replayResultLabel,
  replayTitle,
} from "./format";
import type { ReplayParsed, ReplayRecord, ReplayStep } from "./types";
import { ArrayBufferTarget, Muxer } from "../vendor/mp4-muxer";

const VIDEO_WIDTH = 1280;
const VIDEO_HEIGHT = 720;
const VIDEO_FPS = 30;
const INTRO_MS = 2000;
const OUTRO_MS = 2200;
const STEP_FADE_MS = 180;

const C = {
  bg: "#080d12",
  tableA: "#0f3431",
  tableB: "#092020",
  panel: "rgba(5, 14, 16, 0.72)",
  panelStroke: "rgba(228, 195, 106, 0.25)",
  gold: "#e8c873",
  goldDim: "#b69a52",
  text: "#f6f1e4",
  muted: "#b7b09e",
  line: "rgba(246, 241, 228, 0.12)",
  p0: "#63cfc9",
  p1: "#e19a72",
  hp: "#d65a5a",
  energy: "#edc34f",
  danger: "#ef7a74",
};

export interface ReplayVideoProgress {
  stage: "preparing" | "recording";
  current: number;
  total: number;
}

export interface ReplayVideoOptions {
  record: ReplayRecord;
  parsed: ReplayParsed;
  steps: ReplayStep[];
  assets: AssetsManager;
  t: Translator;
  locale: string;
  viewerWho: 0 | 1;
  stepDurationMs: number;
  keyStepsOnly: boolean;
  format?: ReplayVideoFormatInfo | null;
  canvas: HTMLCanvasElement;
  onProgress?: (progress: ReplayVideoProgress) => void;
  signal?: AbortSignal;
}

export type ReplayVideoMode = "webcodecs" | "mediarecorder";

export interface ReplayVideoFormatInfo {
  mode: ReplayVideoMode;
  format: "mp4" | "webm";
  mime: string;
}

export interface ReplayVideoResult {
  blob: Blob;
  filename: string;
  mime: string;
  format: "mp4" | "webm";
  mode: ReplayVideoMode;
  durationMs: number;
  steps: number;
}

type Player = GameState["players"][number];
type Character = Player["characters"][number];
type Entity = Player["supports"][number];

type Scene = {
  ctx: CanvasRenderingContext2D;
  options: ReplayVideoOptions;
  steps: ReplayStep[];
  assets: AssetsManager;
  t: Translator;
  playerNames: [string, string];
  images: Map<number, HTMLImageElement>;
  title: string;
  mode: string;
  result: string;
  date: string;
};

function abortError(): Error {
  try {
    return new DOMException("Video export aborted", "AbortError");
  } catch {
    return new Error("Video export aborted");
  }
}

function ensureNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw abortError();
  }
}

export function selectReplayVideoMime(): string | null {
  if (
    typeof MediaRecorder === "undefined" ||
    typeof HTMLCanvasElement === "undefined" ||
    typeof HTMLCanvasElement.prototype.captureStream !== "function"
  ) {
    return null;
  }
  const candidates = [
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4;codecs=avc1.42001f",
    "video/mp4;codecs=avc1",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Try the next container/codec pair.
    }
  }
  return null;
}

const WEBCODECS_CONFIG = {
  codec: "avc1.42001f",
  width: VIDEO_WIDTH,
  height: VIDEO_HEIGHT,
  bitrate: 2_500_000,
  framerate: VIDEO_FPS,
  avc: { format: "avc" as const },
};

export async function detectReplayVideoFormat(): Promise<ReplayVideoFormatInfo | null> {
  if (typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined") {
    try {
      const supported = await VideoEncoder.isConfigSupported(WEBCODECS_CONFIG);
      if (supported.supported) {
        return { mode: "webcodecs", format: "mp4", mime: "video/mp4" };
      }
    } catch {
      // Fall through to MediaRecorder.
    }
  }
  const mime = selectReplayVideoMime();
  if (!mime) {
    return null;
  }
  return {
    mode: "mediarecorder",
    format: mime.startsWith("video/mp4") ? "mp4" : "webm",
    mime,
  };
}

export function replayVideoFormatLabel(
  info: ReplayVideoFormatInfo | null,
  t: Translator,
): string {
  if (!info) {
    return t("replayVideoUnsupported");
  }
  return info.format === "mp4"
    ? t("replayVideoFormatMp4")
    : t("replayVideoFormatWebm");
}

function isKeyStep(
  step: ReplayStep,
  previous: ReplayStep | undefined,
): boolean {
  if (!previous) {
    return true;
  }
  return (
    step.visible ||
    step.round !== previous.round ||
    step.phase !== previous.phase
  );
}

export function getReplayVideoSteps(
  steps: ReplayStep[],
  keyStepsOnly: boolean,
): ReplayStep[] {
  if (!keyStepsOnly) {
    return steps;
  }
  return steps.filter((step, index) => isKeyStep(step, steps[index - 1]));
}

export function estimateReplayVideoMs(
  steps: ReplayStep[],
  keyStepsOnly: boolean,
  stepDurationMs: number,
): number {
  return (
    INTRO_MS +
    getReplayVideoSteps(steps, keyStepsOnly).length * stepDurationMs +
    OUTRO_MS
  );
}

function videoFormat(mime: string): "mp4" | "webm" {
  return mime.startsWith("video/mp4") ? "mp4" : "webm";
}

async function prefetchCharacterImages(
  scene: Scene,
  onProgress: (progress: ReplayVideoProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  const ids = new Set<number>();
  const first = scene.options.parsed.entries[0]?.state;
  if (first) {
    for (const player of first.players) {
      for (const character of player.characters) {
        ids.add(character.definition.id);
      }
    }
  }
  let current = 0;
  onProgress({ stage: "preparing", current, total: ids.size });
  for (const id of ids) {
    ensureNotAborted(signal);
    try {
      const url = await scene.assets.getImageUrl(id, { thumbnail: true });
      const image = new Image();
      image.decoding = "async";
      image.crossOrigin = "anonymous";
      image.src = url;
      await image.decode();
      scene.images.set(id, image);
    } catch (error) {
      console.warn(`Could not load replay character image ${id}`, error);
    }
    current++;
    onProgress({ stage: "preparing", current, total: ids.size });
  }
}

function font(size: number, weight = 500): string {
  return `${weight} ${size}px "Noto Sans SC", "Noto Sans CJK SC", "Microsoft YaHei", "PingFang SC", sans-serif`;
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (!text) {
    return "";
  }
  if (ctx.measureText(text).width <= maxWidth) {
    return text;
  }
  let value = text;
  while (value.length > 1 && ctx.measureText(`${value}…`).width > maxWidth) {
    value = value.slice(0, -1);
  }
  return `${value}…`;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

function fillRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string | CanvasGradient | CanvasPattern,
): void {
  roundRectPath(ctx, x, y, width, height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokeRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  stroke: string,
  lineWidth = 1,
): void {
  roundRectPath(ctx, x, y, width, height, radius);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function drawVerticalScrim(ctx: CanvasRenderingContext2D): void {
  const gradient = ctx.createLinearGradient(0, 0, 0, VIDEO_HEIGHT);
  gradient.addColorStop(0, "#0b1419");
  gradient.addColorStop(0.5, "#071014");
  gradient.addColorStop(1, "#050a0e");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);

  const glow = ctx.createRadialGradient(
    VIDEO_WIDTH * 0.5,
    380,
    30,
    VIDEO_WIDTH * 0.5,
    380,
    680,
  );
  glow.addColorStop(0, "rgba(40, 120, 108, 0.28)");
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
}

function drawTable(ctx: CanvasRenderingContext2D): void {
  const gradient = ctx.createLinearGradient(20, 70, 1260, 660);
  gradient.addColorStop(0, C.tableA);
  gradient.addColorStop(0.55, "#0c2a28");
  gradient.addColorStop(1, C.tableB);
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  fillRoundRect(ctx, 22, 68, 1236, 632, 30, gradient);
  ctx.restore();
  roundRectPath(ctx, 22, 68, 1236, 632, 30);
  ctx.strokeStyle = C.panelStroke;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  roundRectPath(ctx, 30, 76, 1220, 616, 24);
  ctx.clip();
  ctx.strokeStyle = "rgba(232, 200, 115, 0.045)";
  ctx.lineWidth = 1;
  for (let x = -200; x < 1500; x += 44) {
    ctx.beginPath();
    ctx.moveTo(x, 70);
    ctx.lineTo(x + 360, 710);
    ctx.stroke();
  }
  ctx.restore();
}

function playerColor(who: 0 | 1): string {
  return who === 0 ? C.p0 : C.p1;
}

function auraColor(aura: number): string | null {
  switch (aura) {
    case 1:
      return "#8fd8ed";
    case 2:
      return "#5ba9e8";
    case 3:
      return "#ef8963";
    case 4:
      return "#b48ae8";
    case 7:
      return "#8fc96d";
    case 113:
      return "#8fd8ed";
    default:
      return null;
  }
}

function drawChip(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string,
  color: string,
  maxWidth: number,
  size = 14,
): number {
  ctx.font = font(size, 600);
  const label = fitText(ctx, text, maxWidth - 20);
  const width = Math.min(
    maxWidth,
    Math.max(34, ctx.measureText(label).width + 20),
  );
  fillRoundRect(ctx, x, y, width, size + 12, (size + 12) / 2, fill);
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + 10, y + (size + 12) / 2 + 1);
  return width;
}

function drawBrand(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.font = font(26, 700);
  ctx.fillStyle = C.gold;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("雨酱牌", x, y);
}

function drawTopBar(
  scene: Scene,
  state: GameState,
  step: ReplayStep,
  current: number,
  total: number,
): void {
  const { ctx, t, playerNames } = scene;
  ctx.save();
  ctx.fillStyle = "rgba(4, 9, 12, 0.25)";
  ctx.fillRect(0, 0, VIDEO_WIDTH, 64);

  drawBrand(ctx, 34, 32);
  ctx.fillStyle = C.line;
  ctx.fillRect(139, 19, 1, 26);
  ctx.font = font(20, 600);
  ctx.fillStyle = C.text;
  ctx.fillText(t("replayPageTitle"), 156, 33);

  ctx.font = font(16, 600);
  ctx.fillStyle = C.gold;
  ctx.textAlign = "center";
  const title = fitText(ctx, scene.title, 430);
  ctx.fillText(title, VIDEO_WIDTH / 2, 32);

  const roundLabel =
    step.round <= 0
      ? t("replayRoundSetup")
      : t("replayRound", { round: step.round });
  const phaseLabel = replayPhaseLabel(step.phase, t);
  const rightLabel = `${roundLabel} · ${phaseLabel}`;
  ctx.textAlign = "right";
  ctx.font = font(17, 600);
  ctx.fillStyle = C.text;
  ctx.fillText(rightLabel, 1214, 25);
  ctx.font = font(13, 500);
  ctx.fillStyle = C.muted;
  ctx.fillText(
    `${playerNames[state.currentTurn]} ${t("replayVideoActive")} · ${t(
      "replayVideoStepProgress",
    )
      .replace("{{current}}", String(current))
      .replace("{{total}}", String(total))}`,
    1214,
    46,
  );
  ctx.restore();
}

function drawPlayerRow(
  scene: Scene,
  state: GameState,
  who: 0 | 1,
  y: number,
  isTop: boolean,
): void {
  const { ctx, assets, playerNames, t } = scene;
  const player = state.players[who];
  const color = playerColor(who);
  const name = playerNames[who];
  const rowTop = y;

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.font = font(23, 700);
  ctx.fillText(fitText(ctx, name, 210), 54, rowTop + 20);
  ctx.font = font(13, 500);
  ctx.fillStyle = C.muted;
  ctx.fillText(
    who === 0 ? t("replayFirstPlayer") : t("replaySecondPlayer"),
    54,
    rowTop + 45,
  );

  let chipX = 54;
  if (state.phase === "action" && state.currentTurn === who) {
    chipX +=
      drawChip(
        ctx,
        t("replayVideoActive"),
        chipX,
        rowTop + 59,
        "rgba(232,200,115,0.18)",
        C.gold,
        150,
        13,
      ) + 8;
  }
  if (player.declaredEnd) {
    drawChip(
      ctx,
      t("replayVideoDeclaredEnd"),
      chipX,
      rowTop + 59,
      "rgba(214,90,90,0.2)",
      C.danger,
      180,
      13,
    );
  }

  ctx.font = font(14, 500);
  ctx.fillStyle = C.muted;
  ctx.fillText(
    `${t("replayVideoDice").replace("{{count}}", String(player.dice.length))}   ${t("replayVideoHands").replace("{{count}}", String(player.hands.length))}   ${t("replayVideoPile").replace("{{count}}", String(player.pile.length))}`,
    54,
    rowTop + 94,
  );

  const cardX = 292;
  const cardY = rowTop + 6;
  const cardWidth = 116;
  const cardHeight = 150;
  const cardGap = 16;
  player.characters.forEach((character, index) => {
    drawCharacterCard(
      scene,
      character,
      cardX + index * (cardWidth + cardGap),
      cardY,
      cardWidth,
      cardHeight,
      character.id === player.activeCharacterId,
    );
  });

  drawSupportLines(scene, player, 716, rowTop + 2, 506);

  if (player.hasDefeated) {
    ctx.font = font(14, 600);
    ctx.fillStyle = C.danger;
    ctx.textAlign = "right";
    ctx.fillText("×", 1216, rowTop + 80);
  }
  ctx.restore();
}

function drawCharacterCard(
  scene: Scene,
  character: Character,
  x: number,
  y: number,
  width: number,
  height: number,
  active: boolean,
): void {
  const { ctx, assets } = scene;
  const image = scene.images.get(character.definition.id);
  const alive = (character.variables.alive ?? 1) !== 0;
  const health = character.variables.health ?? 0;
  const energy = character.variables.energy ?? 0;
  const aura = character.variables.aura ?? 0;
  const name =
    assets.getNameSync(character.definition.id) ??
    `#${character.definition.id}`;

  ctx.save();
  if (active) {
    ctx.shadowColor = "rgba(232, 200, 115, 0.95)";
    ctx.shadowBlur = 18;
  }
  roundRectPath(ctx, x, y, width, height, 14);
  ctx.fillStyle = "#1a1b1c";
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, x + 3, y + 3, width - 6, height - 6, 11);
  ctx.clip();
  ctx.globalAlpha = alive ? 1 : 0.34;
  if (image) {
    const imageRatio = image.naturalWidth / Math.max(1, image.naturalHeight);
    const targetRatio = (width - 6) / (height - 6);
    let sx = 0;
    let sy = 0;
    let sw = image.naturalWidth;
    let sh = image.naturalHeight;
    if (imageRatio > targetRatio) {
      sw = image.naturalHeight * targetRatio;
      sx = (image.naturalWidth - sw) / 2;
    } else {
      sh = image.naturalWidth / targetRatio;
      sy = (image.naturalHeight - sh) / 2;
    }
    ctx.drawImage(image, sx, sy, sw, sh, x + 3, y + 3, width - 6, height - 6);
  } else {
    const placeholder = ctx.createLinearGradient(x, y, x + width, y + height);
    placeholder.addColorStop(0, "#263c39");
    placeholder.addColorStop(1, "#0d1c1b");
    ctx.fillStyle = placeholder;
    ctx.fillRect(x + 3, y + 3, width - 6, height - 6);
    ctx.fillStyle = C.gold;
    ctx.font = font(40, 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(name.slice(0, 1), x + width / 2, y + height / 2);
  }
  if (!alive) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.48)";
    ctx.fillRect(x, y, width, height);
  }
  ctx.restore();

  if (!alive) {
    ctx.fillStyle = C.danger;
    ctx.font = font(17, 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("✕", x + width / 2, y + height / 2 - 4);
    ctx.font = font(13, 600);
    ctx.fillText(
      scene.t("replayVideoDefeated"),
      x + width / 2,
      y + height / 2 + 18,
    );
  }

  ctx.save();
  roundRectPath(ctx, x, y, width, height, 14);
  ctx.strokeStyle = active ? C.gold : "rgba(232, 200, 115, 0.34)";
  ctx.lineWidth = active ? 4 : 2;
  ctx.stroke();

  if (aura) {
    const color = auraColor(aura);
    if (color) {
      ctx.beginPath();
      ctx.arc(x + 16, y + 16, 6, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.65)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  ctx.beginPath();
  ctx.arc(x + 19, y + height - 20, 15, 0, Math.PI * 2);
  ctx.fillStyle = C.hp;
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.font = font(14, 700);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(health), x + 19, y + height - 19);

  ctx.beginPath();
  ctx.arc(x + width - 19, y + height - 20, 14, 0, Math.PI * 2);
  ctx.fillStyle = C.energy;
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#251e0a";
  ctx.font = font(13, 700);
  ctx.fillText(String(energy), x + width - 19, y + height - 19);

  if (active) {
    fillRoundRect(ctx, x + width / 2 - 26, y - 9, 52, 18, 9, C.gold);
    ctx.fillStyle = "#2b2108";
    ctx.font = font(11, 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(scene.t("replayVideoActiveCharacter"), x + width / 2, y);
  }
  ctx.restore();

  ctx.save();
  ctx.font = font(14, 600);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = alive ? C.text : C.muted;
  ctx.fillText(fitText(ctx, name, 132), x + width / 2, y + height + 18);
  ctx.restore();
}

function entityName(scene: Scene, entity: Entity): string {
  return (
    scene.assets.getNameSync(entity.definition.id) ?? `#${entity.definition.id}`
  );
}

function drawSupportLines(
  scene: Scene,
  player: Player,
  x: number,
  y: number,
  maxWidth: number,
): void {
  const { ctx, t } = scene;
  const groups: Array<{ label: string; names: string[] }> = [
    {
      label: t("replayVideoSupport"),
      names: player.supports.map((entity) => entityName(scene, entity)),
    },
    {
      label: t("replayVideoSummon"),
      names: player.summons.map((entity) => entityName(scene, entity)),
    },
    {
      label: t("replayVideoStatus"),
      names: player.combatStatuses.map((entity) => entityName(scene, entity)),
    },
    {
      label: t("replayVideoEquipment"),
      names: player.characters.flatMap((character) =>
        character.entities.map((entity) => entityName(scene, entity)),
      ),
    },
  ];
  let rowY = y;
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const group of groups) {
    if (group.names.length === 0) {
      continue;
    }
    ctx.font = font(13, 600);
    ctx.fillStyle = C.muted;
    ctx.fillText(group.label, x, rowY + 14);
    let chipX = x + 48;
    const maxY = rowY + 40;
    for (const name of group.names) {
      if (chipX > x + maxWidth - 20) {
        break;
      }
      const chipWidth = drawChip(
        ctx,
        name,
        chipX,
        rowY + 4,
        "rgba(6, 19, 20, 0.72)",
        C.text,
        Math.min(210, x + maxWidth - chipX),
        12,
      );
      chipX += chipWidth + 6;
    }
    rowY = maxY;
  }
  ctx.restore();
}

function drawOperationPanel(
  scene: Scene,
  step: ReplayStep,
  current: number,
  total: number,
): void {
  const { ctx, t } = scene;
  ctx.save();
  fillRoundRect(ctx, 42, 266, 1196, 138, 18, C.panel);
  strokeRoundRect(ctx, 42, 266, 1196, 138, 18, C.panelStroke, 1);

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = font(21, 700);
  ctx.fillStyle = C.gold;
  ctx.fillText(fitText(ctx, step.title, 830), 66, 294);

  ctx.font = font(13, 500);
  ctx.fillStyle = C.muted;
  ctx.textAlign = "right";
  ctx.fillText(
    t("replayVideoStepProgress")
      .replace("{{current}}", String(current))
      .replace("{{total}}", String(total)),
    1212,
    294,
  );

  const items: Array<{ who: 0 | 1 | null; text: string }> = [];
  for (const change of step.changes) {
    for (const line of change.lines) {
      items.push({ who: change.who, text: line });
    }
  }
  if (items.length === 0) {
    ctx.textAlign = "left";
    ctx.font = font(16, 500);
    ctx.fillStyle = C.muted;
    ctx.fillText(t("replayNoChanges"), 66, 328);
  } else {
    ctx.textAlign = "left";
    let y = 324;
    for (const item of items.slice(0, 3)) {
      if (item.who !== null) {
        const color = playerColor(item.who);
        ctx.beginPath();
        ctx.arc(74, y + 1, 4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.font = font(15, 600);
        ctx.fillStyle = color;
        const prefix = `${scene.playerNames[item.who]}  `;
        ctx.fillText(prefix, 86, y);
        const prefixWidth = ctx.measureText(prefix).width;
        ctx.font = font(16, 500);
        ctx.fillStyle = C.text;
        ctx.fillText(
          fitText(ctx, item.text, 1050 - prefixWidth),
          86 + prefixWidth,
          y,
        );
      } else {
        ctx.font = font(16, 500);
        ctx.fillStyle = C.text;
        ctx.fillText(fitText(ctx, item.text, 1110), 86, y);
      }
      y += 30;
    }
    if (items.length > 3) {
      ctx.font = font(13, 500);
      ctx.fillStyle = C.muted;
      ctx.textAlign = "right";
      ctx.fillText(`+${items.length - 3}`, 1212, 380);
    }
  }
  ctx.restore();
}

function drawFooter(
  scene: Scene,
  elapsed: number,
  total: number,
  stepNumber: number,
  stepTotal: number,
): void {
  const { ctx, t } = scene;
  ctx.save();
  ctx.fillStyle = "rgba(4, 9, 12, 0.4)";
  ctx.fillRect(0, 650, VIDEO_WIDTH, 70);
  ctx.fillStyle = C.line;
  ctx.fillRect(34, 654, 1212, 1);

  ctx.font = font(13, 500);
  ctx.fillStyle = C.muted;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(
    t("replayVideoStepProgress")
      .replace("{{current}}", String(stepNumber))
      .replace("{{total}}", String(stepTotal)),
    36,
    676,
  );
  ctx.textAlign = "right";
  ctx.fillText("雨酱牌", 1244, 676);

  const progress = Math.max(0, Math.min(1, elapsed / Math.max(1, total)));
  fillRoundRect(ctx, 34, 696, 1212, 5, 3, "rgba(232, 200, 115, 0.18)");
  fillRoundRect(ctx, 34, 696, 1212 * progress, 5, 3, C.gold);
  ctx.restore();
}

function drawIntro(scene: Scene): void {
  const { ctx, t } = scene;
  drawVerticalScrim(ctx);
  ctx.save();
  drawBrand(ctx, 42, 40);
  ctx.font = font(15, 600);
  ctx.fillStyle = C.muted;
  ctx.textAlign = "right";
  ctx.fillText(scene.mode, 1238, 40);

  const panelX = 120;
  const panelY = 150;
  fillRoundRect(ctx, panelX, panelY, 1040, 390, 28, "rgba(8, 20, 22, 0.75)");
  strokeRoundRect(ctx, panelX, panelY, 1040, 390, 28, C.panelStroke, 2);

  ctx.textAlign = "center";
  ctx.font = font(58, 800);
  ctx.fillStyle = C.gold;
  ctx.fillText(t("replayPageTitle"), 640, 246);
  ctx.font = font(28, 600);
  ctx.fillStyle = C.text;
  ctx.fillText(fitText(ctx, scene.title, 900), 640, 300);
  ctx.font = font(22, 500);
  ctx.fillStyle = C.muted;
  ctx.fillText(
    `${scene.playerNames[0]}  vs  ${scene.playerNames[1]}`,
    640,
    356,
  );
  ctx.font = font(24, 700);
  ctx.fillStyle = C.p0;
  ctx.fillText(scene.result, 640, 412);
  ctx.font = font(15, 500);
  ctx.fillStyle = C.muted;
  ctx.fillText(scene.date, 640, 456);
  ctx.restore();
}

function drawOutro(scene: Scene): void {
  const { ctx, t } = scene;
  drawVerticalScrim(ctx);
  ctx.save();
  drawBrand(ctx, 42, 40);
  ctx.textAlign = "center";
  ctx.font = font(58, 800);
  ctx.fillStyle = C.gold;
  ctx.fillText(t("replayVideoOutro"), 640, 246);
  ctx.font = font(28, 600);
  ctx.fillStyle = C.text;
  ctx.fillText(fitText(ctx, scene.title, 900), 640, 300);
  ctx.font = font(22, 500);
  ctx.fillStyle = C.muted;
  ctx.fillText(
    `${scene.playerNames[0]}  vs  ${scene.playerNames[1]}`,
    640,
    356,
  );
  ctx.font = font(24, 700);
  ctx.fillStyle = C.gold;
  ctx.fillText(scene.result, 640, 412);
  ctx.font = font(15, 500);
  ctx.fillStyle = C.muted;
  ctx.fillText(scene.date, 640, 456);
  ctx.restore();
}

function drawStep(
  scene: Scene,
  state: GameState,
  step: ReplayStep,
  current: number,
  total: number,
  elapsed: number,
  totalDuration: number,
): void {
  const ctx = scene.ctx;
  drawVerticalScrim(ctx);
  drawTable(ctx);
  drawTopBar(scene, state, step, current, total);
  const viewer = scene.options.viewerWho;
  const topWho: 0 | 1 = viewer === 0 ? 1 : 0;
  drawPlayerRow(scene, state, topWho, 80, true);
  drawPlayerRow(scene, state, viewer, 418, false);
  drawOperationPanel(scene, step, current, total);
  drawFooter(scene, elapsed, totalDuration, current, total);

  if (step.changes.length === 0) {
    // Keep the frame stable; the fade below is the only transition.
  }
}

function drawFrame(
  scene: Scene,
  elapsed: number,
  totalDuration: number,
  stepSegments: Array<{ step: ReplayStep; start: number; end: number }>,
): void {
  const { ctx, steps } = scene;
  const introEnd = INTRO_MS;
  const outroStart = totalDuration - OUTRO_MS;
  if (elapsed < introEnd) {
    drawIntro(scene);
    return;
  }
  if (elapsed >= outroStart) {
    drawOutro(scene);
    return;
  }
  const segment = stepSegments.find(
    (item) => elapsed >= item.start && elapsed < item.end,
  );
  if (!segment) {
    drawIntro(scene);
    return;
  }
  const local = elapsed - segment.start;
  const stepIndex = stepSegments.indexOf(segment);
  const state = segment.step.state;
  drawStep(
    scene,
    state,
    segment.step,
    stepIndex + 1,
    steps.length,
    elapsed,
    totalDuration,
  );
  if (local < STEP_FADE_MS) {
    const alpha = Math.max(0, 1 - local / STEP_FADE_MS) * 0.7;
    ctx.save();
    ctx.fillStyle = `rgba(3, 7, 10, ${alpha})`;
    ctx.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
    ctx.restore();
  }
}

async function requestWakeLock(): Promise<WakeLockSentinel | null> {
  try {
    if (navigator.wakeLock?.request) {
      return await navigator.wakeLock.request("screen");
    }
  } catch {
    // Wake Lock is optional.
  }
  return null;
}

async function encodeWithWebCodecs(
  scene: Scene,
  steps: ReplayStep[],
  totalDuration: number,
  format: ReplayVideoFormatInfo,
  options: ReplayVideoOptions,
): Promise<ReplayVideoResult> {
  const canvas = options.canvas;
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: "avc",
      width: VIDEO_WIDTH,
      height: VIDEO_HEIGHT,
      frameRate: VIDEO_FPS,
    },
    fastStart: "in-memory",
  } as never);

  let encoderError: unknown;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        (
          muxer as unknown as {
            addVideoChunk: (
              chunk: EncodedVideoChunk,
              meta?: EncodedVideoChunkMetadata,
              timestamp?: number,
              compositionOffset?: number,
            ) => void;
          }
        ).addVideoChunk(chunk, meta, chunk.timestamp);
      } catch (error) {
        encoderError = error;
      }
    },
    error: (error) => {
      encoderError = error;
    },
  });
  encoder.configure(WEBCODECS_CONFIG);
  const wakeLock = await requestWakeLock();
  let cancelled = false;
  let frameIndex = 0;

  const onAbort = () => {
    cancelled = true;
    try {
      encoder.close();
    } catch {
      // Ignore a double-close.
    }
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  const encodeFrame = async (
    draw: () => void,
    timestampMs: number,
    durationMs: number,
  ) => {
    ensureNotAborted(options.signal);
    if (cancelled) {
      throw abortError();
    }
    if (encoderError) {
      throw encoderError;
    }
    draw();
    const bitmap = await createImageBitmap(canvas);
    const frame = new VideoFrame(bitmap, {
      timestamp: Math.round(timestampMs * 1000),
      duration: Math.round(durationMs * 1000),
    });
    try {
      encoder.encode(frame, { keyFrame: frameIndex % 30 === 0 });
    } finally {
      frame.close();
      bitmap.close();
    }
    frameIndex++;
    while (encoder.encodeQueueSize > 4) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (encoderError) {
        throw encoderError;
      }
    }
  };

  try {
    await encodeFrame(() => drawIntro(scene), 0, INTRO_MS);
    options.onProgress?.({
      stage: "recording",
      current: 0,
      total: steps.length,
    });
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index]!;
      const start = INTRO_MS + index * options.stepDurationMs;
      await encodeFrame(
        () =>
          drawStep(
            scene,
            step.state,
            step,
            index + 1,
            steps.length,
            start,
            totalDuration,
          ),
        start,
        options.stepDurationMs,
      );
      options.onProgress?.({
        stage: "recording",
        current: index + 1,
        total: steps.length,
      });
    }
    const outroStart = totalDuration - OUTRO_MS;
    await encodeFrame(() => drawOutro(scene), outroStart, OUTRO_MS);
    // Some H.264 encoders emit the last frame with a duration equal to the
    // previous interval. Repeat the outro close to the end so the file's
    // final hold time is accurate.
    await encodeFrame(
      () => drawOutro(scene),
      Math.max(outroStart, totalDuration - 400),
      400,
    );
    ensureNotAborted(options.signal);
    if (encoderError) {
      throw encoderError;
    }
    await encoder.flush();
    if (encoderError) {
      throw encoderError;
    }
    muxer.finalize();
    try {
      encoder.close();
    } catch {
      // The encoder may already be closed.
    }
    const buffer = (target as unknown as { buffer: ArrayBuffer | null }).buffer;
    if (!buffer) {
      throw new Error("MP4 muxer produced no data");
    }
    options.onProgress?.({
      stage: "recording",
      current: steps.length,
      total: steps.length,
    });
    return {
      blob: new Blob([buffer], { type: "video/mp4" }),
      filename: `replay-${options.record.id}.mp4`,
      mime: "video/mp4",
      format: "mp4",
      mode: "webcodecs",
      durationMs: totalDuration,
      steps: steps.length,
    };
  } catch (error) {
    try {
      encoder.close();
    } catch {
      // The encoder may already be closed.
    }
    if (cancelled) {
      throw abortError();
    }
    throw error;
  } finally {
    options.signal?.removeEventListener("abort", onAbort);
    await wakeLock?.release().catch(() => {});
    void format;
  }
}

async function exportWithMediaRecorder(
  scene: Scene,
  steps: ReplayStep[],
  stepSegments: Array<{ step: ReplayStep; start: number; end: number }>,
  totalDuration: number,
  format: ReplayVideoFormatInfo,
  options: ReplayVideoOptions,
): Promise<ReplayVideoResult> {
  const canvas = options.canvas;
  const stream = canvas.captureStream(VIDEO_FPS);
  const recorder = new MediaRecorder(stream, {
    mimeType: format.mime,
    videoBitsPerSecond: 2_500_000,
  });
  const chunks: Blob[] = [];
  const recorded = new Promise<void>((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        chunks.push(event.data);
      }
    };
    recorder.onerror = () => reject(new Error("video recorder failed"));
    recorder.onstop = () => resolve();
  });
  const wakeLock = await requestWakeLock();
  let cancelled = false;
  let stopRequested = false;
  let raf = 0;
  let currentStep = 0;

  const onAbort = () => {
    cancelled = true;
    if (!stopRequested) {
      stopRequested = true;
      try {
        recorder.stop();
      } catch {
        // Ignore double-stop.
      }
    }
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    drawIntro(scene);
    recorder.start(1000);
    const startTime = performance.now();
    const loop = () => {
      if (cancelled) {
        return;
      }
      const now = performance.now();
      const elapsed = now - startTime;
      drawFrame(scene, elapsed, totalDuration, stepSegments);
      const stepIndex = Math.min(
        steps.length - 1,
        Math.max(0, Math.floor((elapsed - INTRO_MS) / options.stepDurationMs)),
      );
      if (stepIndex !== currentStep || elapsed === 0) {
        currentStep = stepIndex;
        options.onProgress?.({
          stage: "recording",
          current: Math.min(steps.length, stepIndex + 1),
          total: steps.length,
        });
      }
      if (elapsed >= totalDuration) {
        drawOutro(scene);
        options.onProgress?.({
          stage: "recording",
          current: steps.length,
          total: steps.length,
        });
        stopRequested = true;
        window.setTimeout(() => {
          try {
            recorder.stop();
          } catch {
            // The recorder may already be stopped.
          }
        }, 60);
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    await recorded;
    if (cancelled) {
      throw abortError();
    }
  } catch (error) {
    if (cancelled) {
      throw abortError();
    }
    throw error;
  } finally {
    options.signal?.removeEventListener("abort", onAbort);
    cancelAnimationFrame(raf);
    for (const track of stream.getTracks()) {
      track.stop();
    }
    await wakeLock?.release().catch(() => {});
  }

  const blob = new Blob(chunks, { type: format.mime });
  return {
    blob,
    filename: `replay-${options.record.id}.${format.format}`,
    mime: format.mime,
    format: format.format,
    mode: "mediarecorder",
    durationMs: totalDuration,
    steps: steps.length,
  };
}

export async function exportReplayVideo(
  options: ReplayVideoOptions,
): Promise<ReplayVideoResult> {
  const format = options.format ?? (await detectReplayVideoFormat());
  if (!format) {
    throw new Error("video recording is not supported");
  }
  const canvas = options.canvas;
  canvas.width = VIDEO_WIDTH;
  canvas.height = VIDEO_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("canvas is not available");
  }

  const playerNames: [string, string] = [
    replayPlayerName(options.parsed.players, 0, options.t),
    replayPlayerName(options.parsed.players, 1, options.t),
  ];
  const steps = getReplayVideoSteps(options.steps, options.keyStepsOnly);
  if (steps.length === 0) {
    throw new Error("no replay steps");
  }
  const scene: Scene = {
    ctx,
    options,
    steps,
    assets: options.assets,
    t: options.t,
    playerNames,
    images: new Map(),
    title: replayTitle(options.record, options.t),
    mode: replayModeLabel(options.record, options.t),
    result: replayResultLabel(options.record, options.t),
    date: (() => {
      const value = new Date(options.record.createdAt);
      if (Number.isNaN(value.getTime())) {
        return options.record.createdAt;
      }
      return value.toLocaleString(
        options.locale === "zh-CN" ? "zh-CN" : "en-US",
      );
    })(),
  };

  options.onProgress?.({
    stage: "preparing",
    current: 0,
    total: 0,
  });
  await prefetchCharacterImages(
    scene,
    (progress) => options.onProgress?.(progress),
    options.signal,
  );
  ensureNotAborted(options.signal);

  const stepSegments = steps.map((step, index) => ({
    step,
    start: INTRO_MS + index * options.stepDurationMs,
    end: INTRO_MS + (index + 1) * options.stepDurationMs,
  }));
  const totalDuration =
    INTRO_MS + steps.length * options.stepDurationMs + OUTRO_MS;

  if (format.mode === "webcodecs") {
    return encodeWithWebCodecs(scene, steps, totalDuration, format, options);
  }
  return exportWithMediaRecorder(
    scene,
    steps,
    stepSegments,
    totalDuration,
    format,
    options,
  );
}
