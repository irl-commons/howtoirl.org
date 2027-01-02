// How the traffic flows through a setup: which part hands the video to which, over what, and what to check.
// No DOM in here. The build draws the three examples with it (src/pages/[...page].astro), and Help → Advanced draws
// the visitor's own apps with the same code. What a part can send or accept comes from IRL Commons (data-fl on Help's
// rows, written by scripts/help_advanced.py); a hop that isn't listed there says so.

export interface FlowPart {
  name: string;
  // How a sentence names it, when that isn't the name itself: "the receiver".
  said?: string;
  // camera, send, leg, net, join, hub, mix, plugin, control, beside, steer, chat or platform; empty for a part that
  // isn't in the chain.
  kind: string;
  // For video srtla, bond (IRL+'s own), rist, srt, whip and rtmp; stats when it publishes or reads a receiver's figures.
  // "bonds" when it splits a RIST stream, "own" when it bonds in its maker's own way, "plan" when the maker sells that as
  // an extra, "receiver" when it can't send to a platform itself, "scenes" when it has scenes but isn't OBS, "guest" when
  // it brings in one more camera, "spare" when it needs a part with "moblink", "belabox" when the remotes for BELABOX
  // control it, "only" when a receiver takes SRTLA but no plain SRT, "push" when it can go live itself, "cloud" when its
  // SRT comes from the maker's cloud, "unknown" for a part of your own.
  links: string[];
  // Not among the visitor's apps, but the chain needs something here.
  open?: boolean;
}

interface FlowNode {
  lines: string[];
  note: string;
  tone: string;
  open?: boolean;
  // An app that combines the connections: several lines go in, one comes out.
  combines?: boolean;
}

export interface Flow {
  nodes: FlowNode[];
  // One per gap between nodes: the protocol, or "" when none is listed.
  hops: string[];
  // How many lines the stream is split into, 0 when it isn't bonded, and the node they leave.
  strands: number;
  split: number;
  side: { lines: string[]; kind: string; from: number; to: number }[];
  words: string[];
  checks: string[];
}

const PROTOCOLS: [string, string][] = [
  ["srtla", "SRTLA"],
  ["bond", "BOND"],
  ["rist", "RIST"],
  ["srt", "SRT"],
  ["whip", "WHIP"],
  ["rtmp", "RTMP"],
];

export function listNames(names: string[], word = "and"): string {
  return names.length < 2
    ? names.join("")
    : names.slice(0, -1).join(", ") + " " + word + " " + names[names.length - 1];
}
const named = (parts: FlowPart[]) => parts.map((part) => part.name);
const say = (part: FlowPart) => part.said ?? part.name;
const all = (parts: FlowPart[]) => listNames(parts.map(say));
// "Moblin sends", "Moblin and IRL Pro send".
const does = (parts: FlowPart[], one: string, more: string) => `${all(parts)} ${parts.length > 1 ? more : one}`;
// Words start a sentence with a capital. A product name stays as its maker writes it.
const sentence = (text: string) =>
  text.replace(/(^|\. )(the|an?|another|your) /g, (_, before, word) => before + word[0].toUpperCase() + word.slice(1) + " ");
const has = (link: string) => (part: FlowPart) => part.links.includes(link);
const label = (ids: string[]) =>
  listNames(
    PROTOCOLS.filter(([id]) => ids.includes(id)).map(([, name]) => name),
    "or",
  );

const video = (part: FlowPart) => part.links.filter((id) => PROTOCOLS.some(([known]) => known === id));
// Can it send or join a bonded stream? RIST can bond, but not every app or hub uses it that way. OBS takes one stream,
// whatever its sources can read.
const bonds = (part: FlowPart) =>
  part.kind !== "mix" &&
  ["srtla", "bond", part.kind === "join" ? "rist" : "bonds", "own"].some((link) => has(link)(part));
