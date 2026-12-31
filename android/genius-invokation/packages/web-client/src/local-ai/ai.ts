/*
 * Heuristic AI for the local single-player mode.
 *
 * The engine already gives every legal action a preview of its mutations.
 * We use that preview to estimate damage, healing, summons/equipment and
 * reactions, then pick the highest-value action. This is deliberately
 * self-contained: no network, no external model, and no access to private
 * opponent information.
 */

import {
  Action,
  ActionValidity,
  CancellablePlayerIO,
  createRpcResponse,
  DamageType,
  DiceType,
  PbDiceType,
  PbGameState,
  RpcRequest,
  RpcResponse,
} from "@gi-tcg/core";

export interface AIPlayerOptions {
  /** Small delay so the AI's moves are visible instead of instantaneous. */
  delayMs?: number;
}

type Who = 0 | 1;

export function createAIPlayerIO(
  who: Who,
  options: AIPlayerOptions = {},
): CancellablePlayerIO {
  const delayMs = options.delayMs ?? 600;
  let latestState: PbGameState | undefined;

  const wait = () =>
    delayMs > 0
      ? new Promise<void>((resolve) => setTimeout(resolve, delayMs))
      : Promise.resolve();

  return {
    notify: ({ state }) => {
      if (state) {
        latestState = state;
      }
    },
    cancelRpc: () => {},
    rpc: async (request: RpcRequest): Promise<RpcResponse> => {
      await wait();
      const payload = request.request;
      if (!payload) {
        throw new Error("AI received an empty RPC request");
      }
      switch (payload.$case) {
        case "rerollDice": {
          return createRpcResponse("rerollDice", {
            diceToReroll: chooseDiceToReroll(latestState, who),
          });
        }
        case "switchHands": {
          return createRpcResponse("switchHands", { removedHandIds: [] });
        }
        case "chooseActive": {
          return createRpcResponse("chooseActive", {
            activeCharacterId: chooseActive(
              latestState,
              who,
              payload.value.candidateIds,
            ),
          });
        }
        case "action": {
          const actions = payload.value.action;
          const chosenIndex = chooseAction(actions, latestState, who);
          const chosen = actions[chosenIndex];
          if (!chosen) {
            throw new Error("AI could not find a legal action");
          }
          return createRpcResponse("action", {
            chosenActionIndex: chosenIndex,
            usedDice: [...chosen.autoSelectedDice],
          });
        }
        case "selectCard": {
          return createRpcResponse("selectCard", {
            selectedDefinitionId: chooseCard(
              latestState,
              who,
              payload.value.candidateDefinitionIds,
            ),
          });
        }
        case "selectOption": {
          return createRpcResponse("selectOption", {
            selectedIndex: chooseOption(payload.value.options.length),
          });
        }
        default: {
          const _exhaustive: never = payload;
          throw new Error(`Unsupported AI RPC: ${String(_exhaustive)}`);
        }
      }
    },
  };
}

function activeCharacter(state: PbGameState, who: Who) {
  const player = state.player[who];
  return player.character.find((ch) => ch.id === player.activeCharacterId);
}

function chooseDiceToReroll(
  state: PbGameState | undefined,
  who: Who,
): PbDiceType[] {
  if (!state) {
    return [];
  }
  const player = state.player[who];
  const useful = usefulDiceTypes(state, who);
  return player.dice.filter((dice) => !useful.has(dice));
}

/**
 * Keep omni dice and the elemental dice that the active character's skills
 * can actually consume. Everything else is worth rerolling.
 */
function usefulDiceTypes(state: PbGameState, who: Who) {
  const useful = new Set<number>([DiceType.Omni]);
  const player = state.player[who];
  for (const skill of player.initiativeSkill) {
    for (const cost of skill.definitionCost) {
      if (cost.type >= DiceType.Cryo && cost.type <= DiceType.Dendro) {
        useful.add(cost.type);
      }
    }
  }
  return useful;
}

function chooseActive(
  state: PbGameState | undefined,
  who: Who,
  candidateIds: number[],
): number {
  if (!state || candidateIds.length === 0) {
    return candidateIds[0] ?? 0;
  }
  const player = state.player[who];
  let bestId = candidateIds[0];
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const id of candidateIds) {
    const character = player.character.find((ch) => ch.id === id);
    if (!character || character.defeated) {
      continue;
    }
    const score = character.health + character.energy * 1.5;
    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return bestId;
}

