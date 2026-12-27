// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { getTheme, theme, withA } from "../../core/theme";
import { tx } from "../../i18n";
import { clearBackground, drawRobotBody } from "../draw";
import { MAX_SAMPLES_PER_CATEGORY } from "../imitation_data";
import {
  BC_EPOCHS,
  IMITATION_DT,
  IMITATION_SPEED,
  LANE_START,
  LANE_FINISH,
  LANE_HALF_WIDTH,
  imitationSuccess,
  laneCenter,
} from "../imitation_model";
import {
  drawImitationExplainer,
  drawImitationText,
  type ImitationExplainerState,
} from "../imitation_visuals";
import { stageColor } from "../stage_colors";
import { timeInLane, type Drive } from "./drive";
import type { Comparison } from "./experiment";
import type { ImitationLab } from "./lab";
import { caseName, entrantName } from "./prompts";

const COLORS = ["#586a82", "#075f93"];

function explainerState(lab: ImitationLab): ImitationExplainerState {
  const {
    mode,
    training,
    experiment: { data, current, dirty },
  } = lab;
  const fit = training?.fit ?? (mode === "idle" && !dirty ? current : undefined);
  const example = fit?.policy.report.examples[0];
  if (fit && example)
    return {
      phase: training ? "training" : "learned",
      example,
      counts: fit.counts,
      before: fit.initialPolicy(example.observation),
      prediction: fit.policy(example.observation),
      epochs: fit.policy.report.epochs,
      totalEpochs: BC_EPOCHS,
    };
  if (mode === "idle" && data.selected.length)
    return {
      phase: "data",
      example: data.selected[0],
      counts: data.selectedCounts,
    };
  return { phase: "ready" };
}

