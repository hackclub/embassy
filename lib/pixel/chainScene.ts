import {
  linkGap,
  lockHeight,
  lockWidth,
  makeGrid,
  mergeLayer,
  stampLink,
  stampLock,
  type Grid,
  type LinkPose,
} from "./chain";

const gravity = 0.12;
const drag = 0.988;
const solverRounds = 24;
const slack = 1.05;
const bounce = 0.45;
const cutReach = 6;
const waitSteps = 140;
const longestHold = 300;

export type Point = { x: number; y: number };

type Joint = Point & {
  homeX: number;
  homeY: number;
  lastX: number;
  lastY: number;
  // 0 is bolted to the picture, small numbers are heavy
  lightness: number;
};

type Link = { from: Joint; to: Joint; faceOn: boolean; cut: boolean; hidden: boolean };

type Fleck = Point & {
  homeX: number;
  homeY: number;
  speedX: number;
  speedY: number;
  pull: number;
  color: number;
};

export type ChainScene = {
  paint: (target: Uint32Array) => void;
  touch: (from: Point, to: Point) => boolean;
  step: (pointer: Point | null) => void;
  isResting: () => boolean;
};

const clamp = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(high, value));

// a fast mouse skips pixels, so measure from the line it travelled along
function distanceToPath(point: Point, from: Point, to: Point): number {
  const pathX = to.x - from.x;
  const pathY = to.y - from.y;
  const lengthSquared = pathX ** 2 + pathY ** 2;
  const share = lengthSquared
    ? clamp(((point.x - from.x) * pathX + (point.y - from.y) * pathY) / lengthSquared, 0, 1)
    : 0;
  return Math.hypot(point.x - from.x - pathX * share, point.y - from.y - pathY * share);
}

function makeJoint(x: number, y: number, lightness: number): Joint {
  return { x, y, homeX: x, homeY: y, lastX: x, lastY: y, lightness };
}

function linkPose({ from, to, faceOn }: Link): LinkPose {
  return {
    x: (from.x + to.x) / 2,
    y: (from.y + to.y) / 2,
    angle: Math.atan2(to.y - from.y, to.x - from.x),
    faceOn,
  };
}

function buildStrand(lock: Joint, cornerX: number, cornerY: number): Link[] {
  const length = Math.hypot(cornerX - lock.x, cornerY - lock.y);
  const directionX = (cornerX - lock.x) / length;
  const directionY = (cornerY - lock.y) / length;
  const count = Math.ceil(length / linkGap);
  const links: Link[] = [];
  let previous = lock;
  for (let index = 1; index <= count; index++) {
    const distance = index * linkGap;
    const joint = makeJoint(
      lock.x + directionX * distance,
      lock.y + directionY * distance,
      index === count ? 0 : 1,
    );
    links.push({
      from: previous,
      to: joint,
      faceOn: index % 2 === 0,
      cut: false,
      hidden: index === 1,
    });
    previous = joint;
  }
  return links;
}

