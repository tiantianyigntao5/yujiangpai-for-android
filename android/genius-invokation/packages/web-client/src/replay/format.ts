import getData from "@gi-tcg/data";
import {
  deserializeGameStateLog,
  type GameData,
  type GameState,
  type GameStateLogEntry,
  type Version,
} from "@gi-tcg/core";
import type { AssetsManager } from "@gi-tcg/assets-manager";
import type { Translator } from "../i18n";
import { newReplayId, saveReplay } from "./store";
import type {
  ReplayLogFile,
  ReplayMeta,
  ReplayParsed,
  ReplayPlayer,
  ReplayRound,
  ReplayStep,
  SaveReplayOptions,
} from "./types";

function normalizeVersion(version: string | undefined): string {
  const value = (version ?? "").trim().replace(/^official\//, "");
  if (!value) {
    throw new Error("missing replay data version");
  }
  return value;
}

function parseMaybeJson(input: unknown): unknown {
  if (typeof input !== "string") {
    return input;
  }
  return JSON.parse(input);
}

function normalizeLog(input: unknown): ReplayLogFile {
  let raw = parseMaybeJson(input);
  if (
    raw &&
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    "log" in raw &&
    "store" in raw
  ) {
    // already a game-state log; if it is wrapped in a game record, unwrap it
    if (
      "data" in raw &&
      typeof (raw as { data?: unknown }).data === "string" &&
      !Array.isArray((raw as { log?: unknown }).log)
    ) {
      raw = parseMaybeJson((raw as { data: string }).data);
    }
  } else if (
    raw &&
    typeof raw === "object" &&
    "data" in raw &&
    typeof (raw as { data?: unknown }).data === "string"
  ) {
    raw = parseMaybeJson((raw as { data: string }).data);
  }
  if (
    !raw ||
    typeof raw !== "object" ||
    !Array.isArray((raw as ReplayLogFile).log) ||
    !Array.isArray((raw as ReplayLogFile).store)
  ) {
    throw new Error("invalid replay log");
  }
  return raw as ReplayLogFile;
}

function readPlayers(log: ReplayLogFile): ReplayPlayer[] {
  const source = log.m?.players ?? [];
  return ([0, 1] as const).map((who) => {
    const found = source.find((player) => player?.who === who);
    return {
      who,
      id: found?.id ?? null,
      name: found?.name?.trim() || undefined,
    };
  });
}

function groupRounds(entries: GameStateLogEntry[]): ReplayRound[] {
  const rounds: ReplayRound[] = [];
  for (let index = 0; index < entries.length; index++) {
    const round = entries[index]!.state.roundNumber;
    const last = rounds.at(-1);
    if (last && last.round === round) {
      last.end = index;
    } else {
      rounds.push({ round, start: index, end: index });
    }
  }
  return rounds;
}

export function parseReplayLog(input: unknown): ReplayParsed {
  const log = normalizeLog(input);
  const version = normalizeVersion(log.gv ?? log.profile?.id);
  const data = getData(version as Version);
  let entries: GameStateLogEntry[];
  try {
    entries = deserializeGameStateLog(data, {
      v: log.v ?? "",
      store: log.store,
      log: log.log,
    } as never);
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "invalid replay state log",
    );
  }
  if (entries.length === 0) {
    throw new Error("empty replay log");
  }
  const lastState = entries.at(-1)!.state;
  const winner = lastState.winner ?? null;
  return {
    log,
    version,
    data,
    entries,
    players: readPlayers(log),
    finalRound: lastState.roundNumber,
    winner,
    winnerKnown: winner !== null,
    rounds: groupRounds(entries),
  };
}

function defaultSourceId(
  meta: Pick<ReplayMeta, "mode" | "roomId" | "gameId">,
  log: ReplayLogFile,
): string | undefined {
  if (meta.mode === "online" && meta.roomId !== undefined) {
    return `online:${meta.roomId}:${log.m?.endedAt ?? log.m?.startedAt ?? ""}`;
  }
  if (meta.mode === "record" && meta.gameId !== undefined) {
    return `record:${meta.gameId}`;
  }
  return undefined;
}

