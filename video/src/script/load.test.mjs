import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadVoice, voiceFolder } from "./load.mjs";

const script = {
  slug: "essai",
  scenes: [{ type: "example", lines: ["Il pleuvait.", "Je lisais."] }],
};
const lines = [
  { text: "Il pleuvait.", file: "a.wav", seconds: 1.5, key: "a" },
  { text: "Je lisais.", file: "b.wav", seconds: 2, key: "b" },
];

function folder(t, { voice, files = ["a.wav", "b.wav"] }) {
  const path = mkdtempSync(join(tmpdir(), "lingaru-voice-"));
  t.after(() => rmSync(path, { recursive: true }));
  if (voice !== undefined) writeFileSync(join(path, "voice.json"), voice);
  for (const file of files) writeFileSync(join(path, file), "sound");
  return path;
}

test("a complete voice gives the timeline its real lengths and files", (t) => {
  const { voice, timeline } = loadVoice(script, folder(t, { voice: JSON.stringify({ lines }) }));
  assert.deepEqual(voice, { lines });
  assert.deepEqual(
    timeline.scenes[0].lines.map(({ frames, file }) => [frames, file]),
    [
      [45, "a.wav"],
      [60, "b.wav"],
    ],
  );
});

test("without a voice, the error gives the command that makes it", (t) => {
  assert.throws(() => loadVoice(script, folder(t, {})), /no voice\.json in .*manage\.py voice_video essai/s);
});

test("a voice that cannot be read is an error", (t) => {
  for (const voice of ["{", "null", "{}", '{"lines": 3}']) {
    assert.throws(() => loadVoice(script, folder(t, { voice })), /voice\.json is damaged.*voice_video essai/s, voice);
  }
});

test("a line without its recording, or whose file is gone, is an error", (t) => {
  const short = JSON.stringify({ lines: lines.slice(0, 1) });
  assert.throws(() => loadVoice(script, folder(t, { voice: short })), /line 2 .*has no recording/);

  const gone = folder(t, { voice: JSON.stringify({ lines }), files: ["a.wav"] });
  assert.throws(() => loadVoice(script, gone), /line 2 .*b\.wav is missing.*voice_video essai/s);
});

test("the voice is in voice/<slug> unless another folder is given", () => {
  assert.match(voiceFolder("essai"), /video\/voice\/essai$/);
  assert.equal(voiceFolder("essai", "/somewhere/else"), "/somewhere/else");
});