function drawRoad(
  c: CanvasRenderingContext2D,
  drive: Drive | Comparison,
  index: number,
  robotScale = 2,
) {
  const { course, robots, trails, entrants } = drive;
  // The visible band matches the vertical distance used by the success check.
  c.beginPath();
  for (let x = LANE_START; x <= LANE_FINISH; x += 4) {
    if (x === LANE_START) c.moveTo(x, laneCenter(x, course) - LANE_HALF_WIDTH);
    else c.lineTo(x, laneCenter(x, course) - LANE_HALF_WIDTH);
  }
  for (let x = LANE_FINISH; x >= LANE_START; x -= 4)
    c.lineTo(x, laneCenter(x, course) + LANE_HALF_WIDTH);
  c.closePath();
  c.fillStyle = withA(theme.accent, getTheme() === "light" ? 0.12 : 0.07);
  c.fill();
  c.strokeStyle = withA(theme.accent, getTheme() === "light" ? 0.85 : 0.18);
  c.lineWidth = 2;
  c.stroke();
  c.beginPath();
  for (let x = LANE_START; x <= LANE_FINISH; x += 4) {
    if (x === LANE_START) c.moveTo(x, laneCenter(x, course));
    else c.lineTo(x, laneCenter(x, course));
  }
  c.setLineDash([5, 12]);
  c.strokeStyle = withA(theme.fgDim, getTheme() === "light" ? 0.85 : 0.5);
  c.lineWidth = 1.5;
  c.stroke();
  c.setLineDash([]);
  c.strokeStyle = withA(theme.accent, getTheme() === "light" ? 1 : 0.6);
  c.beginPath();
  c.moveTo(LANE_FINISH, laneCenter(LANE_FINISH, course) - LANE_HALF_WIDTH);
  c.lineTo(LANE_FINISH, laneCenter(LANE_FINISH, course) + LANE_HALF_WIDTH);
  c.stroke();
  const color = entrants ? COLORS[index] : COLORS[1];
  c.strokeStyle = stageColor(color);
  c.lineWidth = 3;
  c.lineCap = "round";
  c.beginPath();
  trails[index].forEach(([x, y], j) => (j ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.stroke();
  const robot = robots[index];
  c.save();
  c.translate(robot.x, robot.y);
  c.rotate(Math.atan2(robot.vy, IMITATION_SPEED));
  c.scale(robotScale, robotScale);
  drawRobotBody(c, 0, robot.ticks * IMITATION_DT);
  c.restore();
}

export function drawScene(c: CanvasRenderingContext2D, lab: ImitationLab) {
  const { mode, countdown, displayedResult } = lab;
  if (!lab.running && !displayedResult) {
    drawImitationExplainer(c, explainerState(lab));
    return;
  }
  const drive = displayedResult ?? lab.drive;
  const { testIndex, entrants, robots } = drive;
  const { counts } = lab.experiment.data;
  clearBackground(c);
  const title = entrants ? caseName(testIndex) : tx("操作を記録", "Record actions");
  drawImitationText(c, title, 24, 42, {
    size: 20,
    minCss: 14,
    weight: 600,
    maxWidth: 590,
    maxLines: 1,
  });
  drawImitationText(
    c,
    entrants
      ? `${displayedResult?.speed ?? lab.speed}×`
      : `${counts.manual} / ${MAX_SAMPLES_PER_CATEGORY}`,
    776,
    42,
    { size: 18, minCss: 13, align: "right", mono: true, color: "#425570" },
  );
  if (entrants) {
    for (let i = 0; i < 2; i++) {
      const x = 16 + i * 392;
      c.fillStyle = theme.canvasPanel;
      c.beginPath();
      c.roundRect(x, 76, 376, 344, 10);
      c.fill();
      drawImitationText(c, `${i === 0 ? "A" : "B"}  ${entrantName(entrants[i])}`, x + 16, 108, {
        size: 18,
        minCss: 13,
        color: COLORS[i],
        maxWidth: 344,
        maxLines: 2,
        weight: 600,
      });
      c.save();
      c.beginPath();
      c.rect(x + 8, 164, 360, 206);
      c.clip();
      c.translate(x + 8, 164);
      c.scale(0.45, 0.45);
      drawRoad(c, drive, i, 3);
      c.restore();
      const robot = robots[i];
      drawImitationText(
        c,
        robot.x >= LANE_FINISH
          ? imitationSuccess(robot)
            ? tx("成功", "Pass")
            : tx("未達", "Miss")
          : robot.outside
            ? tx("コース外", "Outside lane")
            : tx("走行中", "Driving"),
        x + 16,
        398,
        {
          size: 16,
          minCss: 12,
          maxWidth: 230,
          maxLines: 1,
          color: robot.outside ? "#be2949" : COLORS[i],
        },
      );
      drawImitationText(c, `${timeInLane([robot]).toFixed(0)}%`, x + 360, 398, {
        size: 20,
        minCss: 14,
        align: "right",
        mono: true,
        maxWidth: 100,
        maxLines: 1,
        color: COLORS[i],
      });
    }
    drawImitationText(
      c,
      tx("割合：このコースで帯の中を走った時間", "Percent: time inside this course's band"),
      24,
      465,
      { size: 16, minCss: 12, maxWidth: 752, maxLines: 1, color: "#425570" },
    );
  } else {
    drawRoad(c, drive, 0);
    const { actions } = lab.drive;
    const lastRecordedAction = actions.at(-1) ?? 0;
    const inputLabel =
      lastRecordedAction < 0 ? "↑" : lastRecordedAction > 0 ? "↓" : tx("なし", "none");
    drawImitationText(
      c,
      actions.length
        ? tx(`直近の記録：${inputLabel}`, `Last recorded: ${inputLabel}`)
        : tx("記録待ち", "Ready to record"),
      24,
      465,
      {
        size: 18,
        minCss: 13,
        color: "#425570",
        maxWidth: 360,
        maxLines: 1,
      },
    );
    drawImitationText(c, tx("右へは自動", "Forward: automatic"), 776, 465, {
      size: 18,
      minCss: 13,
      align: "right",
      color: "#425570",
      maxWidth: 360,
      maxLines: 1,
    });
  }
  if (mode === "countdown" || mode === "paused") {
    c.fillStyle = withA(theme.scrim, 0.92);
    c.beginPath();
    c.roundRect(160, 168, 480, 154, 10);
    c.fill();
    drawImitationText(
      c,
      mode === "countdown" ? String(Math.ceil(countdown)) : tx("一時停止", "Paused"),
      400,
      245,
      { size: 36, minCss: 20, align: "center", weight: 600 },
    );
  }
}
