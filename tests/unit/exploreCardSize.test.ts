import { exploreCardSize } from "@/src/components/movies/ExploreDeck";

describe("the size of Discover's swipe card", () => {
  describe("on a phone: the window's full width", () => {
    it("is a 2:3 poster when the buttons fit under it", () => {
      expect(exploreCardSize(412, 900, false, true)).toEqual({ width: 412, height: 618 });
    });

    it("is shorter, not narrower, so the buttons stay on screen", () => {
      expect(exploreCardSize(412, 560, false, true)).toEqual({ width: 412, height: 560 });
    });

    it("is never shorter than 1.25 times its width: on a very short screen the buttons go below the fold", () => {
      expect(exploreCardSize(375, 400, false, true)).toEqual({ width: 375, height: 469 });
    });
  });

  describe("on bigger screens", () => {
    it("is up to 520 px wide, with room for the arrows beside it", () => {
      expect(exploreCardSize(1000, 900, true, false)).toEqual({ width: 520, height: 780 });
    });
  });
});