// What is made for OBS doesn't work in a studio or a hub with scenes of its own.
const isObs = (part: FlowPart) => part.kind !== "join" && !has("scenes")(part);
// Nothing is listed that says what it accepts, such as a receiver of your own.
const blank = (part: FlowPart) => !video(part).length && !has("own")(part);
// What goes in. An SRTLA receiver passes plain SRT on, but some take nothing but SRTLA themselves.
const intake = (part: FlowPart): FlowPart =>
  has("only")(part) ? { ...part, links: part.links.filter((id) => id !== "srt") } : part;
const RECEIVER: FlowPart = {
  name: "SRTLA receiver",
  said: "an SRTLA receiver",
  kind: "join",
  links: ["srtla", "srt", "stats"],
  open: true,
};
// The protocols listed for every part; null when one of them has none listed, so nothing can be said.
function shared(parts: FlowPart[]): string[] | null {
  if (!parts.length || parts.some((part) => !video(part).length)) return null;
  return video(parts[0]).filter((id) => parts.every(has(id)));
}

export function flowOf(given: FlowPart[]): Flow {
  // A spare phone with Moblink adds nothing until an app, or moblink-rust on the encoder, can use it.
  const alone = given.some((part) => part.kind === "send") && !given.some(has("moblink"));
  const idle = (part: FlowPart) => alone && has("spare")(part);
  // Bonding that is an extra at its maker counts once there is a second connection.
  const second = given.some((part) => part.kind === "leg" && !has("srtla")(part) && !idle(part));
  const parts = given.map((part) => (second && has("plan")(part) ? { ...part, links: [...part.links, "own"] } : part));
  const of = (...kinds: string[]) => parts.filter((part) => kinds.includes(part.kind));
  const senders = of("send");
  const cameras = of("camera");
  const nets = of("net");
  const guests = of("plugin").filter(has("guest"));
  const plugins = of("plugin").filter((part) => !guests.includes(part));
  const control = of("control");
  const beside = of("beside");
  const steer = of("steer");
  const chat = of("chat");
  // Receivers come first, and the ones that join a bonded stream before the others. Hubs and OBS follow in the order
  // they were added.
  const path = [...of("join").sort((a, b) => Number(bonds(b)) - Number(bonds(a))), ...of("hub", "mix")].map((part) =>
    // OBS accepts what its sources can read.
    part.kind === "mix" && isObs(part)
      ? { ...part, links: [...part.links, ...plugins.flatMap((plugin) => plugin.links)] }
      : part,
  );
  // A backpack sends SRTLA to a receiver, never straight to OBS or a platform. If none is here, the drawing asks for it.
  const needy = senders.filter(has("receiver"));
  const takes = (part: FlowPart) => part.kind !== "mix" && (bonds(part) || blank(part));
  if (needy.length && !(needy.every(has("srt")) ? path.length : path.some(takes))) path.unshift(RECEIVER);
  const first: FlowPart | undefined = path[0];
  // A connection that sends SRTLA itself (Bond Bunny) isn't one more connection: it takes the SRT stream of an app that
  // can't bond and splits it. The other connections carry a part of a split stream.
  const splitters = of("leg").filter(has("srtla"));
  const legs = of("leg").filter((part) => !splitters.includes(part) && !idle(part));
  const fits = !!first && (has("srtla")(first) || blank(first));
  const splits =
    splitters.length > 0 && fits && senders.every(has("srt")) && !senders.some(has("srtla")) && !nets.length;
  const giver = splits ? all(splitters) : senders.length ? all(senders) : "your app or backpack";
  const nodes: FlowNode[] = [];
  const hops: string[] = [];
  const words: string[] = [];
  const checks: string[] = [];

  const sender = senders.length ? all(senders) : "your app or backpack";
  const sends = senders.length > 1 ? "send" : "sends";
  nodes.push({
    lines: senders.length ? named(senders) : ["Your app or backpack"],
    note: cameras.length ? "with " + all(cameras) : `${sends} the video`,
    tone: "sender",
    open: !senders.length,
  });
  words.push(`${sender} ${sends} the video.`);
  if (cameras.length) words.push(`${does(cameras, "brings", "bring")} in the picture.`);
  if (splits) {
    nodes.push({ lines: named(splitters), note: "splits it over your connections", tone: "connections" });
    hops.push("SRT");
  }

  // The stream leaves the sender. Bonded, it is split over several connections and joined again: by the first part
  // that is listed for it, by an app that combines connections for everything, or in the maker's own way.
  const from = splits ? splitters : senders;
  // A part with nothing listed doesn't hide what the others can do.
  const unlisted = first && senders.length ? [...from, first].filter((part) => !video(part).length) : [];
  const listed = from.filter((part) => video(part).length);
  const both = first && listed.length ? shared([...listed, intake(first)]) : null;
  // What goes straight to a platform sends RTMP, so a server that accepts RTMP can have it too. OBS only fetches streams.
  const plain =
    !!first &&
    first.kind !== "mix" &&
    has("rtmp")(first) &&
    from.length > 0 &&
    !from.some((part) => ["receiver", "own", "unknown"].some((link) => has(link)(part)));
  const common = !both?.length && plain ? ["rtmp"] : both;
  // RIST can bond, but not every app uses it that way, and OBS itself takes one stream.
  const bonded = (common ?? []).filter(
    (id) => id === "srtla" || id === "bond" || (id === "rist" && first?.kind === "join" && from.every(has("bonds"))),
  );
  const joined =
    !!first &&
    (splits ||
      bonded.length > 0 ||
      (legs.length > 0 && !common && (blank(first) || bonds(first)) && !senders.some(has("own"))));
  const ownWay = !first && senders.some(has("own"));
  const over = legs.length ? `${all(legs)} and your own connections` : "your connections";
  // Without a protocol in common, each sender can still have one of its own.
  const ways = first && common && !common.length ? listed.map((part) => shared([part, intake(first)]) ?? []) : [];
  const taken = [bonded, common ?? [], ways.flat()].find((ids) => ids.length) ?? [];
  const out = first ? label(taken) : ownWay ? "" : "RTMP";
  const split = nodes.length - 1;
  let strands = 0;
  if (joined || nets.length || ownWay) {
    strands = Math.min(4, 1 + Math.max(1, nets.length || legs.length));
    nodes.push({
      lines: nets.length
        ? named(nets)
        : legs.length
          ? [...named(legs), "Your own connections"]
          : ["Mobile data, Wi-Fi and more"],
      note: nets.length ? "combines your connections" : "the stream is split over these",
      tone: "connections",
      combines: nets.length > 0,
    });
    hops.push("");
    if (nets.length) words.push(`${does(nets, "combines", "combine")} your connections on the way.`);
    else if (ownWay) {
      words.push(`${all(senders.filter(has("own")))} can bond ${over} with the maker's own receiver or service.`);
    } else {
      words.push(
        (splits
          ? `${does(splitters, "gets it from there and splits it", "get it from there and split it")} over `
          : "The stream is split over ") + `${over}${out ? `, with ${out}` : ""}.`,
      );
    }
  }
  hops.push(out);

  // What isn't listed, or doesn't fit together.
  const joinsUnknown = !!first && blank(first) && joined && !nets.length;
  if (first && ways.length) {
    const cannot = listed.filter((_, i) => !ways[i].length);
    if (cannot.length) {
      checks.push(`${say(first)} is listed for ${label(intake(first).links)}. Check that ${all(cannot)} can send that.`);
    } else words.push(`${listNames(listed.map((part, i) => `${say(part)} uses ${label(ways[i])}`))}.`);
  } else if (first && unlisted.length && !joinsUnknown && !(plain && !both?.length)) {
    checks.push(
      `No protocol is listed for ${all(unlisted)}. Check that ${giver} can send to ${say(first)}${legs.length && !senders.every(bonds) ? " and bond" : ""}.`,
    );
  }
  if (joinsUnknown) {
    checks.push(`Check that ${say(first)} can join several connections into one stream.`);
  } else if (legs.length && nets.length) {
    checks.push(`Check that ${all(nets)} can use ${all(legs)} too.`);
  } else if (legs.length && first && !joined) {
    const able = senders.filter(bonds);
    const cannot = senders.filter((part) => !able.includes(part));
    const using = `To use ${all(legs)} together with your own connections,`;
    if (senders.length && senders.every(has("own"))) {
      checks.push(
        `${does(senders, "bonds", "bond")} with the maker's own receiver or service. To use ${all(legs)} too, put that in front of ${say(first)}.`,
      );
    } else if (!bonds(first)) {
      checks.push(
        `${say(first)} isn't listed for joining several connections. ${using} put a receiver that bonds in front of it.`,
      );
    } else if (!cannot.length) {
      checks.push(`${using} ${all([...senders, first])} have to bond in the same way.`);
    } else {
      const only = `Only ${all(able)} can use ${all(legs)} together with your own connections.`;
      checks.push(
        `${say(first)} can join several connections, but ${does(cannot, "isn't", "aren't")} listed for bonding. ${able.length ? only : `${using} you need an app that bonds.`}`,
      );
    }
  } else if (legs.length && !first && !ownWay) {
    const unable = senders.length > 0 && !senders.some((part) => bonds(part) || has("unknown")(part));
    checks.push(
      `To use ${all(legs)} together with your own connection, you need ` +
        (unable ? `an app that bonds, and ${does(senders, "isn't", "aren't")} listed for that. You also need ` : "") +
        `a receiver or a cloud hub that joins them.${unable ? "" : " Add yours."}`,
    );
  }
  const spare = of("leg").filter(idle);
  if (spare.length) {
    checks.push(
      `${say(spare[0])} only works with an app that has Moblink built in, or with moblink-rust on the encoder. ` +
        `${does(senders, "isn't", "aren't")} listed for it.`,
    );
  }
  for (const part of senders.filter(has("cloud"))) {
    if (first && shared([part, intake(first)])?.includes("srt")) {
      checks.push(`${say(part)} sends SRT only from the maker's cloud, so its bonding subscription has to be on.`);
    }
  }
  if (nets.length && ownWay) checks.push(`${all(senders.filter(has("own")))} can bond without ${all(nets)}.`);
  if (splitters.length && !splits) {
    const able = senders.filter(has("srtla"));
    checks.push(
      able.length
        ? `${all(able)} can bond without ${all(splitters)}.`
        : !fits
          ? `To use ${all(splitters)}, you need a receiver that accepts SRTLA${first ? ` in front of ${say(first)}` : ""}.`
          : nets.length
            ? `${all([...nets, ...splitters])} do the same job. Use one of them.`
            : `${does(splitters, "accepts", "accept")} SRT. Check that ${sender} can send it.`,
    );
  }

  // The last box in which OBS runs, or -1.
  let obs = -1;
  path.forEach((part, i) => {
    const next: FlowPart | undefined = path[i + 1];
    if (isObs(part)) obs = nodes.length;
    // Nothing is listed that says how a hub or IRL+ BOND passes a stream on.
    const silent = part.kind === "hub" || has("bond")(part);
    const between = next && !silent ? shared([part, next]) : null;
    const can = (between ?? []).filter((id) => id !== "srtla");
    // One name is enough. A receiver passes SRT on when it can; what came in as RTMP stays RTMP, and OBS sends RTMP.
    const usual = can.includes("rtmp") && (part.kind === "mix" || hops[hops.length - 1] === "RTMP") ? "rtmp" : "srt";
    const on = label(can.includes(usual) ? [usual] : can);
    if (next && silent) {
      checks.push(`Check how ${say(next)} gets the stream from ${say(part)}.`);
    } else if (between && !between.length) {
      checks.push(`No shared protocol is listed for ${say(part)} and ${say(next)}. Check what both can use.`);
    } else if (next && !video(next).length) {
      checks.push(`No protocol is listed for ${say(next)}. Check that ${say(part)} can send to ${say(next)}.`);
    }
    const takesIn = i === 0 && joined && !nets.length ? "joins it back into one stream" : "receives it";
    if (part.kind === "join") {
      nodes.push({
        lines: [part.name],
        note: takesIn === "receives it" ? "passes it on" : "joins it back together",
        tone: "receiver",
        open: part.open,
      });
      words.push(
        `${say(part)} ${takesIn} and passes it on${on ? ` with ${on}` : ""}.${part.open ? " Add yours." : ""}`,
      );
    } else if (part.kind === "hub") {
      nodes.push({ lines: [part.name], note: next ? "receives it online" : "goes live for you", tone: "receiver" });
      words.push(`${say(part)} ${takesIn} on a server and ${next ? "sends it on" : "goes live with it, over RTMP"}.`);
    } else {
      const source = plugins.length && isObs(part) ? "with " + all(plugins) : "";
      nodes.push({ lines: [part.name], note: source || "builds the picture", tone: "tools" });
      words.push(
        `${say(part)} ${source ? `picks it up ${source} and ` : ""}builds the picture viewers see${next ? "" : ", then goes live over RTMP"}.`,
      );
    }
    if (next) hops.push(on);
  });
  if (of("hub", "mix").length > 1) {
    checks.push("Hubs and OBS are drawn in the order you added them. To swap them, remove the first and add it again.");
  }
  const inside = of("plugin");
  const studio = path.find((part) => part.kind === "mix" && isObs(part));
  if (inside.length && !studio) {
    const cloud = path.find(isObs);
    checks.push(
      `${does(inside, "works", "work")} inside OBS. ` +
        (cloud
          ? `Check that ${say(cloud)} lets you add ${inside.length > 1 ? "them" : "it"} to the OBS it runs for you.`
          : "Add OBS to see where."),
    );
  } else if (guests.length && studio) {
    words.push(
      `${does(guests, "brings", "bring")} one more camera into ${say(studio)}. This stream doesn't pass through ${guests.length > 1 ? "them" : "it"}.`,
    );
  }
  // A receiver alone doesn't go live: something has to pick the stream up from it.
  const last = path[path.length - 1];
  const direct = !!first && last.kind === "join" && has("push")(last) && !control.length && !inside.length;
  if (direct) {
    words.push(`${say(last)} can send it on to your platforms itself. Add OBS if you want scenes or overlays.`);
  } else if (first && path.every((part) => part.kind === "join")) {
    nodes.push({ lines: ["OBS or a cloud hub"], note: "picks it up and goes live", tone: "tools", open: true });
    hops.push("");
    words.push("OBS or a cloud hub has to pick it up there and go live. Add yours.");
  }
  const end = of("platform").length ? all(of("platform")) : "Twitch, YouTube or Kick";
  const shows = `${of("platform").length > 1 ? "show" : "shows"} it to your viewers`;
  nodes.push({ lines: [end], note: shows, tone: "end" });
  if (first) hops.push("RTMP");
  words.push(first || strands ? `${end} ${shows}.` : `It goes straight to ${end} over RTMP.`);

  // Beside the video: what reads figures, switches scenes or carries chat. None of it touches the picture.
  const side: Flow["side"] = [];
  const stage = nodes.map((node) => node.tone === "tools" || node.tone === "receiver").lastIndexOf(true);
  const mixer = direct ? 0 : Math.max(0, obs < 0 ? stage : obs);
  // What reads figures needs the receiver in front of OBS that publishes them.
  const studioAt = path.findIndex((part) => part.kind === "mix");
  const front = studioAt < 0 ? path : path.slice(0, studioAt);
  const receiving = front.find((part) => has("stats")(part) && !part.open) ?? front[0];
  const receiver = nodes.findIndex((node) => node.tone === "receiver" && node.lines[0] === receiving?.name);
  const mixing = path.filter(isObs).pop() ?? path[path.length - 1];
  const steered = senders.filter(has("belabox"));
  if (steer.length && senders.length && !steered.length) {
    checks.push(
      `${does(steer, "is", "are")} made for BELABOX. ${does(senders, "isn't", "aren't")} listed for it.`,
    );
  } else if (steer.length) {
    side.push({ lines: named(steer), kind: "control", from: -1, to: 0 });
    words.push(`${does(steer, "controls", "control")} ${steered.length ? all(steered) : "the sender"} from afar.`);
  }
  const stages = path.filter((part) => part.kind !== "join");
  if (control.length && !first) {
    checks.push(`${does(control, "switches", "switch")} scenes in OBS, at home or in the cloud. Add it.`);
  } else if (control.length && stages.length && obs < 0) {
    checks.push(
      `${does(control, "switches", "switch")} scenes in OBS. ${does(stages, "isn't", "aren't")} OBS, so there is nothing to switch there.`,
    );
  } else if (control.length) {
    const reading = receiving ? control.filter(has("stats")) : [];
    side.push({ lines: named(control), kind: "control", from: reading.length ? receiver : -1, to: mixer });
    if (receiving && reading.length) {
      words.push(`${does(reading, "watches", "watch")} how much video arrives at ${say(receiving)}.`);
      if (!has("stats")(receiving)) {
        checks.push(
          `${does(reading, "needs", "need")} a stats URL. None is listed for ${say(receiving)}: check its docs.`,
        );
      }
    }
    const needing = receiving ? [] : control.filter(has("stats"));
    if (needing.length) {
      checks.push(
        `${does(needing, "needs", "need")} the stats URL of a receiver in front of OBS. Without one there is no bitrate ` +
          "to read. Add a receiver.",
      );
    }
    words.push(
      `${does(control, "switches", "switch")} scenes. The video doesn't pass through ${control.length > 1 ? "them" : "it"}.`,
    );
  }
  if (beside.length) {
    side.push({ lines: named(beside), kind: "control", from: -1, to: mixer });
    words.push(
      `${does(beside, "works", "work")} beside ${mixing ? say(mixing) : sender}. The video doesn't pass through ${beside.length > 1 ? "them" : "it"}.`,
    );
  }
  if (chat.length) {
    side.push({ lines: named(chat), kind: "chat", from: nodes.length - 1, to: mixer });
    words.push(`${does(chat, "carries", "carry")} chat, alerts or overlays beside the video.`);
  }
  const rest = of("");
  if (rest.length) words.push(`Not in the drawing: ${all(rest)}.`);
  return { nodes, hops, strands, split, side, words: words.map(sentence), checks: checks.map(sentence) };
}

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// SVG text doesn't wrap. Letter widths in the site's font, in em, near enough to break a line by.
const WIDTHS: [RegExp, number][] = [
  [/[\s'",.:;|!()[\]{}Ifijlrt-]/, 0.33],
  [/[MWm@%]/, 0.88],
  [/[A-Z0-9w&+#]/, 0.67],
  [/[ -\u024f]/, 0.56],
];
const span = (letters: string[]) =>
  letters.reduce((sum, letter) => sum + (WIDTHS.find(([some]) => some.test(letter))?.[1] ?? 1), 0);

export function wrap(text: string, room: number): string[] {
  const lines: string[][] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const letters = Array.from(word);
    // A word that is longer than the line is cut.
    if (span(letters) > room) {
      while (letters.length && span([...letters, "…"]) > room) letters.pop();
      letters.push("…");
    }
    const last = lines[lines.length - 1];
    if (last && span([...last, " ", ...letters]) <= room) last.push(" ", ...letters);
    else lines.push(letters);
  }
  return lines.map((letters) => letters.join(""));
}

// The drawing, 400 units wide: the video runs down the left, what sits beside it is on the right.
const LEFT = 8;
const WIDE = 240;
const MIDDLE = LEFT + WIDE / 2;
const RIGHT = 292;
const NARROW = 102;
// The width of a letter on a line between two boxes. All are equally wide there.
const LETTER = 9.2;
// How many em fit on one line of a name, of what it does, and of a name on the right.
export const ROOM = { name: (WIDE - 30) / 18, note: (WIDE - 30) / 15, side: (NARROW - 12) / 14.5 };
const round = (n: number) => Math.round(n * 10) / 10;

export function flowSvg(flow: Flow): string {
  const out: string[] = [];
  const text = (cls: string, x: number, y: number, line: string) =>
    out.push(`<text class="${cls}" x="${round(x)}" y="${round(y)}">${escape(line)}</text>`);
  let y = 8;
  const boxes = flow.nodes.map((node, i) => {
    const names = node.lines.flatMap((line) => wrap(line, ROOM.name));
    const notes = wrap(node.note, ROOM.note);
    const height = 18 + names.length * 21 + notes.length * 18;
    const box = { top: y, bottom: y + height, names, notes, node };
    y += height + (flow.strands && (i === flow.split || i === flow.split + 1) ? 46 : 52);
    return box;
  });
  let bottom = boxes[boxes.length - 1].bottom;
  boxes.forEach((box, i) => {
    const { node } = box;
    out.push(
      `<rect class="fl-box${node.open ? " fl-open" : ""}" x="${LEFT}" y="${box.top}" width="${WIDE}" height="${box.bottom - box.top}" rx="10"/>`,
      `<rect class="fl-bar fl-${node.tone}" x="${LEFT + 8}" y="${box.top + 10}" width="6" height="${box.bottom - box.top - 20}" rx="3"/>`,
    );
    box.names.forEach((line, k) => text("fl-n", LEFT + 24, box.top + 27 + k * 21, line));
    box.notes.forEach((line, k) => text("fl-r", LEFT + 24, box.top + 27 + box.names.length * 21 + k * 18 - 2, line));
    const next = boxes[i + 1];
    if (!next) return;
    const split = flow.strands > 0 && i === flow.split;
    const join = flow.strands > 0 && i === flow.split + 1 && !node.combines;
    if (split || join) {
      // One line per connection, spreading out of the sender and coming back together at the receiver.
      for (let k = 0; k < flow.strands; k++) {
        const x = round(MIDDLE + (k - (flow.strands - 1) / 2) * 34);
        const mid = round((box.bottom + next.top) / 2);
        out.push(
          split
            ? `<path class="tw-line" d="M${MIDDLE} ${box.bottom}C${MIDDLE} ${mid} ${x} ${mid} ${x} ${next.top}"/>`
            : `<path class="tw-line" d="M${x} ${box.bottom}C${x} ${mid} ${MIDDLE} ${mid} ${MIDDLE} ${next.top - 3}"/>`,
        );
      }
    } else out.push(`<path class="tw-line" d="M${MIDDLE} ${box.bottom}V${next.top - 3}"/>`);
    if (!split) out.push(`<path class="tw-line" d="M${MIDDLE - 8} ${next.top - 12}l8 9 8-9"/>`);
    // The protocol, in two lines if it would reach the lines on the right.
    const at = MIDDLE + (join ? 62 : 18);
    const fits = flow.hops[i].length * LETTER <= LEFT + WIDE + 12 - at;
    const names = flow.hops[i].split(fits ? "\n" : / (?=or )/);
    const middle = (box.bottom + next.top) / 2;
    names.forEach((name, k) => text("fl-p", at, middle + 5 + (k - (names.length - 1) / 2) * 17, name));
  });

  // Beside the video, every group has a lane of its own between the two columns, so its lines never cross another box.
  const edge = LEFT + WIDE;
  const middle = (at: number) => (boxes[at].top + boxes[at].bottom) / 2;
  let free = 8;
  flow.side.forEach((part, k) => {
    const lines = part.lines.flatMap((line) => wrap(line, ROOM.side));
    const height = 16 + lines.length * 19;
    const arriving = flow.side.filter((other) => other.to === part.to);
    const to = round(middle(part.to) + (arriving.indexOf(part) - (arriving.length - 1) / 2) * 16);
    const from = part.from < 0 || part.from === part.to ? to : round(middle(part.from));
    const top = round(Math.max(free, (from + to) / 2 - height / 2));
    const centre = round(top + height / 2);
    const lane = edge + 16 + (flow.side.length - 1 - k) * 6;
    const cls = part.kind === "chat" ? "fl-dots" : "fl-dash";
    out.push(
      `<path class="${cls}" d="M${RIGHT} ${centre}H${lane}V${to}H${edge + 3}"/>`,
      `<path class="fl-head" d="M${edge + 12} ${to - 7}l-9 7 9 7"/>`,
    );
    if (from !== to) out.push(`<path class="${cls}" d="M${lane} ${centre}V${from}H${edge}"/>`);
    out.push(`<rect class="fl-box ${cls}" x="${RIGHT}" y="${top}" width="${NARROW}" height="${height}" rx="10"/>`);
    lines.forEach((name, i) => text("fl-s", RIGHT + 8, top + 23 + i * 19, name));
    free = top + height + 14;
    bottom = Math.max(bottom, top + height);
  });
  const way = listNames(
    flow.nodes
      .filter((node, i) => !flow.strands || i !== flow.split + 1 || node.combines)
      .map((node) => listNames(node.lines)),
    "then",
  );
  return (
    `<svg class="line-svg flow-svg" viewBox="0 0 400 ${Math.ceil(bottom + 8)}" role="img" aria-label="${escape(`Drawing: the video goes through ${way}. The steps follow as a list.`)}">` +
    `${out.join("")}</svg>`
  );
}

const KEYS: Record<string, string> = { control: "Stats and control", chat: "Chat and overlays" };

// The drawing with the same in words, and what to check.
export function flowHtml(parts: FlowPart[]): string {
  const flow = flowOf(parts);
  const item = (line: string) => `<li>${escape(line)}</li>`;
  const keys = Object.keys(KEYS).filter((kind) => flow.side.some((side) => side.kind === kind));
  return (
    `<figure class="flow-fig"><div>${flowSvg(flow)}` +
    (keys.length
      ? `<p class="flow-key">${keys.map((kind) => `<span><span class="k k-${kind}" aria-hidden="true"></span>${KEYS[kind]}</span>`).join("")}</p>`
      : "") +
    `</div><figcaption><ol class="flow-words">${flow.words.map(item).join("")}</ol>` +
    (flow.checks.length
      ? `<p class="flow-check-h">Worth checking</p><ul class="flow-checks">${flow.checks.map(item).join("")}</ul>`
      : "") +
    "</figcaption></figure>"
  );
}

// Three setups with no product names, so the page shows what the drawing is about before any app is added, and
// without script.
const part = (name: string, said: string, kind: string, links = ""): FlowPart => ({
  name,
  said,
  kind,
  links: links.split(" ").filter(Boolean),
});
const EXAMPLES: [string, string, FlowPart[]][] = [
  [
    "one-phone",
    "One phone, straight to the platform",
    [part("Phone app", "the phone app", "send"), part("Chat app", "the chat app", "chat")],
  ],
  [
    "bonded",
    "Two connections, a receiver and OBS",
    [
      part("Phone app", "the phone app", "send", "srtla srt"),
      part("Spare phone", "a spare phone", "leg"),
      part("Receiver", "the receiver", "join", "srtla srt stats"),
      part("OBS", "OBS", "mix", "srt rtmp"),
      part("Scene switcher", "the scene switcher", "control", "stats"),
    ],
  ],
  [
    "hub",
    "A backpack and a cloud hub",
    [
      part("Backpack", "the backpack", "send", "srtla srt"),
      part("Cloud hub", "the cloud hub", "hub", "srtla srt"),
      part("Chat app", "the chat app", "chat"),
    ],
  ],
];
export function examplesHtml(): string {
  return EXAMPLES.map(
    ([id, title, parts]) =>
      `<section aria-labelledby="flow-${id}-h"><h3 id="flow-${id}-h">${title}</h3>${flowHtml(parts)}</section>`,
  ).join("");
}
