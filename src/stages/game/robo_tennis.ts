// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { theme, withA, getTheme, themeColor } from "../../core/theme";

import { stageColor } from "../../lib/stage_colors";
import { drawCanvasLabel } from "../../lib/canvas_text";

// robo_tennis: one-player tennis against AI or local two-player tennis.
// The ball has height, gravity, bounces and net collisions; the tracker
// publishes its 3D pose while the player moves and times racket swings.
import { H, W, type GameContext, type Stage } from "../../types";
import { DEFAULT_ROBOT_COLOR, getRobotColor } from "../../core/robot_color";
import { defineStage } from "../../core/stage_def";
import { onLangChange, t, tx } from "../../i18n";
import { clearBackground, drawHint, drawRobotBody } from "../../lib/draw";
import { Particles } from "../../lib/particles";
import { defineRos2Concept, state, topic } from "../../lib/ros2_concept";
import { makeOverlayPanel, type OverlayPanelHandle } from "../../lib/overlay_panel";
import * as twoPlayer from "../../lib/two_player";
import { isStageInteractionBlocked } from "../../lib/input_guard";
import {
  advanceTennisScore,
  isInsideDiagonalServiceBox,
  isInsideSingles,
  otherTennisSide,
  resolveTennisBallExit,
  resolveTennisLanding,
  tennisGroundContact,
  tennisHeightAtCrossing,
  tennisPointDisplay,
} from "../../lib/tennis_rules";

const COURT = { x: 48, y: 104, w: 704, h: 286 };
const NET_X = COURT.x + COURT.w / 2;
const SINGLES_INSET = 30;
const SERVICE_DEPTH = 142;
const NET_H = 48;
const MOVE_SPEED = 205;
const TARGET_GAMES = 2;
const GRAVITY = 540;
const SWING_WINDOW = 0.24;

type Difficulty = "easy" | "normal" | "hard";

// Only the computer opponent uses these settings. Hard preserves the original AI.
const AI_LEVELS = {
  easy: {
    moveSpeed: 110,
    reactionTime: 0.3,
    prediction: 0,
    reach: 44,
    shotSpeed: 300,
    rallyAcceleration: 0,
    maxAcceleration: 0,
    lift: 270,
    serveLift: 250,
    cornerAim: 0,
  },
  normal: {
    moveSpeed: 140,
    reactionTime: 0.15,
    prediction: 0.06,
    reach: 50,
    shotSpeed: 330,
    rallyAcceleration: 3,
    maxAcceleration: 40,
    lift: 250,
    serveLift: 220,
    cornerAim: 0.45,
  },
  hard: {
    moveSpeed: 168,
    reactionTime: 0,
    prediction: 0.12,
    reach: 58,
    shotSpeed: 350,
    rallyAcceleration: 6,
    maxAcceleration: 95,
    lift: 230,
    serveLift: 190,
    cornerAim: 1,
  },
} satisfies Record<Difficulty, Record<string, number>>;

type Side = "player" | "ai";
type Phase = "ready" | "rally" | "point" | "finished";

interface Robot {
  x: number;
  y: number;
  swing: number;
  hitCooldown: number;
}

interface TennisBall {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  bounces: number;
  lastHitter: Side;
  trail: Array<{ x: number; y: number; z: number }>;
}