export async function saveReplayFromLog(
  input: unknown,
  options: SaveReplayOptions,
): Promise<string> {
  const parsed = parseReplayLog(input);
  const roomId = options.roomId ?? parsed.log.m?.roomId;
  const meta: ReplayMeta = {
    id: newReplayId(),
    mode: options.mode,
    createdAt:
      options.createdAt ??
      parsed.log.m?.endedAt ??
      parsed.log.m?.startedAt ??
      new Date().toISOString(),
    version: parsed.version,
    players: parsed.players,
    winner: options.winner !== undefined ? options.winner : parsed.winner,
    winnerKnown:
      options.winnerKnown ??
      (options.winner !== undefined || parsed.winnerKnown),
    rounds: parsed.finalRound,
    steps: parsed.entries.length,
    viewerWho: options.viewerWho ?? 0,
    roomId,
    gameId: options.gameId,
    sourceId:
      options.sourceId ??
      defaultSourceId(
        { mode: options.mode, roomId, gameId: options.gameId },
        parsed.log,
      ),
  };
  return saveReplay(meta, parsed.log);
}

function playerName(
  players: ReplayPlayer[],
  who: 0 | 1,
  t: Translator,
): string {
  return (
    players.find((player) => player.who === who)?.name ??
    (who === 0 ? t("replayFirstPlayer") : t("replaySecondPlayer"))
  );
}

function phaseText(phase: string, t: Translator): string {
  switch (phase) {
    case "initHands":
      return t("replayPhaseInitHands");
    case "initActives":
      return t("replayPhaseInitActives");
    case "roll":
      return t("replayPhaseRoll");
    case "action":
      return t("replayPhaseAction");
    case "end":
      return t("replayPhaseEnd");
    case "gameEnd":
      return t("replayPhaseGameEnd");
    default:
      return t("replayPhaseUnknown", { phase });
  }
}

export function replayPhaseLabel(phase: string, t: Translator): string {
  return phaseText(phase, t);
}

function zoneText(
  zone: "support" | "summon" | "status",
  t: Translator,
): string {
  switch (zone) {
    case "support":
      return t("replayZoneSupport");
    case "summon":
      return t("replayZoneSummon");
    case "status":
      return t("replayZoneStatus");
  }
}

function auraText(value: number, assets: AssetsManager, t: Translator): string {
  if (!value) {
    return t("replayAuraNone");
  }
  if (value === 113) {
    return `${assets.getNameSync(-301) ?? t("replayUnknown")}/${assets.getNameSync(-307) ?? t("replayUnknown")}`;
  }
  return assets.getNameSync(-300 - value) ?? t("replayUnknown");
}

interface PlayerDiff {
  who: 0 | 1;
  lines: string[];
  action: "skill" | "card" | "switch" | "end" | "effect" | null;
  score: number;
}

function skillName(assets: AssetsManager, id: number): string {
  return assets.getNameSync(id) ?? `#${id}`;
}

