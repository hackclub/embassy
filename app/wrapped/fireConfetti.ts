export async function fireConfetti(colors: string[]): Promise<void> {
  const { default: confetti } = await import("canvas-confetti");
  confetti({ particleCount: 140, spread: 90, startVelocity: 55, origin: { x: 0.5, y: 0.6 }, colors });
  setTimeout(() => {
    confetti({ particleCount: 70, angle: 60, spread: 70, origin: { x: 0, y: 0.7 }, colors });
    confetti({ particleCount: 70, angle: 120, spread: 70, origin: { x: 1, y: 0.7 }, colors });
  }, 250);
}