export function makeRoboTennis(): Stage {
  let g!: GameContext;
  const particles = new Particles();
  const player: Robot = { x: 132, y: 247, swing: 0, hitCooldown: 0 };
  const ai: Robot = { x: 668, y: 247, swing: 0, hitCooldown: 0 };
  const ball: TennisBall = {
    x: player.x + 28,
    y: player.y,
    z: 28,
    vx: 0,
    vy: 0,
    vz: 0,
    bounces: 0,
    lastHitter: "player",
    trail: [],
  };

  let phase: Phase = "ready";
  let phaseTimer = 0;
  let scorePlayer = 0;
  let scoreAi = 0;
  let pointsPlayer = 0;
  let pointsAi = 0;
  let pointsPlayedInGame = 0;
  let serveAttempt = 0;
  let serveActive = false;
  let lastShotWasServe = false;
  let serveFromTop = false;
  let serveTargetY = COURT.y + COURT.h / 2 - 55;
  let rallyHits = 0;
  let bestRally = 0;
  let elapsed = 0;
  let animTime = 0;
  let lastBoostP1 = false;
  let lastBoostP2 = false;
  let pointText = "";
  let pointWinner: Side | null = null;
  let pubAcc = 0;
  let mode2P = false;
  let difficulty: Difficulty = "easy";
  let aiReactionTimer = 0;
  let overlayPanel: OverlayPanelHandle | null = null;
  let disposeLangSync: (() => void) | null = null;
  let pointerActionPending = false;
  let onPointerMove: ((event: PointerEvent) => void) | null = null;
  let onPointerDown: ((event: PointerEvent) => void) | null = null;

  function clearPendingPointerAction(): void {
    pointerActionPending = false;
  }

  function onVisibilityChange(): void {
    if (document.hidden) clearPendingPointerAction();
  }

  function reset(): void {
    player.x = 132;
    player.y = 247;
    player.swing = 0;
    player.hitCooldown = 0;
    ai.x = 668;
    ai.y = 247;
    ai.swing = 0;
    ai.hitCooldown = 0;
    scorePlayer = 0;
    scoreAi = 0;
    pointsPlayer = 0;
    pointsAi = 0;
    pointsPlayedInGame = 0;
    serveAttempt = 0;
    serveActive = false;
    lastShotWasServe = false;
    serveFromTop = false;
    serveTargetY = COURT.y + COURT.h / 2 - 55;
    rallyHits = 0;
    bestRally = 0;
    elapsed = 0;
    animTime = 0;
    lastBoostP1 = false;
    lastBoostP2 = false;
    pointText = "";
    pointWinner = null;
    pubAcc = 0;
    pointerActionPending = false;
    particles.reset();
    phase = "ready";
    phaseTimer = 0.9;
    prepareServe();
    twoPlayer.resetEdges();
    g.ghost.startRecording();
    g.setStatus(t("robo_tennis.status.ready"), "");
  }

  function init(ctx: GameContext): void {
    g = ctx;
    overlayPanel?.dispose();
    disposeLangSync?.();
    overlayPanel = makeOverlayPanel(
      g.overlay,
      [
        {
          kind: "choice",
          label: () => t("robo_tennis.overlay.players"),
          choices: [
            { key: "1p", label: () => t("robo_tennis.overlay.1p") },
            { key: "2p", label: () => t("robo_tennis.overlay.2p") },
          ],
          active: () => (mode2P ? "2p" : "1p"),
          onSelect: (key) => setMode2P(key === "2p"),
        },
        {
          kind: "choice",
          label: () => t("robo_tennis.overlay.difficulty"),
          choices: [
            { key: "easy", label: () => t("robo_tennis.overlay.easy") },
            { key: "normal", label: () => t("robo_tennis.overlay.normal") },
            { key: "hard", label: () => t("robo_tennis.overlay.hard") },
          ],
          active: () => difficulty,
          visible: () => !mode2P,
          dividerBefore: true,
          onSelect: (key) => {
            if (key !== "easy" && key !== "normal" && key !== "hard") return;
            if (difficulty === key) return;
            difficulty = key;
            overlayPanel?.refresh();
            g.sfx.click();
            (g.resetStage ?? reset)();
          },
        },
      ],
      { placement: "dock" },
    );
    disposeLangSync = onLangChange(() => overlayPanel?.refresh());
    twoPlayer.installToggleListener();
    twoPlayer.setActive(true);
    const movePlayerToPointer = (event: PointerEvent): void => {
      if (phase === "ready" && servingSide() === "player") return;
      const rect = g.canvas.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * W;
      const y = ((event.clientY - rect.top) / rect.height) * H;
      player.x = Math.max(COURT.x + 28, Math.min(NET_X - 42, x));
      player.y = Math.max(COURT.y + 24, Math.min(COURT.y + COURT.h - 24, y));
    };
    onPointerMove = (event) => {
      if (isStageInteractionBlocked()) return;
      if (event.pointerType === "mouse") movePlayerToPointer(event);
    };
    onPointerDown = (event) => {
      if (isStageInteractionBlocked()) return;
      event.preventDefault();
      movePlayerToPointer(event);
      pointerActionPending = true;
    };
    g.canvas.addEventListener("pointermove", onPointerMove);
    g.canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("blur", clearPendingPointerAction);
    document.addEventListener("visibilitychange", onVisibilityChange);
    reset();
  }

  function setMode2P(active: boolean): void {
    if (mode2P === active) return;
    mode2P = active;
    overlayPanel?.refresh();
    g.sfx.click();
    (g.resetStage ?? reset)();
  }

  function prepareServe(secondServe = false): void {
    aiReactionTimer = 0;
    const side = servingSide();
    const server = side === "player" ? player : ai;
    if (!secondServe) serveAttempt = 0;
    serveActive = false;
    serveFromTop = side === "player" ? pointsPlayedInGame % 2 === 1 : pointsPlayedInGame % 2 === 0;
    serveTargetY = COURT.y + COURT.h / 2 + (serveFromTop ? 55 : -55);
    server.x = side === "player" ? COURT.x + 64 : COURT.x + COURT.w - 64;
    server.y = COURT.y + COURT.h / 2 + (serveFromTop ? -70 : 70);
    const dir = side === "player" ? 1 : -1;
    ball.x = server.x + dir * 28;
    ball.y = server.y;
    ball.z = 28;
    ball.vx = 0;
    ball.vy = 0;
    ball.vz = 0;
    ball.bounces = 0;
    ball.lastHitter = servingSide();
    lastShotWasServe = false;
    ball.trail.length = 0;
    rallyHits = 0;
  }

  function servingSide(): Side {
    return (scorePlayer + scoreAi) % 2 === 0 ? "player" : "ai";
  }

  function serve(side: Side): void {
    if (phase !== "ready" || side !== servingSide()) return;
    phase = "rally";
    const server = side === "player" ? player : ai;
    const dir = side === "player" ? 1 : -1;
    ball.x = server.x + dir * 30;
    ball.y = server.y;
    ball.z = 42;
    ball.vz = side === "ai" && !mode2P ? AI_LEVELS[difficulty].serveLift : 190;
    if (side === "player" && !mode2P) aiReactionTimer = AI_LEVELS[difficulty].reactionTime;
    const flightTime = (ball.vz + Math.sqrt(ball.vz * ball.vz + 2 * GRAVITY * ball.z)) / GRAVITY;
    const targetX = NET_X + dir * SERVICE_DEPTH * 0.6;
    ball.vx = (targetX - ball.x) / flightTime;
    ball.vy = (serveTargetY - ball.y) / flightTime;
    ball.lastHitter = side;
    ball.bounces = 0;
    serveActive = true;
    lastShotWasServe = true;
    rallyHits = 1;
    bestRally = Math.max(bestRally, rallyHits);
    server.swing = 0.18;
    server.hitCooldown = 0.35;
    g.sfx.start();
    g.setStatus(
      serveAttempt === 0 ? t("robo_tennis.status.serve") : t("robo_tennis.status.second"),
      "",
    );
  }

  function finish(): void {
    phase = "finished";
    const won = scorePlayer > scoreAi;
    const stars = mode2P ? (won ? 3 : 2) : won && scoreAi === 0 ? 3 : won ? 2 : 1;
    g.setStatus(
      won ? t("robo_tennis.status.win") : t("robo_tennis.status.lose"),
      won ? "var(--ok)" : "var(--warn)",
    );
    if (won) {
      particles.burst(player.x, player.y, "#087764", 42, 280);
      g.sfx.victory();
    }
    g.awardStars(
      stars,
      `${t("robo_tennis.stats.score")} <b>${scorePlayer} - ${scoreAi}</b> ${mode2P ? "(P1 - P2)" : "(YOU - AI)"}<br>` +
        `${t("robo_tennis.stats.rally")} <b>${bestRally}</b><br>` +
        `${t("robo_tennis.stats.time")} <b>${elapsed.toFixed(1)} s</b>`,
      undefined,
      { record: !mode2P },
    );
  }

  function pointDisplay(side: Side): string {
    const own = side === "player" ? pointsPlayer : pointsAi;
    const other = side === "player" ? pointsAi : pointsPlayer;
    return tennisPointDisplay(own, other);
  }

  function registerTennisPoint(winner: Side): boolean {
    const next = advanceTennisScore(
      {
        gamesPlayer: scorePlayer,
        gamesAi: scoreAi,
        pointsPlayer,
        pointsAi,
        pointsPlayedInGame,
      },
      winner,
      TARGET_GAMES,
    );
    scorePlayer = next.gamesPlayer;
    scoreAi = next.gamesAi;
    pointsPlayer = next.pointsPlayer;
    pointsAi = next.pointsAi;
    pointsPlayedInGame = next.pointsPlayedInGame;
    return next.gameWon;
  }

  function serviceFault(): void {
    if (!serveActive) return;
    serveActive = false;
    ball.vx = 0;
    ball.vy = 0;
    ball.vz = 0;
    if (serveAttempt === 0) {
      serveAttempt = 1;
      phase = "ready";
      phaseTimer = 0.55;
      prepareServe(true);
      g.sfx.bump();
      g.setStatus(t("robo_tennis.status.fault"), "var(--warn)");
      return;
    }
    const receiver = otherTennisSide(servingSide());
    awardPoint(receiver, t("robo_tennis.result.double_fault"));
  }

  function awardPoint(winner: Side, reason: string): void {
    if (phase !== "rally") return;
    phase = "point";
    serveActive = false;
    phaseTimer = 1.25;
    pointWinner = winner;
    const gameWon = registerTennisPoint(winner);
    const winnerLabel = winner === "player" ? (mode2P ? "P1" : "YOU") : mode2P ? "P2" : "AI";
    pointText = gameWon
      ? `${t("robo_tennis.result.game")} ${winnerLabel}`
      : `${reason} · ${winnerLabel} POINT`;
    ball.vx = 0;
    ball.vy = 0;
    ball.vz = 0;
    if (winner === "player") {
      particles.burst(ball.x, ball.y - ball.z, "#087764", 24, 220);
      g.sfx.deliver();
    } else {
      particles.burst(ball.x, ball.y - ball.z, "#be2949", 18, 180);
      g.sfx.bump();
    }
    g.setStatus(pointText, winner === "player" ? "var(--ok)" : "var(--warn)");
  }

  function requestSwing(side: Side, robot: Robot): void {
    if (phase === "ready" && side === servingSide() && phaseTimer <= 0) {
      serve(side);
      return;
    }
    if (phase !== "rally" || robot.hitCooldown > 0) return;
    robot.swing = SWING_WINDOW;
    robot.hitCooldown = 0.28;
    g.sfx.click();
  }

  function tryHumanHit(side: Side, robot: Robot, input: twoPlayer.PlayerInput): void {
    const incoming = side === "player" ? ball.vx < -40 : ball.vx > 40;
    if (
      robot.swing <= 0 ||
      !incoming ||
      serveActive ||
      ball.z < 5 ||
      ball.z > 105 ||
      Math.hypot(ball.x - robot.x, ball.y - robot.y) > 64
    ) {
      return;
    }
    const opponent = side === "player" ? ai : player;
    const targetY = input.fwd
      ? COURT.y + 58
      : input.back
        ? COURT.y + COURT.h - 58
        : opponent.y < COURT.y + COURT.h / 2
          ? COURT.y + COURT.h - 72
          : COURT.y + 72;
    const distance = Math.hypot(ball.x - robot.x, ball.y - robot.y);
    const quality = Math.max(0.55, 1 - distance / 115);
    const dir = side === "player" ? 1 : -1;
    ball.vx = dir * (385 + quality * 105);
    ball.vy = (targetY - ball.y) * 1.05;
    ball.vz = 222 + quality * 45;
    ball.lastHitter = side;
    ball.bounces = 0;
    lastShotWasServe = false;
    if (side === "player" && !mode2P) aiReactionTimer = AI_LEVELS[difficulty].reactionTime;
    ball.x = robot.x + dir * 26;
    robot.swing = 0;
    rallyHits++;
    bestRally = Math.max(bestRally, rallyHits);
    particles.burst(ball.x, ball.y - ball.z, side === "player" ? "#075f93" : "#b22c7a", 12, 145);
    g.sfx.pickup();
    g.publish(
      "/racket/swing",
      `data: ${JSON.stringify(`side=${side} quality=${quality.toFixed(2)}`)}`,
    );
  }

  function updateHuman(side: Side, robot: Robot, input: twoPlayer.PlayerInput, dt: number): void {
    const dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const dy = (input.back ? 1 : 0) - (input.fwd ? 1 : 0);
    const len = Math.hypot(dx, dy) || 1;
    const lockedForServe = phase === "ready" && side === servingSide();
    if (!lockedForServe) {
      robot.x += (dx / len) * MOVE_SPEED * dt;
      robot.y += (dy / len) * MOVE_SPEED * dt;
    }
    const minX = side === "player" ? COURT.x + 28 : NET_X + 42;
    const maxX = side === "player" ? NET_X - 42 : COURT.x + COURT.w - 28;
    robot.x = Math.max(minX, Math.min(maxX, robot.x));
    robot.y = Math.max(COURT.y + 24, Math.min(COURT.y + COURT.h - 24, robot.y));

    const wasBoost = side === "player" ? lastBoostP1 : lastBoostP2;
    if (input.actionEdge || (input.boost && !wasBoost)) requestSwing(side, robot);
    if (side === "player") lastBoostP1 = input.boost;
    else lastBoostP2 = input.boost;
    tryHumanHit(side, robot, input);
  }

  function updateAi(dt: number): void {
    if (phase === "ready" && servingSide() === "ai") return;
    const settings = AI_LEVELS[difficulty];
    aiReactionTimer = Math.max(0, aiReactionTimer - dt);
    const homeX = COURT.x + COURT.w - 90;
    let targetX = homeX;
    let targetY = COURT.y + COURT.h / 2;
    if (phase === "rally" && ball.x > NET_X - 35 && aiReactionTimer <= 0) {
      targetY = ball.y + ball.vy * settings.prediction;
    }
    const dx = targetX - ai.x;
    const dy = targetY - ai.y;
    const dist = Math.hypot(dx, dy) || 1;
    const aiSpeed = settings.moveSpeed;
    ai.x += (dx / dist) * Math.min(dist, aiSpeed * dt);
    ai.y += (dy / dist) * Math.min(dist, aiSpeed * dt);
    ai.x = Math.max(NET_X + 42, Math.min(COURT.x + COURT.w - 28, ai.x));
    ai.y = Math.max(COURT.y + 24, Math.min(COURT.y + COURT.h - 24, ai.y));

    if (
      phase === "rally" &&
      ai.hitCooldown <= 0 &&
      aiReactionTimer <= 0 &&
      ball.vx > 0 &&
      !serveActive &&
      ball.z >= 4 &&
      ball.z < 94 &&
      Math.hypot(ball.x - ai.x, ball.y - ai.y) < settings.reach
    ) {
      ai.swing = 0.22;
      ai.hitCooldown = 0.42;
      const cornerY = player.y < COURT.y + COURT.h / 2 ? COURT.y + COURT.h - 64 : COURT.y + 64;
      const gentleY = Math.max(COURT.y + 80, Math.min(COURT.y + COURT.h - 80, player.y));
      const targetY = gentleY + (cornerY - gentleY) * settings.cornerAim;
      ball.vx = -(
        settings.shotSpeed +
        Math.min(settings.maxAcceleration, rallyHits * settings.rallyAcceleration)
      );
      ball.vy = (targetY - ball.y) * 0.92 + (Math.random() - 0.5) * 35;
      ball.vz = settings.lift;
      ball.lastHitter = "ai";
      ball.bounces = 0;
      lastShotWasServe = false;
      ball.x = ai.x - 25;
      rallyHits++;
      bestRally = Math.max(bestRally, rallyHits);
      particles.burst(ball.x, ball.y - ball.z, "#b22c7a", 10, 130);
      g.sfx.pickup();
      g.publish("/racket/swing", 'data: "side=ai quality=0.82"');
    }
  }

  function updateBall(dt: number): void {
    if (phase !== "rally") return;
    const oldX = ball.x;
    const oldY = ball.y;
    const oldZ = ball.z;
    const oldVx = ball.vx;
    const oldVy = ball.vy;
    const oldVz = ball.vz;
    ball.trail.push({ x: ball.x, y: ball.y, z: ball.z });
    if (ball.trail.length > 18) ball.trail.shift();
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.z += ball.vz * dt - 0.5 * GRAVITY * dt * dt;
    ball.vz -= GRAVITY * dt;

    // Judge the ball at the exact instant it crosses the net plane so the
    // result does not change with the rendering frame rate.
    const netCrossingHeight = tennisHeightAtCrossing(
      { x: oldX, z: oldZ },
      { x: oldVx, z: oldVz },
      NET_X,
      GRAVITY,
      dt,
    );
    if (netCrossingHeight !== null && netCrossingHeight < NET_H) {
      if (serveActive) serviceFault();
      else awardPoint(otherTennisSide(ball.lastHitter), t("robo_tennis.result.net"));
      return;
    }

    if (ball.z <= 0 && ball.vz < 0) {
      const landing = tennisGroundContact(
        { x: oldX, y: oldY, z: oldZ },
        { x: oldVx, y: oldVy, z: oldVz },
        GRAVITY,
        dt,
      );
      if (landing) {
        ball.x = landing.x;
        ball.y = landing.y;
        ball.vz = landing.vz;
      }
      ball.z = 0;
      if (serveActive) {
        const validServe = isInsideDiagonalServiceBox(
          ball.x,
          ball.y,
          servingSide(),
          serveFromTop,
          COURT,
          NET_X,
          SINGLES_INSET,
          SERVICE_DEPTH,
        );
        if (!validServe) {
          serviceFault();
          return;
        }
        serveActive = false;
        g.setStatus(t("robo_tennis.status.rally"), "");
      }
      const inside = isInsideSingles(ball.x, ball.y, COURT, SINGLES_INSET);
      const landingResult = resolveTennisLanding(
        ball.lastHitter,
        ball.bounces,
        inside,
        lastShotWasServe,
      );
      if (landingResult) {
        awardPoint(landingResult.winner, t(`robo_tennis.result.${landingResult.reason}`));
        return;
      }
      ball.bounces = 1;
      ball.vz = Math.max(155, Math.abs(ball.vz) * 0.72);
      ball.vx *= 0.94;
      ball.vy *= 0.94;
      particles.burst(ball.x, ball.y, "#fef3c7", 7, 70);
      g.sfx.click();
    }

    // End balls that have travelled beyond the playable view. Before the
    // first bounce this is an out; after a valid bounce it is a missed return.
    if (ball.x < COURT.x - 130 || ball.x > COURT.x + COURT.w + 130) {
      if (serveActive) serviceFault();
      else {
        const exit = resolveTennisBallExit(ball.lastHitter, ball.bounces, lastShotWasServe);
        awardPoint(exit.winner, t(`robo_tennis.result.${exit.reason}`));
      }
    }
  }

  function update(dt: number): void {
    // Terminal input capture keeps simulation updates running, so discard queued
    // pointer actions before they can be consumed by this frame.
    if (isStageInteractionBlocked()) clearPendingPointerAction();
    if (twoPlayer.pollToggleEdge()) setMode2P(!mode2P);
    animTime += dt;
    particles.update(dt);
    if (player.swing > 0) player.swing = Math.max(0, player.swing - dt);
    if (ai.swing > 0) ai.swing = Math.max(0, ai.swing - dt);
    if (player.hitCooldown > 0) player.hitCooldown = Math.max(0, player.hitCooldown - dt);
    if (ai.hitCooldown > 0) ai.hitCooldown = Math.max(0, ai.hitCooldown - dt);
    if (phase === "finished") return;
    elapsed += dt;

    if (phase === "ready") {
      const side = servingSide();
      const isHumanServer = side === "player" || mode2P;
      const laneDirection = serveFromTop ? 1 : -1;
      const targetOffset = isHumanServer ? 55 + Math.sin(animTime * 2.6) * 78 : 55;
      serveTargetY = COURT.y + COURT.h / 2 + laneDirection * targetOffset;
    }

    const polledP1 = twoPlayer.pollP1({ arrowKeys: !mode2P });
    const p1Input = pointerActionPending
      ? { ...polledP1, action: true, actionEdge: true }
      : polledP1;
    pointerActionPending = false;
    updateHuman("player", player, p1Input, dt);
    if (mode2P) {
      const p2Input = twoPlayer.pollP2();
      updateHuman("ai", ai, p2Input, dt);
    } else {
      updateAi(dt);
    }
    updateBall(dt);

    if (phase === "ready") {
      const side = servingSide();
      const server = side === "player" ? player : ai;
      ball.x = server.x + (side === "player" ? 28 : -28);
      ball.y = server.y;
      phaseTimer = Math.max(0, phaseTimer - dt);
      if (phaseTimer <= 0) {
        if (side === "ai" && !mode2P) serve("ai");
        else
          g.setStatus(
            serveAttempt === 0
              ? t("robo_tennis.status.serve_prompt")
              : t("robo_tennis.status.second_prompt"),
            "",
          );
      }
    } else if (phase === "point") {
      phaseTimer -= dt;
      if (phaseTimer <= 0) {
        if (scorePlayer >= TARGET_GAMES || scoreAi >= TARGET_GAMES) finish();
        else {
          prepareServe();
          phase = "ready";
          phaseTimer = 0.8;
          pointText = "";
          pointWinner = null;
          g.setStatus(t("robo_tennis.status.ready"), "");
        }
      }
    }

    pubAcc += dt;
    if (pubAcc >= 0.1) {
      pubAcc = 0;
      g.publish(
        "/tennis/ball/pose",
        `x=${((ball.x - NET_X) / 100).toFixed(2)} y=${((ball.y - (COURT.y + COURT.h / 2)) / 100).toFixed(2)} z=${(ball.z / 100).toFixed(2)}`,
      );
    }
    g.setHud([
      `GAMES  ${mode2P ? "P1" : "YOU"} ${scorePlayer} - ${scoreAi} ${mode2P ? "P2" : "AI"}`,
      `POINT  ${pointDisplay("player")} - ${pointDisplay("ai")}`,
      `SERVE  ${servingSide() === "player" ? (mode2P ? "P1" : "YOU") : mode2P ? "P2" : "AI"} · ${serveAttempt === 0 ? "1ST" : "2ND"}`,
      `RALLY  ${rallyHits}`,
      `BALL   z=${(ball.z / 100).toFixed(2)} m`,
      `TRACK  (${Math.round(ball.x)}, ${Math.round(ball.y)})`,
    ]);
  }

  function drawCourt(c: CanvasRenderingContext2D): void {
    clearBackground(c);
    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, stageColor("#dcecf9"));
    bg.addColorStop(1, stageColor("#edf6f4"));
    c.fillStyle = stageColor(bg);
    c.fillRect(0, 0, W, H);

    // Arena glow.
    c.fillStyle = stageColor("rgba(7, 95, 147, 0.05)");
    for (let x = 20; x < W; x += 40) c.fillRect(x, 0, 1, H);
    for (let y = 20; y < H; y += 40) c.fillRect(0, y, W, 1);

    c.fillStyle = stageColor("#cce7df");
    c.strokeStyle = stageColor("#075f93");
    c.lineWidth = 3;
    c.beginPath();
    c.roundRect(COURT.x, COURT.y, COURT.w, COURT.h, 8);
    c.fill();
    c.stroke();

    // Regulation-style tennis markings: doubles alleys, singles court,
    // service lines and a center service line only between those lines.
    c.fillStyle = stageColor("rgba(56, 117, 98, 0.08)");
    c.fillRect(NET_X, COURT.y, COURT.w / 2, COURT.h);
    c.strokeStyle = stageColor("rgba(39,100,78,0.8)");
    c.lineWidth = 2;
    const singlesTop = COURT.y + SINGLES_INSET;
    const singlesBottom = COURT.y + COURT.h - SINGLES_INSET;
    const serviceLeft = NET_X - SERVICE_DEPTH;
    const serviceRight = NET_X + SERVICE_DEPTH;

    if (phase === "ready" || serveActive) {
      const targetTop = !serveFromTop;
      const targetX = servingSide() === "player" ? NET_X : serviceLeft;
      const targetW = SERVICE_DEPTH;
      const targetY = targetTop ? singlesTop : COURT.y + COURT.h / 2;
      const targetH = COURT.h / 2 - SINGLES_INSET;
      c.fillStyle = themeColor("rgba(146, 91, 0, 0.2)", "rgba(250, 204, 21, 0.16)");
      c.fillRect(targetX, targetY, targetW, targetH);

      if (phase === "ready") {
        const aimX = NET_X + (servingSide() === "player" ? 1 : -1) * SERVICE_DEPTH * 0.6;
        const validAim = isInsideDiagonalServiceBox(
          aimX,
          serveTargetY,
          servingSide(),
          serveFromTop,
          COURT,
          NET_X,
          SINGLES_INSET,
          SERVICE_DEPTH,
        );
        c.strokeStyle = stageColor(validAim ? "#925b00" : "#be2949");
        c.lineWidth = 2;
        c.beginPath();
        c.arc(aimX, serveTargetY, 10, 0, Math.PI * 2);
        c.moveTo(aimX - 15, serveTargetY);
        c.lineTo(aimX + 15, serveTargetY);
        c.moveTo(aimX, serveTargetY - 15);
        c.lineTo(aimX, serveTargetY + 15);
        c.stroke();
      }
    }

    c.strokeStyle = stageColor("rgba(39,100,78,0.8)");
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(COURT.x, singlesTop);
    c.lineTo(COURT.x + COURT.w, singlesTop);
    c.moveTo(COURT.x, singlesBottom);
    c.lineTo(COURT.x + COURT.w, singlesBottom);
    c.moveTo(serviceLeft, singlesTop);
    c.lineTo(serviceLeft, singlesBottom);
    c.moveTo(serviceRight, singlesTop);
    c.lineTo(serviceRight, singlesBottom);
    c.moveTo(serviceLeft, COURT.y + COURT.h / 2);
    c.lineTo(serviceRight, COURT.y + COURT.h / 2);
    c.stroke();
    // Center marks on both baselines.
    c.beginPath();
    c.moveTo(COURT.x, COURT.y + COURT.h / 2 - 7);
    c.lineTo(COURT.x + 10, COURT.y + COURT.h / 2 - 7);
    c.moveTo(COURT.x + COURT.w, COURT.y + COURT.h / 2 + 7);
    c.lineTo(COURT.x + COURT.w - 10, COURT.y + COURT.h / 2 + 7);
    c.stroke();

    // Net shadow, posts and mesh.
    c.fillStyle = stageColor("rgba(0,0,0,0.2)");
    c.fillRect(NET_X + 5, COURT.y - 8, 12, COURT.h + 16);
    c.fillStyle = stageColor("#dbeafe");
    c.fillRect(NET_X - 3, COURT.y - 12, 6, COURT.h + 24);
    c.strokeStyle = stageColor("rgba(15, 23, 42, 0.65)");
    c.lineWidth = 1;
    for (let y = COURT.y; y <= COURT.y + COURT.h; y += 10) {
      c.beginPath();
      c.moveTo(NET_X - 3, y);
      c.lineTo(NET_X + 3, y + 5);
      c.stroke();
    }
    c.fillStyle = stageColor("#925b00");
    c.beginPath();
    c.arc(NET_X, COURT.y - 12, 6, 0, Math.PI * 2);
    c.arc(NET_X, COURT.y + COURT.h + 12, 6, 0, Math.PI * 2);
    c.fill();
  }

  function drawRobotWithRacket(c: CanvasRenderingContext2D, robot: Robot, side: Side): void {
    const facing = side === "player" ? 0 : Math.PI;
    c.save();
    c.translate(robot.x, robot.y);
    c.rotate(facing);
    c.scale(1.75, 1.75);
    drawRobotBody(c, 0, animTime, side === "player" ? getRobotColor() : DEFAULT_ROBOT_COLOR);
    c.restore();

    const swingProgress = robot.swing > 0 ? 1 - robot.swing / SWING_WINDOW : 0;
    const angle =
      side === "player"
        ? robot.swing > 0
          ? -1.4 + swingProgress * 2.4
          : -0.85
        : robot.swing > 0
          ? Math.PI + 1.4 - swingProgress * 2.4
          : Math.PI + 0.85;
    const handX = robot.x + (side === "player" ? 18 : -18);
    const handY = robot.y - 4;
    c.save();
    c.translate(handX, handY);
    c.rotate(angle);
    c.strokeStyle = stageColor(side === "player" ? "#925b00" : "#b22c7a");
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(28, 0);
    c.stroke();
    c.strokeStyle = stageColor("#172b4d");
    c.lineWidth = 3;
    c.beginPath();
    c.ellipse(39, 0, 13, 18, 0, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = stageColor("rgba(88,106,130,0.6)");
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(28, 0);
    c.lineTo(50, 0);
    c.moveTo(39, -15);
    c.lineTo(39, 15);
    c.stroke();
    c.restore();

    c.fillStyle = stageColor(side === "player" ? "#075f93" : "#b22c7a");
    c.font = "800 8px ui-monospace, monospace";
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    drawCanvasLabel(
      c,
      side === "player" ? (mode2P ? "P1" : "YOU") : mode2P ? "P2" : "AI",
      robot.x,
      robot.y + 34,
    );
  }

  function drawBall(c: CanvasRenderingContext2D): void {
    c.save();
    for (let i = 0; i < ball.trail.length; i++) {
      const p = ball.trail[i];
      c.globalAlpha = ((i + 1) / ball.trail.length) * (getTheme() === "light" ? 0.65 : 0.22);
      c.fillStyle = themeColor("#5f7a14", "#fef08a");
      c.beginPath();
      c.arc(p.x, p.y - p.z * 0.42, 2 + i * 0.08, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    c.fillStyle = stageColor(`rgba(0,0,0,${Math.max(0.08, 0.3 - ball.z / 500)})`);
    c.beginPath();
    c.ellipse(ball.x, ball.y + 6, 10 + ball.z * 0.025, 5, 0, 0, Math.PI * 2);
    c.fill();
    const screenY = ball.y - ball.z * 0.42;
    c.shadowColor = stageColor("#fef08a");
    c.shadowBlur = 12;
    c.fillStyle = stageColor("#d9f99d");
    c.beginPath();
    c.arc(ball.x, screenY, 7, 0, Math.PI * 2);
    c.fill();
    c.shadowBlur = 0;
    if (getTheme() === "light") {
      c.strokeStyle = "#425c0a";
      c.lineWidth = 2;
      c.stroke();
    }
    c.strokeStyle = stageColor("#65a30d");
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(ball.x - 2, screenY, 4, -1.2, 1.2);
    c.stroke();
    c.restore();
  }

  function drawHud(c: CanvasRenderingContext2D): void {
    c.save();
    c.fillStyle = withA(theme.scrim, 0.86);
    c.strokeStyle = stageColor("rgba(7, 95, 147, 0.4)");
    c.lineWidth = 1;
    c.beginPath();
    c.roundRect(18, 14, 350, 58, 10);
    c.fill();
    c.stroke();
    c.fillStyle = stageColor("#075f93");
    c.font = "900 17px ui-monospace, monospace";
    c.textAlign = "left";
    c.fillText(`${mode2P ? "P1" : "YOU"}  G${scorePlayer}  ${pointDisplay("player")}`, 34, 39);
    c.fillStyle = stageColor("#586a82");
    c.fillText("—", 174, 39);
    c.fillStyle = stageColor("#b22c7a");
    c.fillText(`${pointDisplay("ai")}  G${scoreAi}  ${mode2P ? "P2" : "AI"}`, 202, 39);
    c.fillStyle = stageColor("#172b4d");
    c.font = "700 9px ui-monospace, monospace";
    c.fillText("BEST OF 3 GAMES", 34, 58);
    c.fillStyle = stageColor("#087764");
    c.fillText(`RALLY ${rallyHits}`, 264, 58);

    c.fillStyle = withA(theme.scrim, 0.82);
    c.beginPath();
    c.roundRect(W - 174, 14, 156, 43, 9);
    c.fill();
    c.stroke();
    c.fillStyle = stageColor("#087764");
    c.font = "700 8px ui-monospace, monospace";
    c.fillText("● BALL TRACKING", W - 160, 32);
    c.fillStyle = stageColor("#586a82");
    c.fillText(`Z ${(ball.z / 100).toFixed(2)}m`, W - 160, 47);

    if (phase === "point" && pointText) {
      c.fillStyle = withA(theme.scrim, 0.8);
      c.fillRect(0, H / 2 - 31, W, 62);
      c.fillStyle = stageColor(pointWinner === "player" ? "#087764" : "#be2949");
      c.font = "900 28px ui-monospace, monospace";
      c.textAlign = "center";
      c.shadowColor = stageColor(c.fillStyle);
      c.shadowBlur = 12;
      c.fillText(pointText, W / 2, H / 2 + 9);
    }
    c.restore();
  }

  function draw(): void {
    // The shell keeps drawing while dialogs pause update(). Do not replay a
    // click queued just before the interruption when play resumes.
    if (isStageInteractionBlocked()) clearPendingPointerAction();
    const c = g.ctx;
    drawCourt(c);
    drawRobotWithRacket(c, player, "player");
    drawRobotWithRacket(c, ai, "ai");
    drawBall(c);
    particles.draw(c);
    drawHud(c);
    drawHint(c, t(mode2P ? "robo_tennis.hint2p" : "robo_tennis.hint"));
  }

  function dispose(): void {
    overlayPanel?.dispose();
    overlayPanel = null;
    disposeLangSync?.();
    disposeLangSync = null;
    twoPlayer.setActive(false);
    twoPlayer.uninstallToggleListener();
    if (onPointerMove) g.canvas.removeEventListener("pointermove", onPointerMove);
    if (onPointerDown) g.canvas.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("blur", clearPendingPointerAction);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    clearPendingPointerAction();
    onPointerMove = null;
    onPointerDown = null;
  }

  return {
    id: "robo_tennis",
    name: "Robo Tennis",
    lesson: "3D ball tracking — position, height and bounce prediction",
    lessonCmd: "ros2 topic echo /tennis/ball/pose",
    ros2: defineRos2Concept({
      title: tx(
        "3Dボール追跡 — 位置・高さ・バウンドを読む",
        "3D Ball Tracking — position, height and bounce",
      ),
      summary: tx(
        "追跡ノードがテニスボールのx・y・z座標をpublishします。移動ロボは着地点を予測してラケットを振ります。",
        "A tracking node publishes the tennis ball's x, y and z coordinates. The mobile robot predicts its landing point and swings the racket.",
      ),
      msgTypes: ["geometry_msgs/msg/PointStamped", "std_msgs/msg/String"],
      cli: [
        "ros2 topic list",
        "ros2 topic echo /tennis/ball/pose",
        "ros2 topic echo /racket/swing",
      ],
      python: "",
      realWorld: tx(
        "飛翔物体を扱うロボットでは、カメラ座標から3次元位置と速度を推定し、将来の接触位置を予測して先回りします。",
        "Robots handling flying objects estimate 3D position and velocity from cameras, then move ahead to the future contact point.",
      ),
      state: state({
        nodes: ["/ball_tracker", "/player_robot", "/return_ai"],
        topics: [
          topic("/tennis/ball/pose", "geometry_msgs/msg/PointStamped", {
            pub: ["/ball_tracker"],
            sub: ["/player_robot", "/return_ai"],
          }),
          topic("/racket/swing", "std_msgs/msg/String", {
            pub: ["/player_robot", "/return_ai"],
          }),
        ],
      }),
    }),
    init,
    update,
    draw,
    reset,
    dispose,
  };
}

export default defineStage({
  mode: "game",
  order: 14,
  diagram: `
<svg viewBox="0 0 420 120" role="img" aria-label="ball tracker publishes a 3D pose to two tennis robots">
  <defs>
    <marker id="tennis-arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
      <polygon points="0 0, 10 4, 0 8" fill="light-dark(#087764, #5eead4)"/>
    </marker>
  </defs>
  <rect x="8" y="25" width="116" height="70" rx="8" fill="light-dark(#edf3fb, #223149)" stroke="light-dark(#075f93, #7dd3fc)" stroke-width="1.5"/>
  <text x="66" y="51" text-anchor="middle" fill="light-dark(#075f93, #7dd3fc)" font-family="ui-monospace, monospace" font-size="11" font-weight="700">ball_tracker</text>
  <text x="66" y="72" text-anchor="middle" fill="light-dark(#425570, #c2cfe3)" font-family="ui-monospace, monospace" font-size="9">x / y / z</text>
  <rect x="296" y="25" width="116" height="70" rx="8" fill="light-dark(#edf3fb, #223149)" stroke="light-dark(#925b00, #fbbf24)" stroke-width="1.5"/>
  <text x="354" y="51" text-anchor="middle" fill="light-dark(#925b00, #fbbf24)" font-family="ui-monospace, monospace" font-size="11" font-weight="700">tennis robots</text>
  <text x="354" y="72" text-anchor="middle" fill="light-dark(#425570, #c2cfe3)" font-family="ui-monospace, monospace" font-size="9">move + swing</text>
  <line x1="124" y1="60" x2="294" y2="60" stroke="light-dark(#087764, #5eead4)" stroke-width="2" marker-end="url(#tennis-arrow)"/>
  <circle r="4" fill="#d9f99d" stroke="light-dark(#425c0a, #65a30d)" stroke-width="1.5">
    <animateMotion dur="1.25s" repeatCount="indefinite" path="M 130 60 Q 210 15 288 60"/>
  </circle>
  <text x="210" y="45" text-anchor="middle" fill="light-dark(#087764, #5eead4)" font-family="ui-monospace, monospace" font-size="10" font-weight="700">/tennis/ball/pose</text>
  <text x="210" y="82" text-anchor="middle" fill="light-dark(#586a82, #a4b5cd)" font-family="ui-monospace, monospace" font-size="8">geometry_msgs/PointStamped</text>
</svg>
`,
  lessonModal: {
    title: {
      ja: "ロボ・テニス — AI戦・ローカル2P対戦",
      en: "Robo Tennis — AI and local two-player matches",
    },
    learn: {
      ja: "飛んでいるボールの3次元位置とバウンドを読み取り、将来の接触位置へ移動する考え方を体験します。",
      en: "Track a flying ball in 3D and move toward its future contact point.",
    },
    goal: {
      ja: "AIまたは友達を相手に、0・15・30・40の得点で2ゲーム先取を目指しましょう。返球ミス、アウト、ネットで相手のポイントです。",
      en: "Against AI or a friend, win two games using 0, 15, 30, 40, deuce and advantage. A missed return, out, or net gives the opponent a point.",
    },
    first: {
      ja: "1PではWASD / 矢印キーで移動し、E/Space/X/左Shiftでサーブ・スイングします。2キーまたはP1のゲームパッドのYで1P/2Pを切り替えます。2PではP1はWASD、P2は矢印で移動します。P2はEnter/右Shiftで打ちます。各ゲームパッドは左スティックで移動・A/Xで打ちます。P1はマウス／タッチで移動し、クリック／タップで打つこともできます。サーブは1バウンド後に返球し、その後はボレーも可能です。",
      en: "In 1P, move with WASD / arrows and serve/swing with E/Space/X/left Shift. Switch 1P/2P with 2 or Y on pad 1. In 2P, P1 moves with WASD; P2 moves with arrows and hits with Enter/right Shift. Each pad uses the left stick to move and A/X to hit. P1 can also move with mouse/touch and hit with a click/tap. Return the serve after one bounce; volleys are allowed afterward.",
    },
  },
  strings: {
    ja: {
      "status.ready": "サービス準備 — ボールをよく見よう",
      "status.rally": "ラリー開始！ ボールの着地点へ移動",
      "status.serve": "サービス！ 斜めのサービスボックスへ",
      "status.second": "セカンドサービス！",
      "status.serve_prompt": "アクション・クリック・タップでサービス",
      "status.second_prompt": "セカンドサービス — アクションで打つ",
      "status.fault": "FAULT! セカンドサービス",
      "status.win": "MATCH WIN! ナイスラリー",
      "status.lose": "MATCH OVER — リトライでもう一戦",
      "result.net": "NET!",
      "result.out": "OUT!",
      "result.miss": "MISS!",
      "result.ace": "ACE!",
      "result.game": "GAME",
      "result.double_fault": "DOUBLE FAULT!",
      "stats.score": "スコア",
      "stats.rally": "ベストラリー",
      "stats.time": "試合時間",
      "overlay.players": "対戦モード",
      "overlay.1p": "1P vs AI",
      "overlay.difficulty": "相手の強さ（変更すると再試合）",
      "overlay.easy": "Lv.1 やさしい",
      "overlay.normal": "Lv.2 ふつう",
      "overlay.hard": "Lv.3 つよい",
      "overlay.2p": "2P 対戦",
      hint: "WASD/矢印/PAD/マウス・タッチで移動 ｜ E/Space/PAD A-X/クリック・タップで打つ ｜ 2・Y: 2P",
      hint2p:
        "P1: WASD・PAD・マウス/タッチ + E/Space/A/X/タップ ｜ P2: 矢印・PAD2 + Enter/A/X ｜ 2・Y: 1P",
    },
    en: {
      "status.ready": "Prepare to serve — watch the ball",
      "status.rally": "Rally started! Move to the landing point",
      "status.serve": "Serve! Aim for the diagonal service box",
      "status.second": "Second serve!",
      "status.serve_prompt": "Use action, click, or tap to serve",
      "status.second_prompt": "Second serve — use the action button",
      "status.fault": "FAULT! Second serve",
      "status.win": "MATCH WIN! Great rally",
      "status.lose": "MATCH OVER — retry for another match",
      "result.net": "NET!",
      "result.out": "OUT!",
      "result.miss": "MISS!",
      "result.ace": "ACE!",
      "result.game": "GAME",
      "result.double_fault": "DOUBLE FAULT!",
      "stats.score": "Score",
      "stats.rally": "Best rally",
      "stats.time": "Match time",
      "overlay.players": "Match mode",
      "overlay.difficulty": "AI level (restarts match)",
      "overlay.easy": "Lv.1 Easy",
      "overlay.normal": "Lv.2 Normal",
      "overlay.hard": "Lv.3 Hard",
      "overlay.1p": "1P vs AI",
      "overlay.2p": "2P versus",
      hint: "WASD/arrows/pad/mouse/touch: move | E/Space/pad A-X/click/tap: hit | 2 or Y: 2P",
      hint2p:
        "P1: WASD/pad/mouse/touch + E/Space/A/X/tap | P2: arrows/pad 2 + Enter/A/X | 2 or Y: 1P",
    },
  },
  build: makeRoboTennis,
});