function diffPlayer(
  prev: GameState,
  next: GameState,
  who: 0 | 1,
  assets: AssetsManager,
  t: Translator,
): PlayerDiff {
  const before = prev.players[who];
  const after = next.players[who];
  const lines: string[] = [];
  let score = 0;
  let action: PlayerDiff["action"] = null;

  const newSkills: Array<{ characterId: number; skillId: number }> = [];
  for (const [characterId, skills] of after.roundSkillLog) {
    const oldSkills = before.roundSkillLog.get(characterId) ?? [];
    for (let index = oldSkills.length; index < skills.length; index++) {
      newSkills.push({ characterId, skillId: skills[index]! });
    }
  }
  if (newSkills.length > 0) {
    action = "skill";
    score += newSkills.length * 100;
    for (const item of newSkills) {
      lines.push(
        t("replaySkillUse", {
          character:
            assets.getNameSync(item.characterId) ?? `#${item.characterId}`,
          skill: skillName(assets, item.skillId),
        }),
      );
    }
  }

  const beforeHands = new Map(before.hands.map((card) => [card.id, card]));
  const afterHands = new Map(after.hands.map((card) => [card.id, card]));
  const lostHands = [...beforeHands.values()].filter(
    (card) => !afterHands.has(card.id),
  );
  const gainedHands = [...afterHands.values()].filter(
    (card) => !beforeHands.has(card.id),
  );
  for (const card of lostHands) {
    lines.push(
      t("replayHandLost", {
        name:
          assets.getNameSync(card.definition.id) ?? `#${card.definition.id}`,
      }),
    );
  }
  for (const card of gainedHands) {
    lines.push(
      t("replayHandGain", {
        name:
          assets.getNameSync(card.definition.id) ?? `#${card.definition.id}`,
      }),
    );
  }
  if (lostHands.length > 0) {
    score += lostHands.length * 10;
    action ??= "card";
  }

  const activeBefore = before.characters.find(
    (character) => character.id === before.activeCharacterId,
  );
  const activeAfter = after.characters.find(
    (character) => character.id === after.activeCharacterId,
  );
  if (before.activeCharacterId !== after.activeCharacterId) {
    lines.push(
      t("replayActive", {
        from: activeBefore
          ? (assets.getNameSync(activeBefore.definition.id) ??
            `#${activeBefore.definition.id}`)
          : t("replayNone"),
        to: activeAfter
          ? (assets.getNameSync(activeAfter.definition.id) ??
            `#${activeAfter.definition.id}`)
          : t("replayNone"),
      }),
    );
    score += 20;
    action ??= "switch";
  }

  const beforeSupports = new Set(before.supports.map((entity) => entity.id));
  const afterSupports = new Set(after.supports.map((entity) => entity.id));
  for (const entity of after.supports.filter(
    (entity) => !beforeSupports.has(entity.id),
  )) {
    lines.push(
      t("replayZoneAdded", {
        zone: zoneText("support", t),
        name:
          assets.getNameSync(entity.definition.id) ??
          `#${entity.definition.id}`,
      }),
    );
    score += 5;
  }
  for (const entity of before.supports.filter(
    (entity) => !afterSupports.has(entity.id),
  )) {
    lines.push(
      t("replayZoneRemoved", {
        zone: zoneText("support", t),
        name:
          assets.getNameSync(entity.definition.id) ??
          `#${entity.definition.id}`,
      }),
    );
    score += 1;
  }

  const beforeSummons = new Set(before.summons.map((entity) => entity.id));
  const afterSummons = new Set(after.summons.map((entity) => entity.id));
  for (const entity of after.summons.filter(
    (entity) => !beforeSummons.has(entity.id),
  )) {
    lines.push(
      t("replayZoneAdded", {
        zone: zoneText("summon", t),
        name:
          assets.getNameSync(entity.definition.id) ??
          `#${entity.definition.id}`,
      }),
    );
    score += 5;
  }
  for (const entity of before.summons.filter(
    (entity) => !afterSummons.has(entity.id),
  )) {
    lines.push(
      t("replayZoneRemoved", {
        zone: zoneText("summon", t),
        name:
          assets.getNameSync(entity.definition.id) ??
          `#${entity.definition.id}`,
      }),
    );
    score += 1;
  }

  const beforeStatuses = new Set(
    before.combatStatuses.map((entity) => entity.id),
  );
  const afterStatuses = new Set(
    after.combatStatuses.map((entity) => entity.id),
  );
  for (const entity of after.combatStatuses.filter(
    (entity) => !beforeStatuses.has(entity.id),
  )) {
    lines.push(
      t("replayZoneAdded", {
        zone: zoneText("status", t),
        name:
          assets.getNameSync(entity.definition.id) ??
          `#${entity.definition.id}`,
      }),
    );
    score += 5;
  }
  for (const entity of before.combatStatuses.filter(
    (entity) => !afterStatuses.has(entity.id),
  )) {
    lines.push(
      t("replayZoneRemoved", {
        zone: zoneText("status", t),
        name:
          assets.getNameSync(entity.definition.id) ??
          `#${entity.definition.id}`,
      }),
    );
    score += 1;
  }

  for (const afterCharacter of after.characters) {
    const beforeCharacter = before.characters.find(
      (character) => character.id === afterCharacter.id,
    );
    const characterName =
      assets.getNameSync(afterCharacter.definition.id) ??
      `#${afterCharacter.definition.id}`;
    if (!beforeCharacter) {
      continue;
    }
    const beforeEquip = new Set(
      beforeCharacter.entities.map((entity) => entity.id),
    );
    const afterEquip = new Set(
      afterCharacter.entities.map((entity) => entity.id),
    );
    for (const entity of afterCharacter.entities.filter(
      (entity) => !beforeEquip.has(entity.id),
    )) {
      lines.push(
        t("replayEquipAdded", {
          character: characterName,
          name:
            assets.getNameSync(entity.definition.id) ??
            `#${entity.definition.id}`,
        }),
      );
      score += 3;
    }
    for (const entity of beforeCharacter.entities.filter(
      (entity) => !afterEquip.has(entity.id),
    )) {
      lines.push(
        t("replayEquipRemoved", {
          character: characterName,
          name:
            assets.getNameSync(entity.definition.id) ??
            `#${entity.definition.id}`,
        }),
      );
      score += 1;
    }
    const oldHealth = beforeCharacter.variables.health;
    const newHealth = afterCharacter.variables.health;
    if (oldHealth !== newHealth) {
      lines.push(
        t("replayHealth", {
          character: characterName,
          from: oldHealth,
          to: newHealth,
        }),
      );
      score += 2;
    }
    const oldEnergy = beforeCharacter.variables.energy;
    const newEnergy = afterCharacter.variables.energy;
    if (oldEnergy !== newEnergy) {
      lines.push(
        t("replayEnergy", {
          character: characterName,
          from: oldEnergy,
          to: newEnergy,
        }),
      );
      score += 1;
    }
    const oldAura = beforeCharacter.variables.aura ?? 0;
    const newAura = afterCharacter.variables.aura ?? 0;
    if (oldAura !== newAura) {
      lines.push(
        t("replayAura", {
          character: characterName,
          from: auraText(oldAura, assets, t),
          to: auraText(newAura, assets, t),
        }),
      );
      score += 1;
    }
    const oldAlive = beforeCharacter.variables.alive ?? 1;
    const newAlive = afterCharacter.variables.alive ?? 1;
    if (oldAlive !== 0 && newAlive === 0) {
      lines.push(t("replayDefeated", { character: characterName }));
      score += 5;
    } else if (oldAlive === 0 && newAlive !== 0) {
      lines.push(t("replayRevived", { character: characterName }));
      score += 5;
    }
  }

  const diceDelta = before.dice.length - after.dice.length;
  if (diceDelta !== 0) {
    lines.push(
      t("replayDice", {
        from: before.dice.length,
        to: after.dice.length,
      }),
    );
    score += Math.abs(diceDelta);
  }

  if (!before.declaredEnd && after.declaredEnd) {
    lines.push(t("replayDeclaredEnd"));
    score += 30;
    action ??= "end";
  }

  if (lines.length > 0 && action === null) {
    action = "effect";
  }

  return { who, lines, action, score };
}

