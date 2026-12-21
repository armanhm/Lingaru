import test from "node:test";
import assert from "node:assert/strict";
import { GAME_HOSTS, HOST_TONES, TONES, hostFor, monogram } from "./gameHosts.js";

const GAMES = ["wordScramble", "matchPairs", "genderSnap", "speedRound", "missingLetter", "listening"];

test("every game has a host, and no agent hosts twice", () => {
  assert.deepEqual(Object.keys(GAME_HOSTS).sort(), [...GAMES].sort());
  const slugs = Object.values(GAME_HOSTS);
  assert.equal(new Set(slugs).size, slugs.length);
});

test("every host has a tone of the Sky ramps, and the six use all three", () => {
  for (const slug of Object.values(GAME_HOSTS)) assert.ok(TONES.includes(HOST_TONES[slug]), slug);
  assert.deepEqual([...new Set(Object.values(GAME_HOSTS).map((s) => HOST_TONES[s]))].sort(), [...TONES].sort());
});

test("a monogram is up to two capitals from the name's words", () => {
  assert.equal(monogram("Grammar Coach"), "GC");
  assert.equal(monogram("Plume"), "P");
  assert.equal(monogram("idiom-hunter de la ville"), "IH");
  assert.equal(monogram("élan vital"), "ÉV");
  assert.equal(monogram(""), "");
  assert.equal(monogram(undefined), "");
});

test("the host is the agent of the game's slug, with its tone and monogram", () => {
  const agents = [{ slug: "grammar-coach", name: "Grammar Coach" }];
  assert.deepEqual(hostFor("genderSnap", agents), {
    slug: "grammar-coach",
    name: "Grammar Coach",
    tone: "accent",
    monogram: "GC",
  });
});

test("no host while the agents load, and none when the agent is missing", () => {
  assert.equal(hostFor("genderSnap", undefined), undefined);
  assert.equal(hostFor("genderSnap", []), null);
  assert.equal(hostFor("genderSnap", null), null);
  assert.equal(hostFor("unknownGame", [{ slug: "grammar-coach", name: "Grammar Coach" }]), null);
});
