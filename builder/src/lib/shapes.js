/** Built-in toy shapes. Units are studs in X/Z and plates in Y. */

import { createMesh } from "./mesh.js";

export const RGB = {
  red: [201, 26, 9],
  blue: [0, 85, 191],
  green: [35, 120, 65],
  yellow: [242, 205, 55],
  white: [255, 255, 255],
  black: [5, 19, 29],
  orange: [254, 138, 24],
  tan: [228, 205, 158],
  brown: [88, 42, 18],
  gray: [160, 165, 169],
  dark: [108, 110, 104],
  pink: [228, 173, 200],
};

function houseMesh() {
  const m = createMesh("studs");
  m.addBox([0, 0, 0], [16, 2, 12], RGB.green);
  m.addBox([2, 2, 2], [14, 16, 10], RGB.red);
  m.addPrismX(2, 14, 2, 10, 16, 24, RGB.white);
  m.addBox([10, 16, 5], [12, 28, 7], RGB.brown);
  m.addBox([6, 2, 1], [10, 10, 3], RGB.yellow);
  return m.finish();
}

function rocketMesh() {
  const m = createMesh("studs");
  m.addBox([6, 0, 6], [10, 4, 10], RGB.orange);
  m.addBox([7, 0, 7], [9, 6, 9], RGB.yellow);
  m.addBox([5, 4, 5], [11, 18, 11], RGB.white);
  m.addBox([6, 18, 6], [10, 22, 10], RGB.red);
  m.addBox([7, 22, 7], [9, 25, 9], RGB.red);
  m.addBox([2, 0, 6], [5, 10, 10], RGB.blue);
  m.addBox([11, 0, 6], [14, 10, 10], RGB.blue);
  m.addBox([6, 0, 2], [10, 10, 5], RGB.blue);
  m.addBox([6, 0, 11], [10, 10, 14], RGB.blue);
  return m.finish();
}

function dragonMesh() {
  const m = createMesh("studs");
  m.addBox([4, 0, 3], [12, 8, 9], RGB.green);
  m.addBox([0, 0, 4], [5, 5, 8], RGB.green);
  m.addBox([11, 0, 4], [16, 6, 8], RGB.green);
  m.addBox([11, 6, 4], [16, 12, 8], RGB.green);
  m.addBox([14, 9, 4], [16, 11, 6], RGB.red);
  m.addBox([0, 0, 0], [16, 6, 4], RGB.yellow);
  m.addBox([0, 0, 8], [16, 6, 12], RGB.yellow);
  m.addBox([6, 8, 5], [10, 9, 7], RGB.yellow);
  return m.finish();
}

function carMesh() {
  const m = createMesh("studs");
  m.addBox([1, 0, 2], [15, 4, 10], RGB.red);
  m.addBox([4, 4, 3], [11, 8, 9], RGB.blue);
  m.addBox([5, 8, 4], [10, 9, 8], RGB.yellow);
  m.addBox([0, 0, 1], [3, 3, 4], RGB.black);
  m.addBox([0, 0, 8], [3, 3, 11], RGB.black);
  m.addBox([13, 0, 1], [16, 3, 4], RGB.black);
  m.addBox([13, 0, 8], [16, 3, 11], RGB.black);
  return m.finish();
}

function castleMesh() {
  const m = createMesh("studs");
  m.addBox([0, 0, 0], [16, 2, 16], RGB.gray);
  const tower = (x, z) => {
    m.addBox([x, 2, z], [x + 4, 14, z + 4], RGB.dark);
    m.addBox([x, 14, z], [x + 4, 16, z + 4], RGB.blue);
    m.addBox([x + 1, 16, z + 1], [x + 3, 19, z + 3], RGB.blue);
  };
  tower(0, 0);
  tower(12, 0);
  tower(0, 12);
  tower(12, 12);
  m.addBox([4, 2, 0], [12, 8, 2], RGB.gray);
  m.addBox([4, 2, 14], [12, 8, 16], RGB.gray);
  m.addBox([0, 2, 4], [2, 8, 12], RGB.gray);
  m.addBox([14, 2, 4], [16, 8, 12], RGB.gray);
  m.addBox([6, 2, 0], [10, 6, 2], RGB.brown);
  return m.finish();
}

function dinoMesh() {
  const m = createMesh("studs");
  m.addBox([3, 0, 2], [13, 8, 8], RGB.green);
  m.addBox([0, 0, 3], [4, 5, 6], RGB.green);
  m.addBox([12, 0, 3], [16, 6, 7], RGB.green);
  m.addBox([12, 6, 3], [16, 12, 7], RGB.green);
  m.addBox([14, 9, 3], [16, 11, 5], RGB.red);
  m.addBox([6, 8, 4], [11, 9, 6], RGB.yellow);
  return m.finish();
}

export const IDEAS = [
  {
    id: "rocket",
    label: "Rocket",
    words: ["rocket", "spaceship", "ship"],
    prompt: "A toy rocket with a white body, a red nose, blue fins, and a yellow flame.",
    mesh: rocketMesh,
  },
  {
    id: "dragon",
    label: "Dragon",
    words: ["dragon"],
    prompt: "A friendly green dragon with yellow wings and a red smile.",
    mesh: dragonMesh,
  },
  {
    id: "house",
    label: "House",
    words: ["house", "home", "cottage", "cabin"],
    prompt: "A little house with red walls, a white roof, a yellow door, a brown chimney, and a green garden.",
    mesh: houseMesh,
  },
  {
    id: "car",
    label: "Race car",
    words: ["car", "racer", "race"],
    prompt: "A red race car with a blue window, black wheels, and a yellow stripe.",
    mesh: carMesh,
  },
  {
    id: "castle",
    label: "Castle",
    words: ["castle", "fort"],
    prompt: "A gray castle with four towers, blue roofs, and a brown door.",
    mesh: castleMesh,
  },
  {
    id: "dinosaur",
    label: "Dinosaur",
    words: ["dinosaur", "dino", "trex", "t-rex"],
    prompt: "A green dinosaur with a long tail, yellow spots, and a tiny red mouth.",
    mesh: dinoMesh,
  },
];

export function matchIdea(text) {
  const t = String(text || "").toLowerCase();
  if (!t.trim()) return null;
  let best = null;
  let score = 0;
  for (const idea of IDEAS) {
    let s = 0;
    for (const word of idea.words) {
      if (t.includes(word)) s += word.length;
    }
    if (s > score) {
      score = s;
      best = idea;
    }
  }
  return best;
}

export function ideaMesh(id) {
  const idea = IDEAS.find((item) => item.id === id);
  return idea ? idea.mesh() : houseMesh();
}

export { houseMesh };