function actorOf(
  prev: GameState,
  next: GameState,
  diffs: [PlayerDiff, PlayerDiff],
): 0 | 1 | null {
  const [first, second] = diffs;
  if (first.score > second.score && first.score > 0) {
    return 0;
  }
  if (second.score > first.score && second.score > 0) {
    return 1;
  }
  return null;
}

function stepTitle(
  index: number,
  prev: GameState | null,
  next: GameState,
  actor: 0 | 1 | null,
  diffs: [PlayerDiff, PlayerDiff],
  names: [string, string],
  t: Translator,
): string {
  if (index === 0 || prev === null) {
    return t("replayStepInitial");
  }
  if (next.roundNumber !== prev.roundNumber) {
    return t("replayStepRound", { round: next.roundNumber });
  }
  if (next.phase !== prev.phase) {
    return t("replayStepPhase", { phase: phaseText(next.phase, t) });
  }
  if (actor !== null) {
    const name = names[actor];
    switch (diffs[actor].action) {
      case "skill":
        return t("replayStepPlayerSkill", { player: name });
      case "card":
        return t("replayStepPlayerCard", { player: name });
      case "switch":
        return t("replayStepPlayerSwitch", { player: name });
      case "end":
        return t("replayStepPlayerEnd", { player: name });
      case "effect":
        return t("replayStepPlayerEffect", { player: name });
      default:
        return t("replayStepPlayerAction", { player: name });
    }
  }
  return t("replayStepState");
}

