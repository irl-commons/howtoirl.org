import test from "node:test";
import assert from "node:assert/strict";
import { matchScore } from "../src/scripts/guide-rank.ts";

// Small fixtures isolate ranking from the built-index checks.
const CORPUS = [
  ["fix-sound", "No sound or alerts", "fix no sound or alerts audio microphone muted silent mic no audio"],
  ["fix-frozen", "Picture frozen", "fix picture frozen video freeze freezing froze stuck black screen"],
  ["fix-second-link", "Second link idle", "fix second link idle second sim idle sim second phone network unused bonding"],
  ["fix-not-live", "Live, not on platform", "fix live not on platform viewers offline not live twitch youtube kick"],
  ["action-camera", "Action camera", "action camera gopro webcam usb audio usb-c hdmi capture card hero osmo"],
  ["into-obs", "Into OBS", "into obs receiver scene source browser source studio stream"],
  ["second-network", "Add a second network", "second network add another sim cellular bonding hotspot two phones"],
  ["wifi-off", "Wi-Fi off test", "tips wifi off test turn off wi-fi cellular before going live"],
  ["power-bank-idle", "Power bank idle", "tips power bank idle battery turns off shuts off low draw sleep"],
  ["clap-sync", "Clap sync", "tips clap sync audio video sync delay offset out of sync"],
  ["mic-meter", "Watch the mic meter", "tips watch the mic meter check audio levels microphone before live"],
  ["phone-setup", "Phone setup", "phone setup camera settings overheating brightness screen lock"],
  ["power", "Power", "power battery charging usb-c power bank heat overheating cable"],
  ["app-obs", "OBS Studio", "help app obs studio obs and tools windows macos linux"],
  ["app-irl-pro", "IRL Pro", "help app irl pro camera and sender android srtla"],
  ["app-moblin", "Moblin", "help app moblin camera and sender ios srtla"],
  ["app-streamerbot", "Streamer.bot", "help app streamer bot obs and tools windows automation"],
  ["app-belabox", "BELABOX", "help app belabox camera and sender linux bonding encoder"],
  ["glossary-irl", "IRL", "glossary irl in real life outdoor mobile streaming"],
  ["glossary-bframes", "B-frames", "glossary b-frames codec latency video encoding"],
  ["glossary-srtla", "SRTLA", "glossary srtla bonding protocol multiple connections srt"],
  ["something-wrong", "Something went wrong", "something went wrong troubleshoot problems checklist"]
].map(([id, title, keywords]) => ({ id, title, keywords, fix: id.startsWith("fix-") }));

