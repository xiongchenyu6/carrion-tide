// Plays what src/sound/mod.rs asks for. A browser allows sound only after the first touch, click or
// key: files are fetched and decoded before that, and the first input opens the speakers.

const PAD = 0.2; // tools/sound/build.py leaves this much of a loop before and after it
const TURN = 19.2; // seconds; every loop is this long or twice that
const MOST = 30; // voices at a time

const lab = new OfflineAudioContext(2, 1, 44100);
const sounds = new Map();
const tracks = new Map();
let context, out;
let voices = 0;

async function open(name) {
  const answer = await fetch(`assets/sound/${name}.mp3`);
  if (!answer.ok) throw new Error(`${name}.mp3: ${answer.status}`);
  return lab.decodeAudioData(await answer.arrayBuffer());
}

function wake(event) {
  // To a browser a finger has not done anything until it is lifted.
  if (event.type === "pointerdown" && event.pointerType === "touch") return;
  if (!context) {
    context = new AudioContext({ latencyHint: "interactive" });
    // Many things burst at once here. Only what is really loud is held back.
    out = new DynamicsCompressorNode(context, { threshold: -8, knee: 6, ratio: 12, attack: 0.002, release: 0.16 });
    out.connect(context.destination);
    for (const track of tracks.values()) begin(track);
  }
  if (context.state !== "running" && !document.hidden) context.resume();
}

for (const kind of ["pointerdown", "pointerup", "touchend", "keydown"]) {
  addEventListener(kind, wake, { capture: true, passive: true });
}
document.addEventListener("visibilitychange", () => {
  if (context) document.hidden ? context.suspend() : context.resume();
});

export function prepare(names) {
  for (const name of names.split(" ")) {
    open(name).then((buffer) => sounds.set(name, buffer), console.warn);
  }
}

export function play(name, gain, rate, pan) {
  const buffer = sounds.get(name);
  if (!buffer || context?.state !== "running" || (voices >= MOST && gain < 0.9)) return;
  const source = new AudioBufferSourceNode(context, { buffer, playbackRate: rate });
  voices += 1;
  source.onended = () => (voices -= 1);
  source
    .connect(new GainNode(context, { gain }))
    .connect(new StereoPannerNode(context, { pan }))
    .connect(out);
  source.start();
}

// All loops run in step with the clock, so that whatever comes in comes in on the beat.
function begin(track) {
  if (!context || !track.buffer || track.source || track.gain === 0) return;
  const length = Math.round((track.buffer.duration - 2 * PAD) / TURN) * TURN;
  track.level = new GainNode(context, { gain: 0 });
  track.source = new AudioBufferSourceNode(context, { buffer: track.buffer, loop: true, loopStart: PAD, loopEnd: PAD + length });
  track.source.connect(track.level).connect(out);
  track.source.start(0, PAD + (context.currentTime % length));
  track.level.gain.setTargetAtTime(track.gain, context.currentTime, 0.05);
}

export function layer(name, gain) {
  let track = tracks.get(name);
  if (!track) {
    if (gain === 0) return;
    track = { gain };
    tracks.set(name, track);
    open(name).then((buffer) => {
      track.buffer = buffer;
      begin(track);
    }, console.warn);
  }
  track.gain = gain;
  if (gain === 0 && track.source) {
    track.source.stop(context.currentTime + 0.3);
    track.level.gain.setTargetAtTime(0, context.currentTime, 0.05);
    track.source = undefined;
    // A decoded bed takes 13 MB; the browser still has the file.
    tracks.delete(name);
  } else if (track.source) {
    track.level.gain.setTargetAtTime(gain, context.currentTime, 0.05);
  } else {
    begin(track);
  }
}