export function buildReplaySteps(
  parsed: ReplayParsed,
  assets: AssetsManager,
  t: Translator,
): ReplayStep[] {
  const names: [string, string] = [
    playerName(parsed.players, 0, t),
    playerName(parsed.players, 1, t),
  ];
  const steps: ReplayStep[] = [];
  for (let index = 0; index < parsed.entries.length; index++) {
    const entry = parsed.entries[index]!;
    const prevState = index > 0 ? parsed.entries[index - 1]!.state : null;
    let title: string;
    let changes: ReplayStep["changes"] = [];
    let actor: 0 | 1 | null = null;
    let visible = false;
    if (prevState === null) {
      title = t("replayStepInitial");
    } else {
      const diffs: [PlayerDiff, PlayerDiff] = [
        diffPlayer(prevState, entry.state, 0, assets, t),
        diffPlayer(prevState, entry.state, 1, assets, t),
      ];
      visible = diffs[0].lines.length > 0 || diffs[1].lines.length > 0;
      if (
        prevState.currentTurn !== entry.state.currentTurn &&
        prevState.roundNumber === entry.state.roundNumber &&
        prevState.phase === "action" &&
        entry.state.phase === "action"
      ) {
        const previousWho = prevState.currentTurn;
        diffs[previousWho].lines.push(
          t("replayTurnSwitch", { player: names[entry.state.currentTurn] }),
        );
        diffs[previousWho].score += 1;
      }
      actor = actorOf(prevState, entry.state, diffs);
      title = stepTitle(index, prevState, entry.state, actor, diffs, names, t);
      changes = diffs
        .filter((diff) => diff.lines.length > 0)
        .map((diff) => ({ who: diff.who, lines: diff.lines }));
      if (changes.length === 0) {
        changes = [];
      }
    }
    steps.push({
      index,
      round: entry.state.roundNumber,
      phase: entry.state.phase,
      currentTurn: entry.state.currentTurn,
      actor,
      title,
      changes,
      visible,
      state: entry.state,
    });
  }
  return steps;
}

export function replayPlayerName(
  players: ReplayPlayer[],
  who: 0 | 1,
  t: Translator,
): string {
  return playerName(players, who, t);
}

export function replayModeLabel(meta: ReplayMeta, t: Translator): string {
  switch (meta.mode) {
    case "local-ai":
      return t("replayModeLocalAi");
    case "online":
      return t("replayModeOnline");
    case "record":
      return t("replayModeRecord");
    case "import":
      return t("replayModeImport");
  }
}

export function replayTitle(meta: ReplayMeta, t: Translator): string {
  switch (meta.mode) {
    case "local-ai":
      return t("replayTitleLocalAi");
    case "online":
      return meta.roomId !== undefined
        ? t("replayTitleRoom", { roomId: meta.roomId })
        : t("replayModeOnline");
    case "record":
      return meta.gameId !== undefined
        ? t("replayTitleRecord", { gameId: meta.gameId })
        : t("replayModeRecord");
    case "import":
      return t("replayTitleImport");
  }
}

export function replayResultLabel(meta: ReplayMeta, t: Translator): string {
  if (!meta.winnerKnown) {
    return t("replayResultUnknown");
  }
  if (meta.winner === null) {
    return t("replayResultDraw");
  }
  if (meta.mode === "import") {
    return t("replayResultPlayerWin", {
      player: playerName(meta.players, meta.winner, t),
    });
  }
  return meta.winner === meta.viewerWho
    ? t("replayResultWin")
    : t("replayResultLose");
}