function rank(query, items = CORPUS) {
  return items
    .map((item) => ({ ...item, score: matchScore(query, item.title, item.keywords, item.fix) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
}

test("Preserves exact name, symptom, title, keyword and fuzzy priorities", () => {
  const score = (title, fix = false, keywords = "") => matchScore("frozen", title, keywords, fix);
  assert.ok(score("Picture frozen", true) > score("Frozen on stream?"));
  assert.ok(score("Frozen on stream?") > score("Is it frozen?"));
  assert.ok(score("Is it frozen?") > score("Testing", false, "frozen picture"));
  assert.ok(score("Other fix", true, "frozen picture") > score("Testing", false, "frozen picture"));

  assert.ok(matchScore("OBS", "OBS", "", false) > matchScore("OBS", "OBS frozen", "", true));
  assert.ok(matchScore("OBS", "OBS frozen", "", true) > matchScore("OBS", "OBS Studio", "", false));
  assert.ok(matchScore("OBS", "OBS Studio", "", false) > matchScore("OBS", "Into OBS", "", false));

  assert.ok(matchScore("irlpro", "IRL Pro", "", false) > 0);
  assert.ok(matchScore("mobln", "Moblin", "", false) > 0);
  assert.ok(matchScore("moblni", "Moblin", "", false) > 0);
  assert.ok(matchScore("obs studo", "OBS Studio", "", false) > 0);
  assert.ok(matchScore("streamerbot", "Streamer.bot", "", false) > 0);
  assert.ok(matchScore("belbox", "BELABOX", "", false) > 0);
  assert.ok(matchScore("blbx", "BELABOX", "", false) > 0);

  assert.equal(matchScore("  ", "Picture frozen", "", true), 0);
  assert.equal(matchScore("zzzzzz", "Picture frozen", "", true), 0);
});

test("Handles natural-language questions, punctuation and contractions", () => {
  assert.equal(rank("Why is there no audio on my stream?")[0]?.id, "fix-sound");
  assert.equal(rank("My stream's frozen!")[0]?.id, "fix-frozen");
  assert.equal(rank("My stream\u2019s frozen, how do I fix it?")[0]?.id, "fix-frozen");
  assert.equal(rank("Why does my picture keep freezing?")[0]?.id, "fix-frozen");
  assert.equal(rank("I can't hear alerts!")[0]?.id, "fix-sound");
  assert.equal(rank("mic isn't working")[0]?.id, "fix-sound");
  assert.equal(rank("mic isnt working")[0]?.id, "fix-sound");
  assert.equal(rank("Why isn't my second SIM doing anything?")[0]?.id, "fix-second-link");
  assert.equal(rank("Viewers say I'm offline even though I'm live")[0]?.id, "fix-not-live");
  assert.equal(rank("Why can't viewers see my stream?")[0]?.id, "fix-not-live");
  assert.equal(rank("What's SRTLA?")[0]?.id, "glossary-srtla");
  assert.equal(rank("Audio and video are out of sync")[0]?.id, "clap-sync");
  assert.equal(rank("My power bank goes to sleep")[0]?.id, "power-bank-idle");
  assert.equal(rank("My phone's battery is draining fast")[0]?.id, "power");
});

test("Handles Wi-Fi, compounds, hyphens and spelled-out acronyms like O B S", () => {
  for (const q of ["Wi-Fi off test", "wifi off", "wi fi", "test without wi-fi", "how to do the wi-fi off test?"]) {
    assert.equal(rank(q)[0]?.id, "wifi-off", `expected wifi-off first for "${q}"`);
  }

  assert.equal(matchScore("O.B.S. Studio", "OBS Studio", "", false), 500);
  assert.equal(matchScore("O B S Studio", "OBS Studio", "", false), 500);
  assert.equal(matchScore("O-B-S Studio", "OBS Studio", "", false), 500);
  assert.equal(rank("O B S")[0]?.id, "app-obs");
  assert.equal(rank("how do I get my stream into O B S?")[0]?.id, "into-obs");
  assert.equal(rank("S.R.T.L.A.")[0]?.id, "glossary-srtla");
  assert.equal(rank("I R L Pro")[0]?.id, "app-irl-pro");
  assert.equal(rank("a u s b audio webcam gopro")[0]?.id, "action-camera");

  for (const q of ["B-frames", "b frames", "bframes", "what are b-frames?"]) {
    assert.equal(rank(q)[0]?.id, "glossary-bframes", `expected bframes first for "${q}"`);
  }

  assert.equal(rank("go pro web cam usb audio")[0]?.id, "action-camera");
  assert.equal(rank("powerbank shuts off")[0]?.id, "power-bank-idle");
  assert.equal(rank("set up phone")[0]?.id, "phone-setup");
});

test("Handles synonyms and concise keyword/phrase hints without page hardcoding", () => {
  const noSound = matchScore("no sound", "No sound or alerts", "", true);
  const noAudioNoKw = matchScore("no audio", "No sound or alerts", "", true);
  const noAudioWithKw = matchScore("no audio", "No sound or alerts", "audio microphone", true);
  const actionAudio = matchScore("no audio", "Action camera", "gopro webcam usb audio", false);

  assert.ok(noSound >= noAudioNoKw, "direct title word should score at least as high as synonym");
  assert.ok(noAudioNoKw > actionAudio, "fix symptom synonym match should outrank non-fix keyword audio");
  assert.ok(noAudioWithKw > actionAudio);
  assert.ok(
    matchScore("audio", "Audio setup", "", false) > matchScore("audio", "No sound or alerts", "audio", true),
    "plain audio prefix title should outrank synonym-only fix title when query has no negation",
  );
  assert.ok(
    matchScore("no audio", "No sound or alerts", "audio", true) > matchScore("no audio", "Audio setup", "", false),
    "negated no audio should put fix symptom above plain audio setup",
  );

  assert.equal(rank("GoPro webcam USB audio")[0]?.id, "action-camera");
  assert.equal(
    rank("Why isn't my GoPro giving USB audio in webcam mode?")[0]?.id,
    "action-camera",
  );
  assert.ok(!rank("GoPro webcam USB audio").some((r) => r.id === "fix-sound"));

  const secondSim = rank("second SIM idle");
  assert.equal(secondSim[0]?.id, "fix-second-link");
  assert.ok(
    secondSim[0].score > (secondSim.find((r) => r.id === "second-network")?.score ?? 0),
    "second link idle fix should beat general second network guide",
  );

  assert.equal(rank("video frozen")[0]?.id, "fix-frozen");
  assert.equal(rank("screen stuck")[0]?.id, "fix-frozen");
  assert.equal(rank("e-SIM unused")[0]?.id, "fix-second-link");
  assert.equal(rank("not live on Twitch")[0]?.id, "fix-not-live");
});

test("Avoids false positives on generic noise, stopwords and unrelated terms", () => {
  const noiseQueries = [
    "",
    "   ",
    "???",
    "---",
    "how do I",
    "what is the",
    "why isn't it working?",
    "a the and or",
    "zzzzzz",
    "how do I fix my coffee machine?",
    "can you help me with my taxes?",
    "my stream is making weird coffee",
    "how do I bake chocolate cake?",
    "weather forecast berlin",
    "I'm a gardener",
    "asdfghjkl",
  ];
  for (const q of noiseQueries) {
    assert.deepEqual(rank(q), [], `expected no matches for noise query "${q}"`);
  }

  // Multi-word filler with one generic site word does not dump keyword-only rows.
  assert.deepEqual(rank("please help me"), []);
  const whatIsIrl = rank("what is IRL?");
  assert.ok(whatIsIrl.some((r) => r.id === "glossary-irl"));
  assert.ok(whatIsIrl.some((r) => r.id === "app-irl-pro"));
  assert.ok(!whatIsIrl.some((r) => r.id === "fix-frozen"));

  // Short words must not trigger mid-word or gappy false positives.
  assert.equal(matchScore("car", "Action camera", "camera lens", false), 0);
  assert.equal(matchScore("dog", "Dongle", "usb modem", false), 0);
  assert.equal(matchScore("one", "Phone setup", "phone camera", false), 0);
  assert.equal(matchScore("art", "Start here", "getting started", false), 0);
  assert.equal(matchScore("speedify", "OBS Studio", "obs-studio", false), 0);
});

test("Supports Help guide filtering, type-ahead prefixes", () => {
  assert.ok(matchScore("PC", "Streaming from a PC", "", false) > 0);
  assert.ok(matchScore("PC", "Home receiver", "desktop PC", false) > 0);
  assert.equal(matchScore("PC", "Hardware", "webcam capture", false), 0);
  assert.ok(matchScore("bonidng", "Receiver", "network bonding", false) > 0);
  // Type-ahead prefixes.
  assert.ok(matchScore("no", "No sound or alerts", "", true) > 0);
  assert.ok(matchScore("no", "NOALBS", "", false) > 0);
  assert.ok(matchScore("mob", "Moblin", "", false) > 0);
  assert.ok(matchScore("fro", "Picture frozen", "", true) > 0);
  assert.ok(matchScore("m", "Moblin", "", false) > 0);
  assert.equal(matchScore("m", "Action camera", "", false), 0);

  // Help guide search reuse (fix = false, mixed titles and keywords).
  const guides = [
    { id: "g1", title: "Set up Moblin on iPhone", keywords: "moblin ios camera sender srtla", fix: false },
    { id: "g2", title: "OBS Studio scene switcher", keywords: "obs studio noalbs tools brb", fix: false },
    { id: "g3", title: "BELABOX cloud relay setup", keywords: "belabox cloud relay bonding", fix: false },
  ];
  assert.equal(rank("set up", guides)[0]?.id, "g1");
  assert.equal(rank("moblni", guides)[0]?.id, "g1");
  assert.equal(rank("obs studo", guides)[0]?.id, "g2");
  assert.equal(rank("belbox cloud", guides)[0]?.id, "g3");
});
