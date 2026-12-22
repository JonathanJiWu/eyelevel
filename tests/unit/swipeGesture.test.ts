import { addSample, isTap, releaseVelocity, swipeOutcome, type DragSample } from "@/src/lib/swipeGesture";

/** A drag from 0 to `to` pixels over `ms` milliseconds, sampled every 16 ms (a 60 Hz screen). */
function drag(to: number, ms: number): DragSample[] {
  let samples: DragSample[] = [];
  for (let t = 0; t <= ms; t += 16) samples = addSample(samples, t, (to * t) / ms);
  return samples;
}

describe("how fast a drag was moving when let go", () => {
  it("measures the last 100 ms of movement, in px/ms", () => {
    const samples = drag(120, 160); // 0.75 px/ms all the way
    expect(releaseVelocity(samples, 160)).toBeCloseTo(0.75, 2);
  });

  it("counts a finger that stopped before lifting as not moving", () => {
    const samples = drag(120, 160);
    expect(releaseVelocity(samples, 160 + 120)).toBe(0);
  });

  it("follows the last direction of a drag that went out and came back", () => {
    let samples = drag(80, 160);
    for (let t = 176; t <= 320; t += 16) samples = addSample(samples, t, 80 - ((t - 160) * 70) / 160);
    expect(releaseVelocity(samples, 320)).toBeLessThan(0);
  });

  it("keeps only recent positions", () => {
    const samples = drag(500, 2000);
    expect(samples.length).toBeLessThan(20);
  });

  it("is 0 with fewer than two positions", () => {
    expect(releaseVelocity([], 10)).toBe(0);
    expect(releaseVelocity([{ t: 0, x: 40 }], 10)).toBe(0);
  });
});

describe("when a let-go card is thrown", () => {
  const width = 300;

  it("throws a long, slow drag", () => {
    expect(swipeOutcome(70, 0.05, width)).toBe("like");
    expect(swipeOutcome(-70, -0.05, width)).toBe("pass");
  });

  it("throws a short, quick flick: the momentum counts, not just the distance", () => {
    // 40 px in about 160 ms: the kind of flick Android's own velocity reading missed.
    expect(swipeOutcome(40, 0.25, width)).toBe("like");
    expect(swipeOutcome(-30, -0.6, width)).toBe("pass");
  });

  it("throws a card whose speed would carry it far enough", () => {
    expect(swipeOutcome(50, 0.4, width)).toBe("like");
  });

  it("never throws a tap, a wobble or a brushed scroll", () => {
    expect(swipeOutcome(0, 0, width)).toBeNull();
    expect(swipeOutcome(10, 2, width)).toBeNull();
    expect(swipeOutcome(-15, -1, width)).toBeNull();
  });

  it("brings back a half-hearted drag that stopped", () => {
    expect(swipeOutcome(50, 0, width)).toBeNull();
  });

  it("brings back a card dragged out and back to the middle", () => {
    expect(swipeOutcome(5, -0.4, width)).toBeNull();
    expect(swipeOutcome(30, -0.3, width)).toBeNull();
  });

  it("brings back a card pulled back toward the middle, unless it would stay far out", () => {
    expect(swipeOutcome(80, -0.2, width)).toBeNull(); // would land at 40 px
    expect(swipeOutcome(150, -0.15, width)).toBe("like"); // would land at 120 px
  });

  it("is in proportion to the card: the same drag counts on a small card sooner", () => {
    expect(swipeOutcome(50, 0, 200)).toBe("like");
    expect(swipeOutcome(50, 0, 400)).toBeNull();
  });
});

describe("what counts as a tap", () => {
  it("is a touch that barely moved and lifted quickly", () => {
    expect(isTap(0, 0, 120)).toBe(true);
    expect(isTap(9, -9, 399)).toBe(true);
  });

  it("is not a touch that moved 10 px, or was held 400 ms", () => {
    expect(isTap(10, 0, 100)).toBe(false);
    expect(isTap(0, 10, 100)).toBe(false);
    expect(isTap(3, 3, 400)).toBe(false);
  });
});