export function createChainScene(width: number, height: number): ChainScene {
  const lock = makeJoint(width / 2, height / 2, 0.15);
  const strands = [
    [0, 0],
    [width, height],
    [0, height],
    [width, 0],
  ].map(([cornerX = 0, cornerY = 0]) => buildStrand(lock, cornerX, cornerY));
  const links = strands.flat();
  const joints = [lock, ...links.map((link) => link.to)];
  const layer: Grid = makeGrid(width, height);
  let flecks: Fleck[] = [];
  let lockAngle = 0;
  let wait = 0;
  let holdLeft = 0;
  let state: "resting" | "loose" | "mending" = "resting";

  const shatter = (link: Link, push: Point) => {
    link.cut = true;
    const pose = linkPose(link);
    const homeAngle = Math.atan2(
      link.to.homeY - link.from.homeY,
      link.to.homeX - link.from.homeX,
    );
    const turn = homeAngle - pose.angle;
    const homeX = (link.from.homeX + link.to.homeX) / 2;
    const homeY = (link.from.homeY + link.to.homeY) / 2;
    const stamp = makeGrid(width, height);
    const outlined = new Uint32Array(width * height);
    stampLink(stamp, pose);
    mergeLayer(outlined, stamp);
    outlined.forEach((color, index) => {
      if (!color) return;
      const x = index % width;
      const y = (index - x) / width;
      const fromX = x + 0.5 - pose.x;
      const fromY = y + 0.5 - pose.y;
      const angle = Math.atan2(fromY, fromX) + (Math.random() - 0.5) * 1.2;
      const burst = 0.2 + Math.random() * 0.8;
      const carried = 0.4 + Math.random() * 0.8;
      flecks.push({
        x,
        y,
        homeX: homeX + fromX * Math.cos(turn) - fromY * Math.sin(turn) - 0.5,
        homeY: homeY + fromX * Math.sin(turn) + fromY * Math.cos(turn) - 0.5,
        speedX: Math.cos(angle) * burst + push.x * carried,
        speedY: Math.sin(angle) * burst + push.y * carried - 0.4,
        pull: 0.025 + Math.random() * 0.025,
        color,
      });
    });
  };

  const touch = (from: Point, to: Point): boolean => {
    const push = {
      x: clamp((to.x - from.x) * 0.12, -2, 2),
      y: clamp((to.y - from.y) * 0.12, -2, 2),
    };
    const onLock =
      Math.abs(to.x - lock.x) < lockWidth / 2 && Math.abs(to.y - lock.y) < lockHeight / 2;
    let touched = false;
    if (onLock && (push.x || push.y)) {
      lock.lastX -= push.x * 0.6;
      lock.lastY -= push.y * 0.6;
      touched = true;
    }
    for (const link of links) {
      if (link.cut || link.hidden) continue;
      const middle = linkPose(link);
      const behindLock =
        Math.abs(middle.x - lock.x) < lockWidth / 2 && Math.abs(middle.y - lock.y) < lockHeight / 2;
      if (behindLock || distanceToPath(middle, from, to) > cutReach) continue;
      shatter(link, push);
      for (const joint of [link.from, link.to]) {
        if (!joint.lightness) continue;
        joint.lastX -= push.x * joint.lightness;
        joint.lastY -= push.y * joint.lightness;
      }
      touched = true;
    }
    if (touched) {
      wait = links.some((link) => link.cut) ? waitSteps : waitSteps / 3;
      holdLeft = longestHold;
      state = "loose";
    }
    return touched;
  };

  const keepInside = (joint: Joint, halfWidth: number, halfHeight: number) => {
    const left = Math.min(halfWidth, joint.homeX);
    const right = Math.max(width - halfWidth, joint.homeX);
    const floor = Math.max(height - halfHeight, joint.homeY);
    if (joint.x < left || joint.x > right) {
      const speed = joint.x - joint.lastX;
      joint.x = clamp(joint.x, left, right);
      joint.lastX = joint.x + speed * bounce;
    }
    if (joint.y > floor) {
      const speed = joint.y - joint.lastY;
      joint.y = floor;
      joint.lastY = speed > 0.5 ? floor + speed * bounce : floor;
      joint.lastX = joint.x - (joint.x - joint.lastX) * 0.8;
    }
  };

  const swing = () => {
    for (const joint of joints) {
      if (!joint.lightness) continue;
      const speedX = (joint.x - joint.lastX) * drag;
      const speedY = (joint.y - joint.lastY) * drag;
      joint.lastX = joint.x;
      joint.lastY = joint.y;
      joint.x += speedX;
      joint.y += speedY + gravity;
    }
    for (let round = 0; round < solverRounds; round++) {
      for (const { from, to, cut } of links) {
        if (cut) continue;
        const gapX = to.x - from.x;
        const gapY = to.y - from.y;
        const distance = Math.hypot(gapX, gapY) || 1;
        const excess = distance - clamp(distance, linkGap * 0.6, linkGap * slack);
        const share = excess / distance / (from.lightness + to.lightness || 1);
        from.x += gapX * share * from.lightness;
        from.y += gapY * share * from.lightness;
        to.x -= gapX * share * to.lightness;
        to.y -= gapY * share * to.lightness;
      }
    }
    for (const joint of joints) {
      if (joint === lock) keepInside(joint, lockWidth / 2, lockHeight / 2);
      else if (joint.lightness) keepInside(joint, 2, 3);
    }
    const lean = clamp((lock.x - lock.lastX) * 0.25, -0.5, 0.5);
    lockAngle += (lean - lockAngle) * 0.15;
    for (const fleck of flecks) {
      fleck.speedY += gravity;
      fleck.x += fleck.speedX;
      fleck.y += fleck.speedY;
      if (fleck.x < 0 || fleck.x > width - 1) {
        fleck.x = clamp(fleck.x, 0, width - 1);
        fleck.speedX *= -bounce;
      }
      if (fleck.y > height - 1) {
        fleck.y = height - 1;
        fleck.speedY = fleck.speedY > 0.5 ? fleck.speedY * -bounce : 0;
        fleck.speedX *= 0.8;
      }
    }
  };

  const mend = () => {
    let farthest = 0;
    for (const joint of joints) {
      const speedX = (joint.x - joint.lastX + (joint.homeX - joint.x) * 0.03) * 0.78;
      const speedY = (joint.y - joint.lastY + (joint.homeY - joint.y) * 0.03) * 0.78;
      joint.lastX = joint.x;
      joint.lastY = joint.y;
      joint.x += speedX;
      joint.y += speedY;
      farthest = Math.max(farthest, Math.hypot(joint.homeX - joint.x, joint.homeY - joint.y));
    }
    for (const fleck of flecks) {
      fleck.speedX = (fleck.speedX + (fleck.homeX - fleck.x) * fleck.pull) * 0.78;
      fleck.speedY = (fleck.speedY + (fleck.homeY - fleck.y) * fleck.pull) * 0.78;
      fleck.x += fleck.speedX;
      fleck.y += fleck.speedY;
      farthest = Math.max(farthest, Math.hypot(fleck.homeX - fleck.x, fleck.homeY - fleck.y));
    }
    lockAngle *= 0.85;
    if (farthest > 0.5) return;
    for (const joint of joints) {
      joint.x = joint.lastX = joint.homeX;
      joint.y = joint.lastY = joint.homeY;
    }
    for (const link of links) link.cut = false;
    flecks = [];
    lockAngle = 0;
    state = "resting";
  };

  const step = (pointer: Point | null) => {
    if (state === "mending") return mend();
    if (state === "resting") return;
    swing();
    // a gap stays open under the pointer, but not forever or it would never stop drawing
    const held =
      holdLeft > 0 &&
      pointer !== null &&
      links.some(
        ({ cut, from, to }) =>
          cut &&
          Math.hypot(
            (from.homeX + to.homeX) / 2 - pointer.x,
            (from.homeY + to.homeY) / 2 - pointer.y,
          ) <
            cutReach * 1.5,
      );
    if (held) holdLeft -= 1;
    else wait -= 1;
    if (wait <= 0) state = "mending";
  };

  const paint = (target: Uint32Array) => {
    target.fill(0);
    for (const strand of strands) {
      layer.colors.fill(0);
      for (const faceOn of [false, true]) {
        for (const link of strand) {
          if (!link.cut && link.faceOn === faceOn) stampLink(layer, linkPose(link));
        }
      }
      mergeLayer(target, layer);
    }
    layer.colors.fill(0);
    stampLock(layer, { x: lock.x, y: lock.y, angle: lockAngle });
    mergeLayer(target, layer, true);
    for (const fleck of flecks) {
      const x = Math.round(fleck.x);
      const y = Math.round(fleck.y);
      if (x >= 0 && y >= 0 && x < width && y < height) target[y * width + x] = fleck.color;
    }
  };

  return { paint, touch, step, isResting: () => state === "resting" };
}
