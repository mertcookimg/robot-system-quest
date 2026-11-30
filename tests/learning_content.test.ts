// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getLessonLearning, lessonGroupLabel, lessonLearningIds } from "../src/learning/lessons";
import { getGlossaryTerm } from "../src/learning/glossary";

const stages = JSON.parse(
  readFileSync(new URL("../src/core/stages.generated.json", import.meta.url), "utf8"),
) as Array<{ id: string; mode: string; order: number }>;
const lessons = stages.filter((stage) => stage.mode === "lesson").sort((a, b) => a.order - b.order);

test("learning guidance covers each real Lesson in its playable order", () => {
  assert.deepEqual(
    lessonLearningIds,
    lessons.map((lesson) => lesson.id),
  );
  for (const lang of ["ja", "en"] as const) {
    lessons.forEach((lesson, index) => {
      const data = getLessonLearning(lesson.id, lang)!;
      assert.ok(data, lesson.id);
      for (const key of ["purpose", "group", "observe", "question", "answer"] as const)
        assert.ok(data[key].trim().length > 0, `${lesson.id}.${key}.${lang}`);
      assert.notEqual(lessonGroupLabel(data.group, lang), data.group);
      assert.equal(data.next?.id, lessons[index + 1]?.id, `${lesson.id}.next.${lang}`);
      if (data.next) assert.ok(data.next.reason.trim());
    });
  }
});

test("every referenced term has a full name and localized meaning", () => {
  for (const id of lessonLearningIds) {
    for (const lang of ["ja", "en"] as const) {
      const data = getLessonLearning(id, lang)!;
      assert.ok(data.terms.length > 0);
      assert.equal(new Set(data.terms).size, data.terms.length);
      for (const termId of data.terms) {
        const term = getGlossaryTerm(termId, lang)!;
        assert.ok(term, `${id}: ${termId}`);
        assert.ok(term.short.trim());
        assert.ok(term.full.trim());
        assert.ok(term.meaning.trim());
        assert.notEqual(
          getGlossaryTerm(termId, "ja")!.meaning,
          getGlossaryTerm(termId, "en")!.meaning,
        );
      }
    }
  }
});

test("technical names preserve official expansions and distinguish names from acronyms", () => {
  assert.equal(getGlossaryTerm("lidar", "ja")!.full, "Light Detection and Ranging");
  assert.equal(getGlossaryTerm("ik", "en")!.full, "Inverse Kinematics");
  assert.equal(getGlossaryTerm("pubsub", "en")!.full, "Publish/Subscribe");
  assert.equal(getGlossaryTerm("vla", "en")!.full, "Vision-Language-Action");
  assert.equal(getGlossaryTerm("tf2", "ja")!.full, "tf2 — transform library");
  assert.equal(getGlossaryTerm("amcl", "ja")!.full, "Adaptive Monte Carlo Localization");
  assert.ok(getLessonLearning("localization_mission", "ja")!.terms.includes("amcl"));
  assert.match(getGlossaryTerm("amcl", "en")!.meaning, /fixed-count/);
  assert.match(getLessonLearning("mapping_mission", "en")!.answer, /known poses/);
  assert.match(getLessonLearning("vla_lab", "en")!.answer, /frozen weights/);
  assert.match(getLessonLearning("world_model", "en")!.answer, /two seconds, not at rest/);
  assert.match(
    getLessonLearning("behavior_tree", "en")!.answer,
    /does not necessarily mean arrival/,
  );
  assert.match(getLessonLearning("feedback_controller", "en")!.observe, /positive velocity/);
  assert.match(getLessonLearning("feedback_controller", "en")!.answer, /zero speed/);
});

test("navigation leads into behavior selection before images and arm lessons remain consecutive", () => {
  for (const lang of ["ja", "en"] as const) {
    assert.equal(getLessonLearning("navigation", lang)!.next?.id, "behavior_tree");
    assert.equal(getLessonLearning("behavior_tree", lang)!.next?.id, "image_processing");
    assert.equal(getLessonLearning("object_detection", lang)!.next?.id, "joint_teleop");
    assert.equal(
      getLessonLearning("behavior_tree", lang)!.group,
      getLessonLearning("navigation", lang)!.group,
    );
  }
  assert.equal(getGlossaryTerm("bt", "en")!.full, "Behavior Tree");
  assert.match(getGlossaryTerm("bt", "en")!.meaning, /running, success and failure/);
  assert.deepEqual(getLessonLearning("behavior_tree", "en")!.terms, ["bt", "fallback", "sequence"]);
});

test("unknown IDs and callers changing returned term arrays do not corrupt guidance", () => {
  for (const id of ["not-a-stage", "delivery", "toString", "__proto__"])
    assert.equal(getLessonLearning(id, "ja"), undefined);
  for (const id of ["not-a-term", "toString", "__proto__"])
    assert.equal(getGlossaryTerm(id, "ja"), undefined);
  getLessonLearning("pubsub_builder", "ja")!.terms.length = 0;
  assert.ok(getLessonLearning("pubsub_builder", "ja")!.terms.includes("pubsub"));
  const imageBasics = getLessonLearning("image_processing", "ja")!;
  assert.deepEqual(imageBasics.introTerms, []);
  assert.ok(imageBasics.terms.includes("rgb"));
  imageBasics.introTerms!.push("rgb");
  imageBasics.terms.length = 0;
  for (const lang of ["ja", "en"] as const) {
    const fresh = getLessonLearning("image_processing", lang)!;
    assert.deepEqual(fresh.introTerms, [], "An introductory term override must also be copied");
    assert.ok(fresh.terms.includes("rgb"), "Detailed terms remain independently available");
  }
});
