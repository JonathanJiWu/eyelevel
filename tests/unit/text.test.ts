import { titleCase } from "@/src/lib/text";

describe("titleCase", () => {
  it("capitalizes TMDB keyword names for display", () => {
    expect(titleCase("french new wave")).toBe("French New Wave");
    expect(titleCase("neo-noir")).toBe("Neo-noir");
    expect(titleCase("based on novel or book")).toBe("Based on Novel or Book");
    expect(titleCase("the end of the world")).toBe("The End of the World");
    expect(titleCase("A24")).toBe("A24");
  });
});