function chooseCard(
  state: PbGameState | undefined,
  who: Who,
  candidateDefinitionIds: number[],
): number {
  if (candidateDefinitionIds.length === 0) {
    return 0;
  }
  if (!state) {
    return candidateDefinitionIds[0];
  }
  const hand = state.player[who].handCard;
  const handDefinitionIds = new Set(hand.map((card) => card.definitionId));
  return (
    candidateDefinitionIds.find((id) => handDefinitionIds.has(id)) ??
    candidateDefinitionIds[0]
  );
}

function chooseOption(optionCount: number) {
  return optionCount > 0 ? 0 : -1;
}

function chooseAction(
  actions: Action[],
  state: PbGameState | undefined,
  who: Who,
): number {
  let bestIndex = -1;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (action.validity !== ActionValidity.VALID) {
      continue;
    }
    const score = scoreAction(action, state, who);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }
  if (bestIndex !== -1) {
    return bestIndex;
  }
  return Math.max(0, actions.findIndex((a) => a.action?.$case === "declareEnd"));
}

function scoreAction(
  action: Action,
  state: PbGameState | undefined,
  who: Who,
): number {
  const opponent = (1 - who) as Who;
  const player = state?.player[who];
  const opponentCharacterIds = new Set(
    state?.player[opponent]?.character.map((ch) => ch.id) ?? [],
  );
  const ownCharacterIds = new Set(player?.character.map((ch) => ch.id) ?? []);

  let damage = 0;
  let healing = 0;
  let kills = 0;
  let reactions = 0;
  let ownEntitiesCreated = 0;
  let opponentEntitiesCreated = 0;
  let opponentEntitiesRemoved = 0;
  let ownEntitiesRemoved = 0;

  for (const entry of action.preview ?? []) {
    const mutation = entry.mutation;
    if (!mutation) {
      continue;
    }
    switch (mutation.$case) {
      case "damage": {
        const value = mutation.value;
        if (value.damageType === DamageType.Heal) {
          if (ownCharacterIds.has(value.targetId)) {
            healing += value.value;
          } else if (opponentCharacterIds.has(value.targetId)) {
            healing -= value.value;
          }
        } else if (opponentCharacterIds.has(value.targetId)) {
          damage += value.value;
          if (value.causeDefeated) {
            kills += 1;
          }
          if (value.reactionType !== 0) {
            reactions += 1;
          }
        } else if (ownCharacterIds.has(value.targetId)) {
          damage -= value.value;
        }
        break;
      }
      case "createEntity": {
        if (mutation.value.who === who) {
          ownEntitiesCreated += 1;
        } else {
          opponentEntitiesCreated += 1;
        }
        break;
      }
      case "removeEntity": {
        if (mutation.value.who === who) {
          ownEntitiesRemoved += 1;
        } else {
          opponentEntitiesRemoved += 1;
        }
        break;
      }
      default: {
        break;
      }
    }
  }

  let score =
    damage * 2.2 +
    healing * 0.7 +
    kills * 18 +
    reactions * 2.5 +
    ownEntitiesCreated * 1.4 -
    opponentEntitiesCreated * 1.4 +
    opponentEntitiesRemoved * 0.9 -
    ownEntitiesRemoved * 0.9;

  const actionValue = action.action;
  if (actionValue) {
    switch (actionValue.$case) {
      case "useSkill": {
        score += 0.7;
        if (action.requiredCost.some((cost) => cost.type >= 9 && cost.count > 0)) {
          // Bursts (energy/special-energy costs) are usually a high-impact turn.
          score += 4.5;
        }
        break;
      }
      case "playCard": {
        if (actionValue.value.willBeEffectless) {
          return Number.NEGATIVE_INFINITY;
        }
        score += 1.2;
        break;
      }
      case "elementalTuning": {
        score -= 1.4;
        const card = player?.handCard.find(
          (item) => item.id === actionValue.value.removedCardId,
        );
        if (card) {
          const cost = card.definitionCost.reduce(
            (sum, item) => sum + item.count,
            0,
          );
          // Prefer discarding expensive cards we could not play anyway.
          score += cost * 0.12;
        }
        break;
      }
      case "switchActive": {
        const current = state ? activeCharacter(state, who) : undefined;
        const target = player?.character.find(
          (ch) => ch.id === actionValue.value.characterId,
        );
        if (
          current &&
          target &&
          current.health <= 4 &&
          target.health > current.health
        ) {
          score += 2.5 + (target.health - current.health) * 0.25;
        } else {
          score -= 0.8;
        }
        break;
      }
      case "declareEnd": {
        score -= 1000;
        break;
      }
    }
  }

  const diceCost = action.requiredCost
    .filter((cost) => cost.type <= 8)
    .reduce((sum, cost) => sum + cost.count, 0);
  return score - diceCost * 0.12;
}
